using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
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
    public class Row {
        public string title,detail,file;
        public int id; public bool favorite;
        public int[] peaks; public double duration;
        public override string ToString(){return title??"";}
    }
    public class AudioTrack { public string name; public bool locked,busy; }
    public class Packet {
        public string op,text,sequenceID,sequenceName,timecode;
        public int gap,rev,id,total,track; public bool ok;
        public Binding[] keys; public Row[] rows; public int[] peaks;
        public AudioTrack[] tracks; public double duration;
    }
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    readonly QueryBox query=new QueryBox();
    readonly ResultList list=new ResultList();
    readonly Label note=new Label();
    readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer();
    Binding[] keys=new Binding[0];
    readonly HashSet<int> registered=new HashSet<int>();
    bool active, busy, stay, test, finder, dragging, composing;
    readonly Label title=new Label(), help=new Label();
    readonly Label opacityText=new Label();
    readonly TrackBar opacitySlider=new TrackBar();
    string opacityFile;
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
        AutoScaleMode=AutoScaleMode.None; DoubleBuffered=true;
        Text="vh-Atelier · 音效快搜"; BackColor=Hex("1C222B"); ForeColor=Hex("D9E4F5");
        Font=new Font("Microsoft YaHei UI",10f);
        StartPosition=FormStartPosition.Manual;
        ClientSize=new Size(552,410);
        title.ForeColor=Hex("88E0CA");title.SetBounds(16,11,99,24);
        help.TextAlign=ContentAlignment.MiddleRight;help.ForeColor=Hex("A3B6D0");
        help.SetBounds(114,9,422,24);help.Font=new Font(Font.FontFamily,9f);
        query.Composition=v=>composing=v;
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
        list.DrawMode=DrawMode.OwnerDrawFixed;list.BorderStyle=BorderStyle.None;
        list.BackColor=BackColor;list.ForeColor=ForeColor;
        list.DrawItem+=delegate(object o,DrawItemEventArgs e){
            if(e.Index<0||e.Index>=list.Items.Count)return;
            var row=(Row)list.Items[e.Index];bool sel=e.Index==list.SelectedIndex;
            if(!finder){DrawSound(e,row,sel);return;}
            using(var brush=new SolidBrush(sel?Hex("314D70"):BackColor)) e.Graphics.FillRectangle(brush,e.Bounds);
            var flags=TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|TextFormatFlags.SingleLine|TextFormatFlags.NoPrefix;
            int w=e.Bounds.Width;
            TextRenderer.DrawText(e.Graphics,(playing==row.id?"▶  ":"")+(row.favorite?"★  ":"")+row.title,Font,new Rectangle(9,e.Bounds.Y,w*2/3-9,e.Bounds.Height),sel?Color.White:ForeColor,flags);
            TextRenderer.DrawText(e.Graphics,row.detail,Font,new Rectangle(w*2/3,e.Bounds.Y,w/3-9,e.Bounds.Height),Hex("A6BDD6"),flags|TextFormatFlags.Right);
        };
        note.SetBounds(16,374,520,26);note.ForeColor=Hex("A9BAD0");note.AutoEllipsis=true;note.Font=help.Font;
        Controls.AddRange(new Control[]{title,help,query,list,note,opacityText,opacitySlider});
        InitQuick();
        SetMode(false);
        list.SelectedIndexChanged+=delegate{
            Stop();list.Invalidate();
        };
        query.TextChanged+=delegate{if(Visible)Search();};
        menu.ShowImageMargin=false;menu.Font=Font;menu.Renderer=new QuickMenuStyle();
        menu.Closed+=delegate{if(Visible)query.Focus();};
        list.MouseDown+=delegate(object o,MouseEventArgs e){
            down=e.Location;pressed=e.Button==MouseButtons.Left?list.IndexFromPoint(down):-1;
            starDown=!finder&&pressed>=0&&IsStar(e.X);
            if(pressed>=0&&!starDown)list.SelectedIndex=pressed;
            if(e.Button==MouseButtons.Right&&!finder){
                int index=list.IndexFromPoint(down);
                if(index>=0){list.SelectedIndex=index;autoPreview.Stop();}
            }
        };
        list.MouseMove+=delegate(object o,MouseEventArgs e){
            if(finder||dragging||starDown||pressed<0||e.Button!=MouseButtons.Left||list.SelectedIndex!=pressed)return;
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
                if(finder)Apply(false);
                else {
                    if(starDown){
                        var item=(Row)list.Items[pressed];
                        if(IsStar(e.X))Send(new{op="favorite",rev=revision,id=item.id,ok=!item.favorite});
                    }else Play();
                    query.Focus();
                }
            }
            pressed=-1;
        };
        list.MouseDoubleClick+=delegate(object o,MouseEventArgs e){
            if(e.Button==MouseButtons.Left&&list.IndexFromPoint(e.Location)>=0){
                pressed=-1;
                if(finder||(!IsStar(e.X)&&e.X>40))Apply(false);
            }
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
        Disposed+=delegate{tip.Dispose();menu.Dispose();ticker.Dispose();trackMenu.Dispose();timer.Dispose();
            autoPreview.Dispose();tapClock.Dispose();caption.Dispose();small.Dispose();strong.Dispose();queryFont.Dispose();finderFont.Dispose();};
        if(!test)timer.Start();
    }
    // 音效快搜与「找功能」共用输入和列表，保持焦点、输入法、拖入与按键路径一致。
    class ResultList:ListBox {
        public Action Scrolled;
        public bool Compact;
        int wheel;
        public void Mode(bool compact){
            if(Compact==compact)return;
            Compact=compact;wheel=0;
            if(IsHandleCreated)RecreateHandle();
        }
        protected override CreateParams CreateParams {
            get{
                var p=base.CreateParams;
                if(Compact)p.Style&=~0x00200000; // 系统浅色滚动条改为侧边滑块。
                return p;
            }
        }
        protected override void WndProc(ref Message m){
            if(Compact&&m.Msg==0x20a){
                wheel+=(short)(m.WParam.ToInt64()>>16);
                if(Math.Abs(wheel)>=120&&Items.Count>0){
                    int limit=Math.Max(0,Items.Count-ClientSize.Height/ItemHeight);
                    TopIndex=Math.Max(0,Math.Min(limit,TopIndex-wheel/120));
                    wheel%=120;
                }
                return;
            }
            base.WndProc(ref m);
            if((m.Msg==0x115||m.Msg==0x20a||m.Msg==0x197)&&Scrolled!=null)Scrolled();
        }
    }
    class Tile:Control {
        public Tile(){
            DoubleBuffered=true;TabStop=false;Cursor=Cursors.Hand;
            AccessibleRole=AccessibleRole.PushButton;
            MouseEnter+=delegate{Invalidate();};MouseLeave+=delegate{Invalidate();};
        }
        public bool Hot {get{return ClientRectangle.Contains(PointToClient(Cursor.Position));}}
    }
    readonly Tile clear=new Tile(),pin=new Tile(),trackButton=new Tile(),exitButton=new Tile(),meta=new Tile();
    readonly Tile rail=new Tile();
    readonly Label empty=new Label();
    readonly Font caption=new Font("Microsoft YaHei UI",12f,GraphicsUnit.Pixel),
        strong=new Font("Microsoft YaHei UI",12.5f,FontStyle.Bold,GraphicsUnit.Pixel),
        small=new Font("Microsoft YaHei UI",11f,GraphicsUnit.Pixel),
        queryFont=new Font("Microsoft YaHei UI",14f,GraphicsUnit.Pixel);
    Font finderFont;
    readonly ToolTip tip=new ToolTip{InitialDelay=480,ReshowDelay=120};
    readonly ContextMenuStrip trackMenu=new ContextMenuStrip();
    readonly System.Windows.Forms.Timer ticker=new System.Windows.Forms.Timer{Interval=100};
    Packet context;
    int trackRev,selectedTrack=-1,total;
    bool pinned=true,starDown,received;
    string lastRange="";
    long feedbackUntil;
    Rectangle field;
    const TextFormatFlags Line=TextFormatFlags.SingleLine|TextFormatFlags.NoPrefix|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPadding;
    static void Ink(Graphics g,string s,Font font,int x,int y,int w,int h,string color,TextFormatFlags align=TextFormatFlags.Left){
        if(w>0)TextRenderer.DrawText(g,s??"",font,new Rectangle(x,y,w,h),Hex(color),Line|align);
    }
    static GraphicsPath Curve(Rectangle box,int radius){
        var frame=new GraphicsPath();
        int d=radius*2;
        frame.AddArc(box.Left,box.Top,d,d,180,90);frame.AddArc(box.Right-d,box.Top,d,d,270,90);
        frame.AddArc(box.Right-d,box.Bottom-d,d,d,0,90);frame.AddArc(box.Left,box.Bottom-d,d,d,90,90);
        frame.CloseFigure();return frame;
    }
    static void Card(Graphics g,Rectangle r,int radius,string fill,string stroke){
        using(var path=Curve(r,radius))using(var brush=new SolidBrush(Hex(fill)))using(var pen=new Pen(Hex(stroke))){
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.FillPath(brush,path);g.DrawPath(pen,path);
        }
    }
    void InitQuick(){
        finderFont=query.Font;
        empty.TextAlign=ContentAlignment.MiddleCenter;empty.Font=caption;empty.ForeColor=Hex("A7BBD0");
        Controls.AddRange(new Control[]{empty,clear,trackButton,pin,meta,exitButton,rail});
        rail.AccessibleName="滚动搜索结果";rail.AccessibleRole=AccessibleRole.ScrollBar;
        rail.Paint+=delegate(object sender,PaintEventArgs e){
            int rows=list.ClientSize.Height/list.ItemHeight;
            if(list.Items.Count<=rows)return;
            int size=Math.Max(24,rail.Height*rows/list.Items.Count);
            int y=(rail.Height-size)*Math.Max(0,list.TopIndex)/Math.Max(1,list.Items.Count-rows);
            Card(e.Graphics,new Rectangle(3,y,4,size-1),2,rail.Hot?"839FBD":"4C5F76",rail.Hot?"839FBD":"4C5F76");
        };
        rail.MouseDown+=RailScroll;rail.MouseMove+=RailScroll;
        rail.MouseUp+=delegate{query.Focus();};
        clear.AccessibleName="清空搜索";pin.AccessibleName="切换置顶，右键调节不透明度";
        trackButton.AccessibleName="选择插入音轨";exitButton.AccessibleName="关闭音效快搜";
        meta.AccessibleName="刷新序列和音轨";list.AccessibleName="搜索结果";
        tip.SetToolTip(clear,"清空搜索");tip.SetToolTip(pin,"取消置顶 · 右键调节不透明度");
        tip.SetToolTip(meta,"点击刷新序列、时间码和音轨");tip.SetToolTip(trackButton,"选择本次插入的目标音轨");
        tip.SetToolTip(query,"输入文件名或目录 · Shift + 空格 分词");
        tip.SetToolTip(list,"单击试听 · 双击插入并关闭 · 拖动原文件到时间线 · 右键定位");
        empty.Visible=false;
        meta.Paint+=DrawMeta;clear.Paint+=DrawClear;pin.Paint+=DrawPin;
        trackButton.Paint+=DrawTarget;exitButton.Paint+=delegate(object sender,PaintEventArgs e){
            Ink(e.Graphics,"Esc 关闭",small,0,0,exitButton.Width-13,exitButton.Height,exitButton.Hot?"8DC8FF":"D5E3F1",TextFormatFlags.Right);
        };
        exitButton.Click+=delegate{Dismiss(true);};
        clear.Click+=delegate{query.Clear();query.Focus();};
        pin.MouseClick+=delegate(object sender,MouseEventArgs e){
            if(e.Button==MouseButtons.Right){
                opacitySlider.Visible=opacityText.Visible=!opacitySlider.Visible;Invalidate();
            }else if(e.Button==MouseButtons.Left){
                pinned=!pinned;TopMost=pinned;pin.Invalidate();
                tip.SetToolTip(pin,(pinned?"取消置顶":"置顶")+" · 右键调节不透明度");
            }
            query.Focus();
        };
        query.GotFocus+=delegate{Invalidate(field);};
        query.LostFocus+=delegate{Invalidate(field);};
        MouseDown+=delegate(object sender,MouseEventArgs e){if(!finder&&field.Contains(e.Location))query.Focus();};
        meta.Click+=delegate{RequestTracks();query.Focus();};
        trackButton.Click+=delegate{ShowTracks();};
        trackMenu.ShowImageMargin=false;trackMenu.Font=help.Font;trackMenu.Renderer=new QuickMenuStyle();
        trackMenu.Closed+=delegate{if(Visible)query.Focus();};
        note.TextChanged+=delegate{
            if(finder)return;
            feedbackUntil=String.IsNullOrEmpty(note.Text)?0:elapsed.ElapsedMilliseconds+3400;
            meta.Invalidate();
        };
        list.Scrolled=delegate{if(!finder){rail.Invalidate();VisibleWaves();}};
        ticker.Tick+=delegate{
            if(feedbackUntil>0&&elapsed.ElapsedMilliseconds>feedbackUntil){feedbackUntil=0;meta.Invalidate();}
            VisibleWaves();
        };
        VisibleChanged+=delegate{ticker.Enabled=Visible&&!finder;};
        Activated+=delegate{if(!finder&&!test&&received)RequestTracks();};
    }
    void RailScroll(object sender,MouseEventArgs e){
        if(e.Button!=MouseButtons.Left||!rail.Visible||list.Items.Count==0)return;
        int rows=list.ClientSize.Height/list.ItemHeight,max=list.Items.Count-rows;
        int size=Math.Max(24,rail.Height*rows/list.Items.Count);
        if(max>0)list.TopIndex=Math.Max(0,Math.Min(max,(e.Y-size/2)*max/Math.Max(1,rail.Height-size)));
    }
    void LayoutQuick(int h){
        int w=ClientSize.Width;
        ClientSize=new Size(w,h);
        using(var path=Curve(new Rectangle(0,0,w,h),11))Region=new Region(path);
        int targetWidth=85;
        pin.SetBounds(w-34,14,25,36);trackButton.SetBounds(w-39-targetWidth,16,targetWidth,32);
        field=new Rectangle(15,13,trackButton.Left-24,38);
        clear.SetBounds(field.Right-30,field.Top+3,28,32);clear.BackColor=query.BackColor;
        query.SetBounds(50,field.Top+(field.Height-query.PreferredHeight)/2,Math.Max(20,clear.Left-51),query.PreferredHeight);
        meta.SetBounds(13,65,w-26,32);
        int body=h-144;
        int rows=Math.Max(1,body/56);
        int line=Math.Min(80,body/rows);
        list.ItemHeight=Math.Max(36,line);
        list.SetBounds(13,97,w-26,list.ItemHeight*rows);
        rail.SetBounds(w-12,list.Top+3,10,list.Height-6);
        empty.Bounds=list.Bounds;
        exitButton.SetBounds(w-68,h-37,66,35);exitButton.BackColor=Hex("171D23");
        opacityText.SetBounds(12,h-36,105,32);opacitySlider.SetBounds(122,h-32,w-204,24);
        Invalidate();
    }
    protected override void OnPaint(PaintEventArgs e){
        base.OnPaint(e);if(finder||field.Width<=0)return;
        var g=e.Graphics;int w=ClientSize.Width,h=ClientSize.Height;
        using(var fill=new SolidBrush(Hex("171D23")))g.FillRectangle(fill,0,h-38,w,38);
        using(var edge=new Pen(Hex("3F4956")))using(var frame=Curve(new Rectangle(0,0,w-1,h-1),10)){
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.DrawPath(edge,frame);g.DrawLine(edge,1,63,w-2,63);g.DrawLine(edge,1,h-38,w-2,h-38);
        }
        Card(g,field,5,"171D23",query.Focused?"659ED6":"46698C");
        using(var pen=new Pen(Hex("A6BED5"),1.2f)){
            g.DrawEllipse(pen,29,25,11,11);g.DrawLine(pen,38,34,43,39);
        }
        if(opacitySlider.Visible)return;
        bool wide=w>=428;
        Ink(g,wide?"Space 试听":"空格 试听",small,14,h-38,w/5,37,"D5E3F1");
        Ink(g,wide?"Enter 插入保留":"Enter 插入",small,w*26/100,h-38,w/4,37,"D5E3F1");
        Ink(g,wide?"Shift+Enter 插入关闭":"⇧Enter 插入关闭",small,w*53/100,h-38,exitButton.Left-w*53/100,37,"D5E3F1");
    }
    void DrawClear(object sender,PaintEventArgs e){
        if(query.TextLength==0)return;
        e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
        using(var p=new Pen(Hex(clear.Hot?"FFFFFF":"A8BBD0"),1.25f)){
            e.Graphics.DrawLine(p,11,13,17,19);e.Graphics.DrawLine(p,11,19,17,13);
        }
    }
    void DrawPin(object sender,PaintEventArgs e){
        var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;
        using(var p=new Pen(Hex(pin.Hot?"FFFFFF":pinned?"B8D9F5":"8594AA"),1.2f)){
            if(!pinned){g.TranslateTransform(12,18);g.RotateTransform(39);g.TranslateTransform(-12,-18);}
            g.DrawPolygon(p,new[]{new Point(9,11),new Point(15,11),new Point(14,16),new Point(17,20),new Point(7,20),new Point(10,16)});
            g.DrawLine(p,12,20,12,25);
        }
    }
    void DrawMeta(object sender,PaintEventArgs e){
        int w=meta.Width;
        if(received&&total>0&&feedbackUntil>0){
            Ink(e.Graphics,note.Text,caption,0,0,w,32,note.Text.StartsWith("已")?"92E2CA":"F6CC8A");return;
        }
        string count=!received?"读取音效库…":(total>list.Items.Count?list.Items.Count+" / ":"")+total+" 条";
        string right=context!=null?(context.ok?(context.sequenceName+"    "+context.timecode):context.text):"";
        int left=w>=365?176:126;
        Ink(e.Graphics,"全库   ·   "+count,caption,0,0,left,32,"B6C9DD");
        Ink(e.Graphics,right,caption,left,0,w-left,32,"AFC4DA",TextFormatFlags.Right);
    }
    bool HasTrack(){
        return context!=null&&context.ok&&!String.IsNullOrEmpty(context.sequenceID)&&context.tracks!=null&&selectedTrack>=0&&selectedTrack<context.tracks.Length;
    }
    void RequestTracks(){
        if(!test&&!finder)Send(new{op="tracks",rev=++trackRev});
    }
    void SetTracks(Packet p){
        if(context==null||context.sequenceID!=p.sequenceID||selectedTrack<0||p.tracks==null||selectedTrack>=p.tracks.Length)selectedTrack=p.track;
        context=p;meta.Invalidate();trackButton.Invalidate();
        tip.SetToolTip(meta,p.ok?p.sequenceName+"    "+p.timecode+" · 点击刷新":p.text);
        tip.SetToolTip(trackButton,HasTrack()?"A"+(selectedTrack+1)+"   "+p.tracks[selectedTrack].name+" · 选择音轨":"读取或刷新音轨");
    }
    void DrawTarget(object sender,PaintEventArgs e){
        bool has=HasTrack(),locked=has&&context.tracks[selectedTrack].locked,occupied=has&&context.tracks[selectedTrack].busy;
        string name=has?context.tracks[selectedTrack].name:"";
        if(String.IsNullOrEmpty(name))name="音效";
        string label=has?"A"+(selectedTrack+1)+"   "+(locked?"锁定":occupied?"占用":name):"选择音轨";
        int w=trackButton.Width;
        bool warn=locked||occupied;
        Card(e.Graphics,new Rectangle(0,0,w-1,31),5,warn?"453932":"293C52",warn?"AF8052":trackButton.Hot?"82BBF2":"4E739B");
        Ink(e.Graphics,label,caption,8,0,w-24,31,warn?"FFD4A2":"C6E1FF",TextFormatFlags.HorizontalCenter);
        using(var b=new SolidBrush(Hex("BED5EF")))e.Graphics.FillPolygon(b,new[]{new Point(w-14,15),new Point(w-8,15),new Point(w-11,18)});
    }
    void ShowTracks(){
        while(trackMenu.Items.Count>0)trackMenu.Items[0].Dispose();
        var snapshot=context;
        if(snapshot!=null&&snapshot.ok&&snapshot.tracks!=null){
            for(int i=0;i<snapshot.tracks.Length;i++){
                int index=i;var t=snapshot.tracks[i];string label=t.name??"";
                if(label.Length>24)label=label.Substring(0,23)+"…";
                var item=trackMenu.Items.Add((i==selectedTrack?"✓  ":"    ")+"A"+(i+1)+"    "+label.Replace("&","&&")+(t.locked?"  ·  已锁定":t.busy?"  ·  此处有片段":""),null,delegate{
                    if(context==null||snapshot.sequenceID!=context.sequenceID||context.tracks==null||index>=context.tracks.Length){RequestTracks();return;}
                    selectedTrack=index;SetTracks(context);
                    note.Text="插入到 A"+(index+1)+"   "+t.name;query.Focus();
                });
                item.Enabled=!t.locked;
            }
        }
        trackMenu.Items.Add("刷新音轨和时间码",null,delegate{RequestTracks();});
        foreach(ToolStripItem item in trackMenu.Items){item.ForeColor=Hex("DBE8F8");item.Padding=new Padding(7,5,7,5);}
        trackMenu.Show(trackButton,new Point(trackButton.Width,trackButton.Height+3),ToolStripDropDownDirection.BelowLeft);
    }
    void VisibleWaves(){
        if(test||finder||!Visible||!received||list.Items.Count==0||list.TopIndex<0)return;
        int start=list.TopIndex,end=Math.Min(list.Items.Count,start+list.ClientSize.Height/list.ItemHeight);
        string range=revision+":"+start+":"+end;
        if(lastRange==range||end<=start)return;
        lastRange=range;
        int[] ids=new int[end-start];
        for(int i=start;i<end;i++)ids[i-start]=((Row)list.Items[i]).id;
        Send(new{op="waves",rev=revision,ids=ids});
    }
    bool IsStar(int x){return x>=list.ClientSize.Width-30&&x<list.ClientSize.Width;}
    void DrawSound(DrawItemEventArgs e,Row item,bool sel){
        var g=e.Graphics;
        int w=e.Bounds.Width,y=e.Bounds.Y+3,h=e.Bounds.Height-7,mid=y+h/2;
        using(var b=new SolidBrush(BackColor))g.FillRectangle(b,e.Bounds);
        Card(g,new Rectangle(0,y,w-1,h),6,sel?"233143":"22262D",sel?"4F77A3":"353D47");
        bool on=playing==item.id;
        using(var b=new SolidBrush(Hex(on?"5188B7":sel?"345173":"333C49")))g.FillEllipse(b,10,mid-13,26,26);
        using(var pen=new Pen(Hex(sel?"ADD6FF":"E3EBF5"),1.2f)){
            if(on)g.FillRectangle(pen.Brush,19,mid-4,8,8);
            else g.DrawPolygon(pen,new[]{new Point(20,mid-5),new Point(28,mid),new Point(20,mid+5)});
        }
        int capY=y+Math.Max(0,(h-46)/2);
        string name=item.title??"";
        int dot=name.LastIndexOf('.');
        if(dot>0&&".wav.mp3.aac.ogg.m4a.flac.aif.aiff.wma.opus.".Contains(name.Substring(dot).ToLowerInvariant()+"."))name=name.Substring(0,dot);
        Ink(g,name,strong,45,capY,w-145,20,"E7F0FA");
        string seconds=item.duration>0?item.duration.ToString("0.00",System.Globalization.CultureInfo.InvariantCulture)+" s":"";
        Ink(g,seconds,caption,w-99,capY,68,20,"A9C2DE",TextFormatFlags.Right);
        var star=new PointF[10];
        for(int j=0;j<10;j++){
            double angle=Math.PI*(j*.2-.5),radius=j%2==0?6.9:3.1;
            star[j]=new PointF(w-16+(float)(Math.Cos(angle)*radius),capY+10+(float)(Math.Sin(angle)*radius));
        }
        using(var pen=new Pen(Hex(item.favorite?"FFBF5B":"A4BBD1"))){
            if(item.favorite)g.FillPolygon(pen.Brush,star);else g.DrawPolygon(pen,star);
        }
        int[] samples=item.peaks;
        if(samples==null||samples.Length==0){
            Ink(g,item.detail,small,45,capY+22,w-58,20,"90A4BC");return;
        }
        int bars=Math.Max(1,Math.Min(samples.Length,(w-57)/3)),axis=capY+34;
        using(var pen=new Pen(Hex(sel?"8CBDED":"708DAF"),1.45f)){
            for(int j=0;j<bars;j++){
                int amp=0;
                for(int k=j*samples.Length/bars;k<(j+1)*samples.Length/bars;k++)amp=Math.Max(amp,samples[k]);
                float span=Math.Max(.65f,Math.Min(16,amp)*.66f);
                float x=46+(w-58)*j/(float)Math.Max(1,bars-1);
                g.DrawLine(pen,x,axis-span,x,axis+span);
            }
        }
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
        const int height=360,margin=8,gap=32;
        int width=Math.Min(480,area.Width-2*margin);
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
        int compact=Math.Max(200,Math.Max(above,below));
        compact=Math.Min(compact,bottom-top);
        int y=above>=below?p.Y-gap-compact:p.Y+gap;
        return new Rectangle(x,Math.Max(top,Math.Min(y,bottom-compact)),width,compact);
    }
    void LayoutRows(int height){
        if(!finder){LayoutQuick(height);return;}
        ClientSize=new Size(552,height);
        list.ItemHeight=36;list.SetBounds(16,79,520,height-122);
        note.SetBounds(16,height-36,520,26);
        query.SetBounds(16,39,520,30);
    }
    void SetMode(bool tools){
        finder=tools;
        list.Mode(!tools);rail.Visible=!tools;
        if(tools)Region=null;
        ticker.Enabled=Visible&&!tools;
        empty.Visible=false;list.Visible=true;
        title.Visible=help.Visible=note.Visible=tools;
        opacityText.Visible=opacitySlider.Visible=false;
        clear.Visible=pin.Visible=trackButton.Visible=exitButton.Visible=meta.Visible=!tools;
        BackColor=list.BackColor=tools?Hex("1C222B"):Hex("1B2027");
        query.BorderStyle=tools?BorderStyle.FixedSingle:BorderStyle.None;
        query.BackColor=tools?Hex("303D50"):Hex("171D23");
        query.Font=tools?finderFont:queryFont;
        help.Width=422;TopMost=!tools&&pinned;
        ClientSize=new Size(tools?552:480,tools?410:360);
        UpdateOpacity();
        LayoutRows(ClientSize.Height);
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
            ClientSize=target.Size;LayoutRows(target.Height);Location=target.Location;
            if(!reopen){selectedTrack=-1;context=null;}
            RequestTracks();
        }
        if(!reopen){composing=false;query.Clear();list.Items.Clear();Show();}
        BringToFront();Activate();SetForegroundWindow(Handle);query.Focus();
        if(reopen)query.SelectAll();
        Search();
        BeginInvoke((Action)(()=>{if(Visible&&!dragging){BringToFront();Activate();query.Focus();}}));
    }
    void Search(){
        Stop();pressed=-1;list.Items.Clear();lastRange="";total=0;received=false;
        note.Text=finder?"正在查找功能…":"正在读取音效索引…";
        if(!finder){empty.Visible=false;list.Visible=true;clear.Invalidate();meta.Invalidate();list.Invalidate();rail.Invalidate();}
        Send(new{op="query",q=query.Text,rev=++revision,finder=finder});
    }
    void Dismiss(bool restore){
        menu.Close();trackMenu.Close();Stop();Hide();revision++;trackRev++;
        if(!finder&&!test)Send(new{op="waves",rev=revision-1,ids=new int[0]});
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
        if(context!=null&&context.ok&&HasTrack()&&context.tracks[selectedTrack].locked){
            note.Text="A"+(selectedTrack+1)+" 已锁定，请选择其他音轨";ShowTracks();return;
        }
        Stop();busy=true;stay=keep;
        note.Text="正在插入…";
        if(HasTrack())Send(new{op="insert",id=r.id,rev=revision,track=selectedTrack,sequenceID=context.sequenceID});
        else Send(new{op="insert",id=r.id,rev=revision});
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
            else if(p.op=="tracks"&&!finder&&p.rev==trackRev)SetTracks(p);
            else if(p.op=="peaks"&&!finder&&p.rev==revision&&p.id>=0&&p.id<list.Items.Count){
                var item=(Row)list.Items[p.id];
                if(item.id==p.id){item.peaks=p.peaks;item.duration=p.duration;list.Invalidate(list.GetItemRectangle(p.id));}
            }
            else if(p.op=="exit"){Release();Stop();Application.ExitThread();}
            else if(p.op=="rows"&&p.rev==revision){
                list.BeginUpdate();list.Items.Clear();list.Items.AddRange(p.rows);
                if(list.Items.Count>0)list.SelectedIndex=0;
                list.EndUpdate();
                total=Math.Max(list.Items.Count,p.total);received=true;
                note.Text=finder||total==0?p.text:"";meta.Invalidate();
                if(!finder){list.Visible=total>0;empty.Visible=total==0;empty.Text=p.text;rail.Invalidate();VisibleWaves();}
            }else if(p.op=="result"){
                busy=false;if(p.rev!=revision)return;
                note.Text=p.text;
                if(p.ok&&!stay)Dismiss(true);
                else if(!finder)RequestTracks();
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
                foreach(Row item in app.list.Items){item.peaks=new int[173];for(int j=0;j<173;j++)item.peaks[j]=(int)(2+14*Math.Abs(Math.Sin(j*1.71)*Math.Cos(j*.12)));}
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
