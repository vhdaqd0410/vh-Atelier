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
    public class Binding { public string action; public uint mods; public uint vk; public int taps; }
    public class Row { public string title; public string detail; public string file; public int id; public bool favorite; }
    public class Packet { public string op; public int gap; public Binding[] keys; public Row[] rows; public string text; public bool ok; public int rev; public int id; public int[] peaks; }
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    readonly QueryBox query=new QueryBox();
    readonly ListBox list=new ListBox();
    readonly Label note=new Label();
    readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer();
    Binding[] keys=new Binding[0];
    readonly HashSet<int> registered=new HashSet<int>();
    bool active, busy, stay, test, finder, dragging, composing;
    readonly Label title=new Label(), help=new Label();
    readonly Label opacityText=new Label(), closeQuick=new Label();
    readonly TrackBar opacitySlider=new TrackBar();
    string opacityFile;
    readonly Panel wave=new Panel();
    readonly ContextMenuStrip menu=new ContextMenuStrip();
    class QuickMenuStyle : ToolStripProfessionalRenderer {
        protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e){
            e.Graphics.Clear(Hex("202A37"));
        }
        protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e){
            if(!e.Item.Selected)return;
            using(var brush=new SolidBrush(Hex("344F70")))e.Graphics.FillRectangle(brush,2,0,e.Item.Width-4,e.Item.Height);
        }
        protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e){
            ControlPaint.DrawBorder(e.Graphics,e.ToolStrip.ClientRectangle,Hex("455A72"),ButtonBorderStyle.Solid);
        }
    }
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
    // 仅在 PR 前台读取已配置按键的按下状态。连按不注册成全局单击，不拦截宿主按键。
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
    [StructLayout(LayoutKind.Sequential)] struct InputTime { public uint size, tick; }
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref InputTime info);
    static bool Held(int vk){return (GetAsyncKeyState(vk)&0x8000)!=0;}
    readonly System.Windows.Forms.Timer tapClock=new System.Windows.Forms.Timer();
    readonly Stopwatch elapsed=Stopwatch.StartNew();
    readonly List<TapGroup> groups=new List<TapGroup>();
    IntPtr focusedWindow;
    int interval=320;
    public class TapGroup {
        public uint vk,mods;
        public string twice,thrice;
        bool down,armed;
        int count;
        long began,last;
        uint lastInput;
        public string Step(bool held,bool matching,long now,int gap,uint input){
            string result=null;
            if(!down&&count>0&&now-last>gap){
                if(count==2)result=twice;
                count=0;
            }
            if(held&&!down){
                began=now;armed=matching;
                if(!matching)count=0;
            }else if(held){
                // Ctrl+C 等组合会在修饰键仍按下时产生额外输入，不能算作单独轻点。
                if(!matching||(vk>=16&&vk<=18&&lastInput!=input))armed=false;
            }else if(down){
                if(!armed||now-began>gap){count=0;}
                else{
                    last=now;count++;
                    if(count==3){result=thrice;count=0;}
                    else if(count==2&&thrice==null){result=twice;count=0;}
                }
            }else if(count>0&&mods==0&&lastInput!=input)count=0;
            lastInput=input;down=held;
            return result;
        }
        public void Prime(bool held){down=held;armed=false;count=0;}
    }
    void Trigger(string action){
        if(action=="quick"||action=="finder")Open(action=="finder");
        else Send(new{op="action",action=action});
    }
    void CheckTaps(){
        if(!active||GetForegroundWindow()!=focusedWindow||DateTime.UtcNow<recordUntil){
            Release();return;
        }
        uint mods=(uint)((Held(18)?1:0)|(Held(17)?2:0)|(Held(16)?4:0));
        bool win=Held(91)||Held(92);
        var info=new InputTime{size=8};GetLastInputInfo(ref info);
        long now=elapsed.ElapsedMilliseconds;
        for(int i=0;i<groups.Count;i++){
            var g=groups[i];
            uint own=g.vk==18?1u:g.vk==17?2u:g.vk==16?4u:0u;
            string action=g.Step(Held((int)g.vk),!win&&(mods&~own)==g.mods,now,interval,info.tick);
            if(action!=null&&Premiere()){Trigger(action);return;}
        }
    }
    bool Premiere(){
        int pid;
        GetWindowThreadProcessId(GetForegroundWindow(),out pid);
        try {using(var p=Process.GetProcessById(pid))return p.ProcessName.Equals("Adobe Premiere Pro",StringComparison.OrdinalIgnoreCase);}
        catch {return false;}
    }
    void Send(object data){Console.WriteLine(json.Serialize(data));Console.Out.Flush();}
    void Release(){
        foreach(int id in registered)UnregisterHotKey(Handle,id);
        tapClock.Stop();groups.Clear();registered.Clear(); active=false;
    }
    void Sync(){
        if(test)return;
        bool pr=(!Visible||(!finder&&!dragging))&&keys.Length>0 && DateTime.UtcNow>=recordUntil && Premiere();
        if(pr==active)return;
        if(!pr){ Release();return; }
        active=true;focusedWindow=GetForegroundWindow();
        var bad=new List<string>();
        for(int i=0;i<keys.Length;i++){
            var key=keys[i];
            if(key.taps==2||key.taps==3){
                var g=groups.Find(x=>x.vk==key.vk&&x.mods==key.mods);
                if(g==null){
                    g=new TapGroup{vk=key.vk,mods=key.mods};g.Prime(Held((int)key.vk));groups.Add(g);
                }
                if(key.taps==2)g.twice=key.action;else g.thrice=key.action;
                continue;
            }
            if(RegisterHotKey(Handle,i+1,keys[i].mods|0x4000,keys[i].vk))registered.Add(i+1);
            else bad.Add(keys[i].action);
        }
        if(groups.Count>0)tapClock.Start();
        Send(new{op="status",bad=bad});
    }
    protected override void WndProc(ref Message msg) {
        if(msg.Msg==0x312){
            int id=msg.WParam.ToInt32();
            if(registered.Contains(id)&&Premiere()){
                Trigger(keys[id-1].action);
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
        closeQuick.Text="×";closeQuick.AccessibleName="关闭音效快搜";closeQuick.Cursor=Cursors.Hand;
        closeQuick.SetBounds(511,5,29,29);closeQuick.TextAlign=ContentAlignment.MiddleCenter;
        closeQuick.Font=new Font(Font.FontFamily,14f);closeQuick.ForeColor=Hex("BBCCDF");
        closeQuick.MouseEnter+=delegate{closeQuick.BackColor=Hex("394656");};
        closeQuick.MouseLeave+=delegate{closeQuick.BackColor=BackColor;};
        closeQuick.Click+=delegate{Dismiss(true);};
        opacityText.ForeColor=Hex("A9BAD0");opacityText.Font=help.Font;
        opacityText.TextAlign=ContentAlignment.MiddleRight;
        opacitySlider.AccessibleName="快搜不透明度";opacitySlider.TabStop=false;
        opacitySlider.AutoSize=false;opacitySlider.TickStyle=TickStyle.None;
        opacitySlider.Minimum=8;opacitySlider.Maximum=20;opacitySlider.Value=20;
        opacitySlider.LargeChange=1;opacitySlider.BackColor=BackColor;
        opacitySlider.ValueChanged+=delegate{UpdateOpacity();};
        opacitySlider.MouseUp+=delegate{SaveOpacity();query.Focus();};
        opacitySlider.MouseWheel+=delegate{BeginInvoke((Action)SaveOpacity);};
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
            TextRenderer.DrawText(e.Graphics,(playing==row.id?"▶  ":"")+(row.favorite?"★  ":"")+row.title,Font,new Rectangle(9,e.Bounds.Y,w*2/3-9,e.Bounds.Height),sel?Color.White:ForeColor,flags);
            TextRenderer.DrawText(e.Graphics,row.detail,Font,new Rectangle(w*2/3,e.Bounds.Y,w/3-9,e.Bounds.Height),Hex("A6BDD6"),flags|TextFormatFlags.Right);
        };
        note.SetBounds(16,374,520,26);note.ForeColor=Hex("A9BAD0");note.AutoEllipsis=true;note.Font=help.Font;
        Controls.AddRange(new Control[]{title,help,query,list,note,wave,opacityText,opacitySlider,closeQuick});
        SetMode(false);
        list.SelectedIndexChanged+=delegate{
            Stop();list.Invalidate();peaks=null;wave.Invalidate();
            var row=list.SelectedItem as Row;
            if(row!=null&&!finder&&!test)Send(new{op="wave",rev=revision,id=row.id});
        };
        query.TextChanged+=delegate{if(Visible)Search();};
        menu.ShowImageMargin=false;menu.Font=Font;menu.Renderer=new QuickMenuStyle();
        menu.Closed+=delegate{if(Visible)query.Focus();};
        list.MouseDown+=delegate(object o,MouseEventArgs e){
            down=e.Location;pressed=e.Button==MouseButtons.Left?list.IndexFromPoint(down):-1;
            if(pressed>=0)list.SelectedIndex=pressed;
            if(e.Button==MouseButtons.Right&&!finder){
                int index=list.IndexFromPoint(down);
                if(index>=0){list.SelectedIndex=index;autoPreview.Stop();}
            }
        };
        list.MouseMove+=delegate(object o,MouseEventArgs e){
            if(finder||dragging||pressed<0||e.Button!=MouseButtons.Left||list.SelectedIndex!=pressed)return;
            if(Math.Abs(e.X-down.X)+Math.Abs(e.Y-down.Y)<7)return;
            var r=list.SelectedItem as Row;
            if(r==null||!System.IO.File.Exists(r.file))return;
            pressed=-1;Stop();SetDragging(true);
            try {
                var data=new DataObject(DataFormats.FileDrop,new string[]{r.file});
                if(list.DoDragDrop(data,DragDropEffects.Copy|DragDropEffects.Link)!=DragDropEffects.None)Dismiss(false);
            } finally {SetDragging(false);if(Visible)query.Focus();}
        };
        list.MouseUp+=delegate(object o,MouseEventArgs e){
            if(e.Button==MouseButtons.Right&&!finder&&Visible){
                int index=list.IndexFromPoint(e.Location);
                if(index>=0&&index==list.SelectedIndex){BuildMenu((Row)list.SelectedItem);menu.Show(list,e.Location);}
                return;
            }
            if(pressed>=0&&pressed==list.IndexFromPoint(e.Location)&&Visible){
                if(finder)Apply(false);else {Play();query.Focus();}
            }
            pressed=-1;
        };
        list.MouseDoubleClick+=delegate(object o,MouseEventArgs e){
            if(e.Button==MouseButtons.Left&&list.IndexFromPoint(e.Location)>=0){pressed=-1;Apply(false);}
        };
        KeyDown+=OnKeys;
        Deactivate+=delegate{if(Visible&&finder&&!test&&!dragging&&!menu.Visible)Dismiss(false);};
        autoPreview.Interval=130;
        autoPreview.Tick+=delegate{autoPreview.Stop();if(Visible&&!finder&&!busy)Play();};
        tapClock.Interval=15;tapClock.Tick+=delegate{CheckTaps();};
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
    void BuildMenu(Row row){
        int rev=revision;
        bool wanted=!row.favorite;
        while(menu.Items.Count>0)menu.Items[0].Dispose();
        menu.Items.Add(wanted?"☆  收藏音效":"★  取消收藏",null,delegate{
            if(rev==revision)Send(new{op="favorite",rev=rev,id=row.id,ok=wanted});
        });
        menu.Items.Add("在资源管理器中打开",null,delegate{
            if(rev==revision){Stop();Send(new{op="reveal",rev=rev,id=row.id});}
        });
        foreach(ToolStripItem item in menu.Items){item.ForeColor=Hex("E3EEFF");item.Padding=new Padding(8,6,8,6);}
    }
    void ReadOpacity(string file){
        opacityFile=file;
        try {
            int value;
            if(System.IO.File.Exists(file)&&int.TryParse(System.IO.File.ReadAllText(file),out value)&&value>=40&&value<=100)
                opacitySlider.Value=(value+2)/5;
        }catch(System.IO.IOException){}catch(UnauthorizedAccessException){}
    }
    void SaveOpacity(){
        if(opacityFile==null)return;
        try {
            System.IO.Directory.CreateDirectory(System.IO.Path.GetDirectoryName(opacityFile));
            System.IO.File.WriteAllText(opacityFile,(opacitySlider.Value*5).ToString());
        }catch(System.IO.IOException){note.Text="本次调整有效，未能保存不透明度";}
        catch(UnauthorizedAccessException){note.Text="本次调整有效，设置目录不可写";}
    }
    void UpdateOpacity(){
        opacityText.Text="不透明度 "+(opacitySlider.Value*5)+"%";
        Opacity=dragging?0:finder?1:opacitySlider.Value/20.0;
    }
    void SetDragging(bool value){
        // Keep the OLE source alive. A fully transparent layered window passes hit tests to the timeline.
        dragging=value;UpdateOpacity();
    }
    static Rectangle PlaceQuick(Point p,Rectangle area){
        const int width=552,height=410,margin=8,gap=32;
        int left=area.Left+margin,right=area.Right-margin,top=area.Top+margin,bottom=area.Bottom-margin;
        int x=Math.Max(left,Math.Min(p.X-width/2,right-width));
        int above=p.Y-gap-top,below=bottom-p.Y-gap;
        if(above>=height)return new Rectangle(x,p.Y-gap-height,width,height);
        if(below>=height)return new Rectangle(x,p.Y+gap,width,height);
        int sideY=Math.Max(top,Math.Min(p.Y-height/2,bottom-height));
        if(bottom-top>=height){
            if(right-p.X>=width+gap)return new Rectangle(p.X+gap,sideY,width,height);
            if(p.X-left>=width+gap)return new Rectangle(p.X-gap-width,sideY,width,height);
        }
        // Keep complete list rows on smaller screens with the cursor near the centre.
        int compact=Math.Max(194,158+36*((Math.Max(above,below)-158)/36));
        int y=above>=below?p.Y-gap-compact:p.Y+gap;
        return new Rectangle(x,Math.Max(top,Math.Min(y,bottom-compact)),width,compact);
    }
    void LayoutRows(int height){
        ClientSize=new Size(552,height);
        list.Height=height-(finder?122:158);
        wave.Top=height-73;
        note.SetBounds(16,height-36,finder?520:312,26);
        opacityText.SetBounds(330,height-36,98,26);
        opacitySlider.SetBounds(432,height-33,108,24);
    }
    void SetMode(bool tools){
        finder=tools;wave.Visible=!tools;
        opacityText.Visible=opacitySlider.Visible=closeQuick.Visible=!tools;
        help.Width=tools?422:392;TopMost=!tools;
        UpdateOpacity();
        LayoutRows(410);
        query.AccessibleName=tools?"输入功能名称":"输入文件名或目录";
        title.Text=tools?"找功能":"音效快搜";
        help.Text=tools?"↑ ↓ 选择     Enter 打开     Esc 关闭":"↑ ↓ 试听    空格 播放/停    Enter 插入    Shift + Enter 插入并关闭";
    }
    void Open(bool tools){
        if(dragging)return;
        bool reopen=Visible;
        if(!reopen)previous=GetForegroundWindow();
        Release();
        Point mouse=Cursor.Position;
        var area=Screen.FromPoint(mouse).WorkingArea;
        SetMode(tools);
        if(tools){
            Location=new Point(Math.Max(area.Left,Math.Min(mouse.X-Width/2,area.Right-Width)),
                               Math.Max(area.Top,Math.Min(mouse.Y-52,area.Bottom-Height)));
        }else{
            Rectangle target=PlaceQuick(mouse,area);
            LayoutRows(target.Height);Location=target.Location;
        }
        if(!reopen){composing=false;query.Clear();list.Items.Clear();Show();}
        BringToFront();Activate();SetForegroundWindow(Handle);query.Focus();
        if(reopen)query.SelectAll();
        Search();
        BeginInvoke((Action)(()=>{if(Visible&&!dragging){BringToFront();Activate();query.Focus();}}));
    }
    void Search(){
        Stop();list.Items.Clear();peaks=null;wave.Invalidate();note.Text=finder?"正在查找功能…":"正在读取音效索引…";
        Send(new{op="query",q=query.Text,rev=++revision,finder=finder});
    }
    void Dismiss(bool restore){
        menu.Close();Stop();Hide();revision++;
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
            if(p.op=="configure"){Release();keys=p.keys;interval=p.gap>=200&&p.gap<=650?p.gap:320;Sync();}
            else if(p.op=="record"){recordUntil=p.ok?DateTime.UtcNow.AddMinutes(2):DateTime.MinValue;Sync();}
            else if(p.op=="open" && Premiere())Open(p.ok);
            else if(p.op=="rowStatus"&&!finder&&p.rev==revision&&p.id>=0&&p.id<list.Items.Count){
                var item=(Row)list.Items[p.id];
                if(item.id==p.id){item.favorite=p.ok;list.Invalidate();note.Text=p.text;}
            }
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
            if(!test&&args.Length==1){
                app.decoder=args[0];
                var bin=System.IO.Path.GetDirectoryName(args[0]);
                if(!String.IsNullOrEmpty(bin)&&System.IO.Path.IsPathRooted(bin))
                    app.ReadOpacity(System.IO.Path.Combine(bin,"..","collect","quick-opacity.txt"));
            }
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
