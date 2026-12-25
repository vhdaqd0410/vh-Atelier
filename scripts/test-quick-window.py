"""Native quick-search window, Z order, drag visibility and placement regression."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import win32event
import win32process
import win32service

sys.stdout.reconfigure(encoding='utf-8')
root=Path(__file__).resolve().parents[1]
driver=r'''
using System;
using System.Windows.Forms;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
class QuickWindowTest {
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h,int index);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,int cmd);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    static BindingFlags flags=BindingFlags.NonPublic|BindingFlags.Instance;
    static object Call(StudioSearch w,string name,params object[] args){
        return w.GetType().GetMethod(name,flags).Invoke(w,args);
    }
    static void Check(bool condition,string what){if(!condition)throw new Exception(what);}
    static bool Above(Form w,Form host){
        for(IntPtr h=GetWindow(w.Handle,3);h!=IntPtr.Zero;h=GetWindow(h,3))if(h==host.Handle)return false;
        return true;
    }
    [STAThread] static int Main(){
        try{
            SetProcessDPIAware(); Application.EnableVisualStyles();
            using(var w=new StudioSearch(true))using(var host=new Form()){
                IntPtr handle=w.Handle;
                Point openingPoint=Cursor.Position;
                Call(w,"Open",false);Application.DoEvents();
                bool pinned=(GetWindowLong(w.Handle,-20)&8)!=0;
                host.StartPosition=FormStartPosition.Manual;host.Bounds=w.Bounds;host.ShowInTaskbar=false;
                host.Show();host.Activate();host.BringToFront();Application.DoEvents();
                Check(pinned&&Above(w,host)&&w.Visible,"native quick window fell behind another form");
                Check(!w.Bounds.Contains(openingPoint),"covered initial drop point");
                w.Location=new Point(-15000,-15000);Call(w,"Open",false);Application.DoEvents();
                Check(Screen.FromPoint(Cursor.Position).WorkingArea.Contains(w.Bounds),"stale location on repeated open");
                string prefs=System.IO.Path.GetFullPath("opacity.txt");
                Call(w,"ReadOpacity",prefs);
                var slider=(TrackBar)w.GetType().GetField("opacitySlider",flags).GetValue(w);
                slider.Value=14;Application.DoEvents();
                Check(Math.Abs(w.Opacity-.70)<.005,"opacity slider");
                Call(w,"SaveOpacity");
                host.Bounds=w.Bounds;var sample=new Point(w.Left+20,w.Top+20);
                Call(w,"SetDragging",true);Application.DoEvents();
                Check(w.Opacity==0&&WindowFromPoint(sample)==host.Handle,"drag must expose target underneath");
                Call(w,"SetDragging",false);Application.DoEvents();
                Check(Math.Abs(w.Opacity-.70)<.005&&w.Visible&&Above(w,host),"cancelled drag recovery");
                Call(w,"Dismiss",false);Check(!w.Visible,"dismiss");
                Call(w,"Open",true);Application.DoEvents();
                Check(w.Opacity==1&&!w.TopMost&&!slider.Visible,"finder isolated");
                Call(w,"Dismiss",false);
                using(var fresh=new StudioSearch(true)){
                    Call(fresh,"ReadOpacity",prefs);Call(fresh,"Open",false);Application.DoEvents();
                    Check(Math.Abs(fresh.Opacity-.70)<.005,"saved opacity");
                    Call(fresh,"Dismiss",false);
                }
                var place=typeof(StudioSearch).GetMethod("PlaceQuick",BindingFlags.Static|BindingFlags.NonPublic);
                int n=0;
                foreach(Rectangle a in new[]{new Rectangle(-1920,-450,1920,1030),new Rectangle(2560,0,2560,1440),new Rectangle(0,40,1366,728),new Rectangle(-800,0,800,560),new Rectangle(0,0,1024,768)}){
                    for(int i=0;i<=20;i++)for(int j=0;j<=20;j++){
                        var p=new Point(a.Left+i*(a.Width-1)/20,a.Top+j*(a.Height-1)/20);
                        var r=(Rectangle)place.Invoke(null,new object[]{p,a});
                        Check(a.Contains(r)&&!r.Contains(p)&&r.Width==480&&r.Height>=200&&r.Height<=360,"placement "+a+" "+p+" "+r);
                        if(p.Y-a.Top>=450)Check(r.Bottom<=p.Y-32,"should open above");
                        n++;
                    }
                }
                Console.WriteLine("native z-order, placement x"+n+", opacity, pass-through, cancel and finder OK");
            }
            return 0;
        }catch(Exception ex){Console.Error.WriteLine(ex);return 1;}
    }
}'''
with tempfile.TemporaryDirectory(prefix='vh-quick-window-') as temp:
    tmp=Path(temp)
    compiler=Path(os.environ['SystemRoot'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    (tmp/'WindowTest.cs').write_text(driver,encoding='utf-8')
    subprocess.run([compiler,'/nologo','/nowarn:0649','/target:exe','/main:QuickWindowTest',
                    '/r:System.Web.Extensions.dll','/r:System.Drawing.dll','/r:System.Windows.Forms.dll',
                    '/codepage:65001','/out:WindowTest.exe',root/'bg/StudioSearch.cs','WindowTest.cs'],
                   cwd=tmp,timeout=20,check=True)
    # Create the test process on its own desktop before WinForms creates any handles.
    startup=win32process.STARTUPINFO()
    startup.lpDesktop=tmp.name
    desktop=win32service.CreateDesktop(tmp.name,0,0x1ff,None)
    process,thread,_,_=win32process.CreateProcess(str(tmp/'WindowTest.exe'),None,None,None,True,
                                                  0,None,str(tmp),startup)
    try:
        if win32event.WaitForSingleObject(process,12000)!=win32event.WAIT_OBJECT_0:
            win32process.TerminateProcess(process,1)
            raise TimeoutError('quick window')
        assert win32process.GetExitCodeProcess(process)==0
    finally:
        thread.Close()
        process.Close()
        desktop.CloseDesktop()
