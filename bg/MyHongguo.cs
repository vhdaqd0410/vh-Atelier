// Use only the visible controls of the user's MyHongguo window. No keyboard injection.
using System;
using System.IO;
using System.Linq;
using System.Diagnostics;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Automation;
using System.Web.Script.Serialization;
using System.Runtime.InteropServices;

class DesktopDrama {
    static AutomationElement root;
    static readonly JavaScriptSerializer json = new JavaScriptSerializer();
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr handle);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr handle,int mode);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr handle);
    static void Require(bool ok, string msg) { if(!ok) throw new Exception(msg); }

    static string Locate() {
        string link=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),"MyDouyin.exe.lnk");
        Require(File.Exists(link),"请在桌面保留 MyDouyin.exe.lnk，或先打开 MyHongguo");
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        string file=shell.CreateShortcut(link).TargetPath;
        Require(String.Equals(Path.GetFileName(file),"MyDouyin.exe",StringComparison.OrdinalIgnoreCase)
            && Path.IsPathRooted(file) && !file.StartsWith(@"\\") && File.Exists(file),"快捷方式失效，请先手动打开 MyHongguo");
        return file;
    }
    static Process[] Running() {
        return Process.GetProcessesByName("MyDouyin").Where(p=>p.MainWindowHandle!=IntPtr.Zero).ToArray();
    }
    static void Connect(bool launch,bool show) {
        var running=Running();
        if(running.Length==0 && launch){
            var file=Locate();
            if(Process.GetProcessesByName("MyDouyin").Length==0)
                Process.Start(new ProcessStartInfo(file){WorkingDirectory=Path.GetDirectoryName(file),UseShellExecute=false});
            for(int i=0;i<55 && running.Length==0;i++){Thread.Sleep(200);running=Running();}
        }
        var found=running.Where(p=>p.MainWindowTitle=="MyHongguo").ToArray();
        Require(found.Length==1,found.Length>1?"请仅保留一个 MyHongguo 窗口":"请打开 MyDouyin 并切换到 MyHongguo 红果模式");
        var handle=found[0].MainWindowHandle;
        if(IsIconic(handle) && show){ShowWindowAsync(handle,9);Thread.Sleep(300);}
        if(show) SetForegroundWindow(handle);
        root=AutomationElement.FromHandle(handle);
        Require(root.Current.ProcessId==found[0].Id,"窗口已变化，请重试");
    }
    static AutomationElement Find(AutomationElement parent,ControlType type,string name) {
        return parent.FindFirst(TreeScope.Descendants,new AndCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty,type),
            new PropertyCondition(AutomationElement.NameProperty,name)));
    }
    static AutomationElement Wait(Func<AutomationElement> read, int attempts) {
        for(int i=0;i<attempts;i++){
            var e=read();
            if(e!=null)return e;
            Thread.Sleep(140);
        }
        return null;
    }
    static AutomationElement Button(string name){return Find(root,ControlType.Button,name);}
    static void Click(AutomationElement e) {
        Require(e!=null && e.Current.IsEnabled,"客户端没有显示对应按钮，请检查当前页面");
        object p;
        Require(e.TryGetCurrentPattern(InvokePattern.Pattern,out p),"客户端未提供可操作按钮，请在客户端点击");
        ((InvokePattern)p).Invoke();
    }
    static IEnumerable<AutomationElement> All(AutomationElement parent,ControlType type) {
        return parent.FindAll(TreeScope.Descendants,new PropertyCondition(AutomationElement.ControlTypeProperty,type)).Cast<AutomationElement>();
    }
    static AutomationElement Results(string query){
        if(Find(root,ControlType.Text,"搜索："+query)==null)return null;
        return All(root,ControlType.List).FirstOrDefault(list=>All(list,ControlType.ListItem).Any());
    }
    static IEnumerable<AutomationElement> Titles(AutomationElement list) {
        return All(list,ControlType.ListItem).SelectMany(r=>All(r,ControlType.Button))
            .Where(b=>!String.IsNullOrWhiteSpace(b.Current.Name) && b.Current.Name.Length<=150);
    }
    static int CountEpisodes(){
        foreach(var e in All(root,ControlType.Text)){
            var match=Regex.Match(e.Current.Name??"", @"^(?:共|全|更新至)\s*(\d{1,4})\s*集$");
            if(match.Success)return int.Parse(match.Groups[1].Value);
        }
        return 0;
    }
    static void CheckTitle(string title){
        Require(title.Length>0 && Find(root,ControlType.Text,title)!=null &&
            (Find(root,ControlType.Text,"选集")!=null || Button("收起选集")!=null),
            "请在 MyHongguo 打开本剧并展开选集，或重新搜索");
    }
    static object Execute(string[] a) {
        Require(a.Length==4,"请求参数不完整");
        var action=a[0];var query=a[1];var title=a[2];
        if(action=="probe")return new{ok=true,located=Path.GetFileName(Locate())};
        Connect(action=="launch"||action=="search",action!="read");
        if(action=="launch")return new{ok=true};
        if(action=="pin"){
            var b=Button("窗口置顶")??Button("取消置顶")??Button("取消窗口置顶");
            Click(b);
            return new{ok=true};
        }
        if(action=="search"){
            Require(query.Length>0 && query.Length<=100 && !query.Any(Char.IsControl),"请输入正确的剧名");
            var edit=Wait(()=>Find(root,ControlType.Edit,"搜索"),30);
            Require(edit!=null,"请在 MyHongguo 打开搜索页");
            var input=(ValuePattern)edit.GetCurrentPattern(ValuePattern.Pattern);
            edit.SetFocus();
            input.SetValue(query);
            Thread.Sleep(160);
            Require(input.Current.Value==query,"剧名未写入，请确认红果模式");
            var go=Wait(()=>Button("搜索按钮"),8);
            if(go!=null)Click(go);
            else if(Results(query)==null)throw new Exception("已填好剧名，请在 MyHongguo 按回车，再点读取结果");
        }
        if(action=="search"||action=="results"||action=="choose"){
            var list=Wait(()=>Results(query),action=="search"?40:4);
            Require(list!=null,"未读到搜索结果，请检查客户端的剧名或稍后点读取结果");
            if(action!="choose"){
                var names=Titles(list).Select(x=>x.Current.Name).Distinct().Take(30).ToArray();
                Require(names.Length>0,"客户端仍在加载或没有结果，请稍后点读取结果");
                return new{ok=true,names=names};
            }
            var matches=Titles(list).Where(x=>x.Current.Name==title).ToArray();
            Require(matches.Length==1,"结果有变动或同名剧，请在客户端选好后同步");
            Click(matches[0]);
            Wait(()=>Find(root,ControlType.Text,title),25);
        }
        if(action=="choose"||action=="read"){
            int count=0;
            for(int i=0;i<24 && count==0;i++){Thread.Sleep(150);count=CountEpisodes();}
            Require(count>0,"请在客户端进入剧集详情或展开选集后同步");
            var first=All(root,ControlType.Text).Select(x=>x.Current.Name).FirstOrDefault();
            if(action=="read")title=first;
            Require(title==first && !String.IsNullOrWhiteSpace(title),"未能确认当前剧名，请重试");
            CheckTitle(title);
            var epText=All(root,ControlType.Text).Select(x=>x.Current.Name).FirstOrDefault(x=>Regex.IsMatch(x??"",@"^第\s*\d+\s*集$"));
            return new{ok=true,title=title,count=count,episode=epText==null?0:int.Parse(Regex.Match(epText,@"\d+").Value)};
        }
        Require(action=="play","不支持的操作");
        CheckTitle(title);
        int ep=int.Parse(a[3]);
        Require(ep>0&&ep<=CountEpisodes(),"集数超出当前剧集范围");
        string label="第"+ep+"集";
        var target=Button(label);
        if(target==null){
            foreach(var tab in All(root,ControlType.Button)){
                var m=Regex.Match(tab.Current.Name??"",@"^(\d+)\s*[-–]\s*(\d+)$");
                if(m.Success && ep>=int.Parse(m.Groups[1].Value) && ep<=int.Parse(m.Groups[2].Value)){Click(tab);break;}
            }
            target=Wait(()=>Button(label),12);
        }
        CheckTitle(title);
        Click(target);
        var confirmed=Wait(()=>Find(root,ControlType.Text,"第 "+ep+" 集"),8);
        return new{ok=true,confirmed=confirmed!=null};
    }
    [STAThread] static void Main(string[] args) {
        Console.OutputEncoding=new UTF8Encoding(false);
        try {Console.WriteLine(json.Serialize(Execute(args)));}
        catch(Exception e){Console.WriteLine(json.Serialize(new{ok=false,error=e.Message}));}
    }
}
