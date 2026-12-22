using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Text;
using System.Threading;

// 仅在 Premiere 前台申请用户选定的组合键。没有键盘钩子，也不记录输入。
class StudioSearch : Form {
    [DllImport("user32.dll",SetLastError=true)] static extern bool RegisterHotKey(IntPtr h,int id,uint mod,uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h,int id);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("winmm.dll",CharSet=CharSet.Unicode)] static extern int mciSendString(string cmd,StringBuilder response,int len,IntPtr hwnd);
    public class Binding { public string action; public uint mods; public uint vk; }
    public class Row { public string title; public string detail; public string file; public int id; }
    public class Packet { public string op; public Binding[] keys; public Row[] rows; public string text; public bool ok; public int rev; }
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    readonly TextBox query=new TextBox();
    readonly ListBox list=new ListBox();
    readonly Label note=new Label();
    readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer();
    Binding[] keys=new Binding[0];
    readonly HashSet<int> registered=new HashSet<int>();
    bool active, busy, stay, test;
    DateTime recordUntil;
    int poll;
    int revision, playing=-1;
    IntPtr previous;
    static Color Hex(string color){return ColorTranslator.FromHtml("#"+color);}
    bool Premiere(){
        int pid;
        GetWindowThreadProcessId(GetForegroundWindow(),out pid);
        try {using(var p=Process.GetProcessById(pid))return p.ProcessName.Equals("Adobe Premiere Pro",StringComparison.OrdinalIgnoreCase);}
        catch {return false;}
    }
    void Send(object data){Console.WriteLine(json.Serialize(data));Console.Out.Flush();}
    void Release(){
        foreach(int id in registered)UnregisterHotKey(Handle,id);
        registered.Clear(); active=false;
    }
    void Sync(){
        if(test)return;
        bool pr=keys.Length>0 && DateTime.UtcNow>=recordUntil && Premiere();
        if(pr==active)return;
        if(!pr){ Release();return; }
        active=true;
        var bad=new List<string>();
        for(int i=0;i<keys.Length;i++){
            if(RegisterHotKey(Handle,i+1,keys[i].mods|0x4000,keys[i].vk))registered.Add(i+1);
            else bad.Add(keys[i].action);
        }
        Send(new{op="status",bad=bad});
    }
    protected override void WndProc(ref Message msg) {
        if(msg.Msg==0x312){
            int id=msg.WParam.ToInt32();
            if(registered.Contains(id)&&Premiere()){
                if(keys[id-1].action=="quick")Open();
                else Send(new{op="action",action=keys[id-1].action});
            }
            return;
        }
        base.WndProc(ref msg);
    }
    public StudioSearch(bool isTest){
        test=isTest;
        FormBorderStyle=FormBorderStyle.None; ShowInTaskbar=false; KeyPreview=true;
        Text="vh-Atelier · 音效快搜"; BackColor=Hex("1C222B"); ForeColor=Hex("D9E4F5");
        Font=new Font("Microsoft YaHei UI",10f);
        StartPosition=FormStartPosition.Manual;
        ClientSize=new Size(552,410);
        var title=new Label{Text="音效快搜",ForeColor=Hex("88E0CA"),Bounds=new Rectangle(16,11,115,24)};
        var help=new Label{Text="↑ ↓ 选择     空格 试听     Enter 插入     Esc 关闭",TextAlign=ContentAlignment.MiddleRight,
            ForeColor=Hex("A3B6D0"),Bounds=new Rectangle(128,9,407,24),Font=new Font(Font.FontFamily,9f)};
        query.SetBounds(16,39,520,30);query.BackColor=Hex("303D50");query.ForeColor=Color.White;
        query.BorderStyle=BorderStyle.FixedSingle; query.Font=new Font(Font.FontFamily,12f);
        query.AccessibleName="输入文件名或目录";query.MaxLength=120;
        list.SetBounds(16,79,520,288);list.IntegralHeight=false;list.ItemHeight=36;
        list.DrawMode=DrawMode.OwnerDrawFixed;list.BorderStyle=BorderStyle.None;
        list.BackColor=BackColor;list.ForeColor=ForeColor;
        list.DrawItem+=delegate(object o,DrawItemEventArgs e){
            if(e.Index<0||e.Index>=list.Items.Count)return;
            var row=(Row)list.Items[e.Index];bool sel=e.Index==list.SelectedIndex;
            using(var brush=new SolidBrush(sel?Hex("314D70"):BackColor)) e.Graphics.FillRectangle(brush,e.Bounds);
            var flags=TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|TextFormatFlags.SingleLine|TextFormatFlags.NoPrefix;
            int w=e.Bounds.Width;
            TextRenderer.DrawText(e.Graphics,(playing==row.id?"▶  ":"")+row.title,Font,new Rectangle(9,e.Bounds.Y,w*2/3-9,e.Bounds.Height),sel?Color.White:ForeColor,flags);
            TextRenderer.DrawText(e.Graphics,row.detail,Font,new Rectangle(w*2/3,e.Bounds.Y,w/3-9,e.Bounds.Height),Hex("A6BDD6"),flags|TextFormatFlags.Right);
        };
        note.SetBounds(16,374,520,26);note.ForeColor=Hex("A9BAD0");note.AutoEllipsis=true;note.Font=help.Font;
        Controls.AddRange(new Control[]{title,help,query,list,note});
        query.TextChanged+=delegate{if(Visible)Search();};
        list.MouseClick+=delegate{Play();};
        list.DoubleClick+=delegate{Apply(false);};
        KeyDown+=OnKeys;
        Deactivate+=delegate{if(Visible&&!test)Dismiss(false);};
        timer.Interval=150;
        timer.Tick+=delegate{
            Sync();
            if(playing!=-1 && ++poll%3==0){
                var status=new StringBuilder(64);
                if(mciSendString("status vhpreview mode",status,status.Capacity,IntPtr.Zero)==0&&status.ToString()=="stopped"){
                    Stop();note.Text="试听结束";
                }
            }
        };
        FormClosed+=delegate{Release();Stop();};
        if(!test)timer.Start();
    }
    void Open(){
        if(Visible){query.Focus();query.SelectAll();return;}
        previous=GetForegroundWindow();
        Release();
        var area=Screen.FromHandle(previous).WorkingArea;
        Location=new Point(area.Left+Math.Max(0,(area.Width-Width)/2),area.Top+Math.Max(0,(area.Height-Height)/3));
        query.Clear();list.Items.Clear();Show();Activate();SetForegroundWindow(Handle);query.Focus();Search();
    }
    void Search(){
        Stop();list.Items.Clear();note.Text="正在读取音效索引…";
        Send(new{op="query",q=query.Text,rev=++revision});
    }
    void Dismiss(bool restore){
        Stop();Hide();revision++;
        if(restore && previous!=IntPtr.Zero)SetForegroundWindow(previous);
    }
    void Stop(){
        if(playing!=-1){mciSendString("close vhpreview",null,0,IntPtr.Zero);playing=-1;list.Invalidate();}
    }
    void Play(){
        Row r=list.SelectedItem as Row;
        if(r==null||busy)return;
        bool same=playing==r.id;
        Stop();
        if(same){note.Text="已停止试听";return;}
        if(r.file.Contains("\""))return;
        int rc=mciSendString("open \""+r.file+"\" alias vhpreview",null,0,IntPtr.Zero);
        if(rc==0){playing=r.id;rc=mciSendString("play vhpreview",null,0,IntPtr.Zero);}
        if(rc!=0){Stop();note.Text="无法试听，请检查文件和系统解码器";return;}
        note.Text="试听中    "+r.title;list.Invalidate();
    }
    void Apply(bool keep){
        Row r=list.SelectedItem as Row;
        if(r==null||busy||test)return;
        Stop();busy=true;stay=keep;
        note.Text="正在插入…";
        Send(new{op="insert",id=r.id,rev=revision});
    }
    void OnKeys(object sender,KeyEventArgs e){
        if(e.KeyCode==Keys.Escape)Dismiss(true);
        else if(e.KeyCode==Keys.Enter)Apply(e.Control);
        else if(e.KeyCode==Keys.Space&&!e.Shift)Play();
        else if(e.KeyCode==Keys.Down||e.KeyCode==Keys.Up){
            Stop();
            if(list.Items.Count>0)list.SelectedIndex=Math.Max(0,Math.Min(list.Items.Count-1,list.SelectedIndex+(e.KeyCode==Keys.Down?1:-1)));
            query.Focus();
        }else return;
        e.SuppressKeyPress=true;
    }
    void Receive(string line){
        try {
            Packet p=json.Deserialize<Packet>(line);
            if(p.op=="configure"){Release();keys=p.keys;Sync();}
            else if(p.op=="record"){recordUntil=p.ok?DateTime.UtcNow.AddMinutes(2):DateTime.MinValue;Sync();}
            else if(p.op=="open" && Premiere())Open();
            else if(p.op=="exit"){Release();Stop();Application.ExitThread();}
            else if(p.op=="rows"&&p.rev==revision){
                list.BeginUpdate();list.Items.Clear();list.Items.AddRange(p.rows);
                if(list.Items.Count>0)list.SelectedIndex=0;
                list.EndUpdate();note.Text=p.text;
            }else if(p.op=="result"){
                busy=false;if(p.rev!=revision)return;
                note.Text=p.text;
                if(p.ok&&!stay)Dismiss(true);
            }
        }catch(Exception ex){note.Text=ex.Message;}
    }
    [STAThread] public static void Main(string[] args){
        SetProcessDPIAware();Application.EnableVisualStyles();
        Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
        bool test=args.Length==2&&args[0]=="--preview";
        using(var app=new StudioSearch(test)){
            IntPtr handle=app.Handle;
            if(test){
                app.Location=new Point(-12000,-12000);app.Opacity=0;app.Show();
                app.query.Text="雨";
                app.revision=0;
                app.Receive("{\"op\":\"rows\",\"rev\":0,\"rows\":[{\"title\":\"雨落在玻璃窗.wav\",\"detail\":\"环境 · 雨\",\"id\":1},{\"title\":\"小雨与远处雷声.wav\",\"detail\":\"环境 · 雨\",\"id\":2}],\"text\":\"示例结果    Ctrl + Enter 连续插入    Shift + 空格 输入空格\"}");
                using(var img=new Bitmap(app.Width,app.Height)){app.DrawToBitmap(img,app.ClientRectangle);img.Save(args[1]);}
                return;
            }
            var reader=new Thread(delegate(){
                string line;
                try{
                    while((line=Console.ReadLine())!=null){
                        string command=line;
                        app.BeginInvoke((Action)(()=>app.Receive(command)));
                    }
                    app.BeginInvoke((Action)(()=>Application.ExitThread()));
                }catch(InvalidOperationException){}
            });
            reader.IsBackground=true;reader.Start();
            app.Send(new{op="ready"});Application.Run();
            app.Release();app.Stop();
        }
    }
}
