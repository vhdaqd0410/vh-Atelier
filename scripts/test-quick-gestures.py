"""独立 WinForms 测试。仅用虚拟时钟和模拟结果，不注册系统按键或启动资源管理器。"""
from pathlib import Path
import json
import os
import subprocess
import tempfile
import sys

sys.stdout.reconfigure(encoding="utf8")

ROOT = Path(__file__).resolve().parents[1]
DRIVER = r'''
using System;
using System.Text;
using System.Windows.Forms;
using System.Reflection;
using Group=StudioSearch.TapGroup;
class QuickChecks {
    static void Check(bool pass){if(!pass)throw new Exception("unexpected gesture");}
    static string Tap(Group g,int time){
        Check(g.Step(true,true,time,320,(uint)time)==null);
        return g.Step(false,true,time+55,320,(uint)(time+55));
    }
    [STAThread] static int Main(){
        try{
            Console.OutputEncoding=new UTF8Encoding(false);
            var g=new Group{vk=17,twice="quick"};
            Check(Tap(g,0)==null&&Tap(g,150)=="quick");
            Check(Tap(g,700)==null&&Tap(g,1300)==null);
            g.Prime(false);g.thrice="finder";
            Check(Tap(g,1800)==null&&Tap(g,1930)==null&&Tap(g,2060)=="finder");
            Check(Tap(g,2600)==null&&Tap(g,2730)==null);
            Check(g.Step(false,true,3120,320,2785)=="quick");
            Check(Tap(g,4000)==null);
            g.Step(true,true,4100,320,4100);
            Check(g.Step(true,true,4430,320,4100)==null&&g.Step(false,true,4700,320,4700)==null);
            g.thrice=null;
            Check(Tap(g,4800)==null);g.Prime(false);
            Check(Tap(g,4910)==null);
            g.Step(true,true,5040,320,5040);g.Step(true,true,5060,320,5060);
            Check(g.Step(false,true,5090,320,5090)==null);
            Check(Tap(g,5200)==null);
            using(var app=new StudioSearch(true)){
                var handle=app.Handle;
                var t=app.GetType();var f=BindingFlags.NonPublic|BindingFlags.Instance;
                var menu=(ContextMenuStrip)t.GetField("menu",f).GetValue(app);
                var row=new StudioSearch.Row{id=7,file="fixture.wav",title="示例"};
                var make=t.GetMethod("BuildMenu",f);
                make.Invoke(app,new object[]{row});Check(menu.Items.Count==2&&menu.Items[0].Text.Contains("收藏音效"));
                menu.Items[0].PerformClick();
                row.favorite=true;
                make.Invoke(app,new object[]{row});Check(menu.Items.Count==2&&menu.Items[0].Text.Contains("取消收藏"));
                menu.Items[0].PerformClick();menu.Items[1].PerformClick();
                t.GetField("revision",f).SetValue(app,1);menu.Items[1].PerformClick();
            }
            return 0;
        }catch(Exception ex){Console.Error.WriteLine(ex);return 1;}
    }
}'''
with tempfile.TemporaryDirectory(prefix='vh-quick-') as temp:
    folder=Path(temp)
    compiler=Path(os.environ['SystemRoot'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    (folder/'Checks.cs').write_text(DRIVER,encoding='utf8')
    subprocess.run([compiler,'/nologo','/nowarn:0649','/target:exe','/main:QuickChecks',
                    '/r:System.Web.Extensions.dll','/r:System.Drawing.dll','/r:System.Windows.Forms.dll',
                    '/codepage:65001','/out:Checks.exe',ROOT/'bg/StudioSearch.cs','Checks.cs'],
                   cwd=folder,timeout=15,check=True)
    output=subprocess.check_output([folder/'Checks.exe'],cwd=folder,timeout=8,encoding='utf8')
    messages=[json.loads(line) for line in output.splitlines() if line]
    assert [m['op'] for m in messages]==['favorite','favorite','reveal']
    assert [m.get('ok') for m in messages]==[True,False,None]
    assert all(m['id']==7 and m['rev']==0 for m in messages)
print('快搜原生测试通过 · 双击与三击区分、长按、过慢、修饰键组合、窗口切换复位、菜单与失效操作')
