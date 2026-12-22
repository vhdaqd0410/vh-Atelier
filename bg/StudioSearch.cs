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
    public class Packet { public string op; public Binding[] keys; public Row[] rows; public string text; public bool ok; public int rev; public int id; public int[] peaks; }
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    readonly QueryBox query=new QueryBox();
    readonly ListBox list=new ListBox();
    readonly Label note=new Label();
    readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer();
    Binding[] keys=new Binding[0];
    readonly HashSet<int> registered=new HashSet<int>();
    bool active, busy, stay, test, finder, dragging, composing;
    readonly Label title=new Label(), help=new Label();
    readonly Panel wave=new Panel();
    int[] peaks;
    Point down;
    int pressed=-1;
    class QueryBox : TextBox {
        public Action<bool> Composition;
        protected override void WndProc(ref Message m){
            if(m.Msg==0x10d || m.Msg==0x10e)Composition(m.Msg==0x10d);
            base.WndProc(ref m);
        }
    }
    DateTime recordUntil;
    readonly System.Windows.Forms.Timer autoPreview=new System.Windows.Forms.Timer();
    string decoder, pcm;
    Process converting;
    int requestId, preparing=-1;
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
                if(keys[id-1].action=="quick"||keys[id-1].action=="finder")Open(keys[id-1].action=="finder");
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
        title.ForeColor=Hex("88E0CA");title.SetBounds(16,11,99,24);
        help.TextAlign=ContentAlignment.MiddleRight;help.ForeColor=Hex("A3B6D0");
        help.SetBounds(114,9,422,24);help.Font=new Font(Font.FontFamily,9f);
        query.Composition=v=>composing=v;
        SetMode(false);
        query.SetBounds(16,39,520,30);query.BackColor=Hex("303D50");query.ForeColor=Color.White;
        query.BorderStyle=BorderStyle.FixedSingle; query.Font=new Font(Font.FontFamily,12f);
        query.AccessibleName="输入文件名或目录";query.MaxLength=120;
        list.SetBounds(16,79,520,252);list.IntegralHeight=false;list.ItemHeight=36;list.TabStop=false;
        wave.SetBounds(16,337,520,36);wave.BackColor=Hex("171D26");
        wave.Paint+=delegate(object o,PaintEventArgs e){
            if(peaks==null||peaks.Length==0){
                TextRenderer.DrawText(e.Graphics,"选中音效预览波形",help.Font,wave.ClientRectangle,Hex("8192A8"),TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
                return;
            }
            using(var pen=new Pen(Hex("80DCC9"),2)){
                for(int i=0;i<peaks.Length;i++){
                    int h=Math.Max(1,Math.Min(16,peaks[i])),x=i*wave.Width/peaks.Length+1;
                    e.Graphics.DrawLine(pen,x,18-h,x,18+h);
                }
            }
        };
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
        Controls.AddRange(new Control[]{title,help,query,list,note,wave});
        list.SelectedIndexChanged+=delegate{
            Stop();list.Invalidate();peaks=null;wave.Invalidate();
            var row=list.SelectedItem as Row;
            if(row!=null&&!finder&&!test)Send(new{op="wave",rev=revision,id=row.id});
        };
        query.TextChanged+=delegate{if(Visible)Search();};
        list.MouseDown+=delegate(object o,MouseEventArgs e){
            down=e.Location;pressed=e.Button==MouseButtons.Left?list.IndexFromPoint(down):-1;
            if(pressed>=0)list.SelectedIndex=pressed;
        };
        list.MouseMove+=delegate(object o,MouseEventArgs e){
            if(finder||dragging||pressed<0||e.Button!=MouseButtons.Left||list.SelectedIndex!=pressed)return;
            if(Math.Abs(e.X-down.X)+Math.Abs(e.Y-down.Y)<7)return;
            var r=list.SelectedItem as Row;
            if(r==null||!System.IO.File.Exists(r.file))return;
            pressed=-1;Stop();dragging=true;
            try {
                var data=new DataObject(DataFormats.FileDrop,new string[]{r.file});
                if(list.DoDragDrop(data,DragDropEffects.Copy|DragDropEffects.Link)!=DragDropEffects.None)Dismiss(false);
            } finally {dragging=false;if(Visible)query.Focus();}
        };
        list.MouseUp+=delegate(object o,MouseEventArgs e){
            if(pressed>=0&&pressed==list.IndexFromPoint(e.Location)&&Visible){
                if(finder)Apply(false);else {Play();query.Focus();}
            }
            pressed=-1;
        };
        list.DoubleClick+=delegate{pressed=-1;Apply(false);};
        KeyDown+=OnKeys;
        Deactivate+=delegate{if(Visible&&!test&&!dragging)Dismiss(false);};
        autoPreview.Interval=130;
        autoPreview.Tick+=delegate{autoPreview.Stop();if(Visible&&!finder&&!busy)Play();};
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
    void SetMode(bool tools){
        finder=tools;wave.Visible=!tools;list.Height=tools?288:252;
        query.AccessibleName=tools?"输入功能名称":"输入文件名或目录";
        title.Text=tools?"找功能":"音效快搜";
        help.Text=tools?"↑ ↓ 选择     Enter 打开     Esc 关闭":"↑ ↓ 自动试听    空格 播放/停    Enter 插入    Shift + Enter 插入并关闭";
    }
    void Open(bool tools){
        SetMode(tools);
        if(Visible){query.Focus();query.SelectAll();Search();return;}
        previous=GetForegroundWindow();
        Release();
        Point mouse=Cursor.Position;
        var area=Screen.FromPoint(mouse).WorkingArea;
        Location=new Point(Math.Max(area.Left,Math.Min(mouse.X-Width/2,area.Right-Width)),
                           Math.Max(area.Top,Math.Min(mouse.Y-52,area.Bottom-Height)));
        composing=false;query.Clear();list.Items.Clear();Show();Activate();SetForegroundWindow(Handle);query.Focus();Search();
        BeginInvoke((Action)(()=>{if(Visible){Activate();query.Focus();}}));
    }
    void Search(){
        Stop();list.Items.Clear();peaks=null;wave.Invalidate();note.Text=finder?"正在查找功能…":"正在读取音效索引…";
        Send(new{op="query",q=query.Text,rev=++revision,finder=finder});
    }
    void Dismiss(bool restore){
        Stop();Hide();revision++;
        if(restore && previous!=IntPtr.Zero)SetForegroundWindow(previous);
    }
    static void Cleanup(string file){
        if(file!=null)try{System.IO.File.Delete(file);}catch{}
    }
    void Stop(){
        autoPreview.Stop();requestId++;preparing=-1;
        if(converting!=null){
            try{if(!converting.HasExited)converting.Kill();}catch{}
            converting=null;
        }
        if(playing!=-1){mciSendString("close vhpreview",null,0,IntPtr.Zero);playing=-1;list.Invalidate();}
        Cleanup(pcm);pcm=null;
    }
    void Play(){
        Row r=list.SelectedItem as Row;
        if(r==null||busy)return;
        bool same=playing==r.id||preparing==r.id;
        Stop();
        if(same){note.Text="已停止试听";return;}
        if(r.file.Contains("\""))return;
        if(!System.IO.File.Exists(r.file)){note.Text="文件已移动，请重新扫描音效库";return;}
        if(!System.IO.File.Exists(decoder)){PlayFile(r,null);return;}
        int token=requestId;
        string output=System.IO.Path.Combine(System.IO.Path.GetTempPath(),"vh-preview-"+Guid.NewGuid().ToString("N")+".wav");
        var proc=new Process();
        proc.StartInfo=new ProcessStartInfo(decoder,"-nostdin -v error -n -i \""+r.file+"\" -map 0:a:0 -vn -t 120 -ac 2 -ar 44100 -c:a pcm_s16le -bitexact \""+output+"\"");
        proc.StartInfo.UseShellExecute=false;proc.StartInfo.CreateNoWindow=true;
        try{proc.Start();}catch{proc.Dispose();PlayFile(r,null);return;}
        preparing=r.id;converting=proc;note.Text="正在准备试听…";
        ThreadPool.QueueUserWorkItem(delegate{
            bool ok=false;
            try{
                if(!proc.WaitForExit(12000)){proc.Kill();proc.WaitForExit(1000);}
                else ok=proc.ExitCode==0&&new System.IO.FileInfo(output).Length>44;
            }catch{}
            proc.Dispose();
            try{
                BeginInvoke((Action)(()=>{
                    if(token!=requestId||list.SelectedItem!=r){Cleanup(output);return;}
                    preparing=-1;converting=null;
                    if(!ok)Cleanup(output);
                    PlayFile(r,ok?output:null);
                }));
            }catch(InvalidOperationException){Cleanup(output);}
        });
    }
    void PlayFile(Row r,string file){
        pcm=file;
        int rc=mciSendString("open \""+(file??r.file)+"\" "+(file==null?"":"type waveaudio ")+"alias vhpreview",null,0,IntPtr.Zero);
        if(rc==0){playing=r.id;rc=mciSendString("play vhpreview",null,0,IntPtr.Zero);}
        if(rc!=0){Stop();note.Text="试听失败，请检查文件或音频输出设备（"+rc+"）";return;}
        note.Text="试听中    "+r.title;list.Invalidate();
    }
    void Apply(bool keep){
        Row r=list.SelectedItem as Row;
        if(r==null||busy||test)return;
        if(finder){Send(new{op="tool",id=r.id,rev=revision});Dismiss(true);return;}
        Stop();busy=true;stay=keep;
        note.Text="正在插入…";
        Send(new{op="insert",id=r.id,rev=revision});
    }
    protected override bool ProcessCmdKey(ref Message msg,Keys keyData){
        if(!composing){
            if((keyData&Keys.KeyCode)==Keys.Space&&!finder&&(keyData&Keys.Shift)==0&&(msg.LParam.ToInt64()&0x40000000L)!=0)return true;
            var e=new KeyEventArgs(keyData);
            OnKeys(this,e);
            if(e.Handled)return true;
        }
        return base.ProcessCmdKey(ref msg,keyData);
    }
    void OnKeys(object sender,KeyEventArgs e){
        if(composing)return;
        if(e.KeyCode==Keys.Escape)Dismiss(true);
        else if(e.KeyCode==Keys.Enter)Apply(!e.Shift);
        else if(e.KeyCode==Keys.Space&&!e.Shift&&!finder)Play();
        else if(e.KeyCode==Keys.Down||e.KeyCode==Keys.Up){
            Stop();
            if(list.Items.Count>0)list.SelectedIndex=Math.Max(0,Math.Min(list.Items.Count-1,list.SelectedIndex+(e.KeyCode==Keys.Down?1:-1)));
            if(list.SelectedIndex>=0){
                int row=list.SelectedIndex,visible=Math.Max(1,list.ClientSize.Height/list.ItemHeight);
                if(row<list.TopIndex)list.TopIndex=row;
                if(row>=list.TopIndex+visible)list.TopIndex=row-visible+1;
                list.Invalidate();
                if(!finder)autoPreview.Start();
            }
            query.Focus();
        }else return;
        e.SuppressKeyPress=true;
    }
    void Receive(string line){
        try {
            Packet p=json.Deserialize<Packet>(line);
            if(p.op=="configure"){Release();keys=p.keys;Sync();}
            else if(p.op=="record"){recordUntil=p.ok?DateTime.UtcNow.AddMinutes(2):DateTime.MinValue;Sync();}
            else if(p.op=="open" && Premiere())Open(p.ok);
            else if(p.op=="peaks" && !finder && p.rev==revision && list.SelectedItem!=null && ((Row)list.SelectedItem).id==p.id){
                peaks=p.peaks;wave.Invalidate();
            }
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
            if(!test&&args.Length==1)app.decoder=args[0];
            IntPtr handle=app.Handle;
            if(test){
                app.Location=new Point(-12000,-12000);app.Opacity=0;app.Show();
                app.query.Text="雨";
                app.revision=0;
                app.Receive("{\"op\":\"rows\",\"rev\":0,\"rows\":[{\"title\":\"雨落在玻璃窗.wav\",\"detail\":\"环境 · 雨\",\"id\":1},{\"title\":\"小雨与远处雷声.wav\",\"detail\":\"环境 · 雨\",\"id\":2}],\"text\":\"示例结果    拖动到时间线    Shift + 空格 分词\"}");
                app.peaks=new int[173];for(int j=0;j<173;j++)app.peaks[j]=(int)(2+14*Math.Abs(Math.Sin(j*1.71)*Math.Cos(j*.12)));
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
