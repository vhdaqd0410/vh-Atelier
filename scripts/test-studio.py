"""在临时浏览器里加载真实页。模拟宿主、模型、网络，验证路由和插入回调。"""
import runpy
import sys
from pathlib import Path

MOCK = r'''
<script>
const mock = window.mock = {errors:[], inserts:[], pending:[], sources:0, count:3, jobs:[]};
window.addEventListener('error', e=>mock.errors.push(e.message));
window.addEventListener('unhandledrejection', e=>mock.errors.push(String(e.reason)));
window.SystemPath={EXTENSION:'extension'};
window.CSInterface=function(){
  this.getSystemPath=()=>'/main';
  this.registerKeyEventsInterest=()=>{};
  this.evalScript=(code,cb)=>{
    if(code==='vcGetSelectedClipStr()') cb(JSON.stringify({clip:{mediaPath:'素材.wav',seqStart:12.75,seqName:'第 03 集',inPoint:3,outPoint:8}}));
    else if(code==='vcGetAudioTracks()') cb(JSON.stringify({tracks:Array(mock.count).fill({}),seqName:'第 03 集'}));
    else if(code==='vcGetPlayerPosition()') mock.position=cb;
    else if(code.includes('vcInsertToTimelineStr()')){
      mock.inserts.push(JSON.parse(code.match(/vcInsertPayload=(\{.*?\});return/)[1]));
      mock.pending.push(cb);
    } else throw Error('未知宿主调用 '+code);
  };
};
window.require=name=>({
  os:{homedir:()=>'/home',tmpdir:()=>'/temp'},
  fs:{writeFileSync(){},unlinkSync(){},existsSync:p=>p!=='D:/original/model_specs/dbs.json',readdirSync:dir=>dir==='F:\\OH-WorkSpace'?['audio-v0.9.9-windows-x64']:[],mkdirSync(){},statSync:()=>({size:100000000}),
      readFileSync:p=>p.includes('history.json')?'[{"path":"测试.wav","prompt":"轻雨","dur":3}]':'{}'},
  path:{join:(...p)=>p.join('/'),sep:'/',basename:s=>s.split('/').pop(),dirname:()=>'/main'},
  child_process:{execFile(exe,args,options,cb){mock.jobs.push({exe,args,cb});return {};}},
  http:{request(){return {on(key,cb){this.fail=cb},setTimeout(){},end(){this.fail(Error('无服务'))}}}}
})[name];
window.fetch=async url=>{
  if(!url.endsWith('/api/sources'))throw Error('未知请求');
  if(++mock.sources===1) throw Error('断线');
  return {ok:true,json:async()=>[{id:1,label:'示例音乐源'}]};
};
window.__acCreate={mount(box){box.textContent='声场已载入';return {};}};
localStorage.setItem('vh_ac_pkg_v1','D:/original');
localStorage.setItem('sfxDir','D:/音效');
localStorage.setItem('vh_media_roots','["D:/素材"]');
localStorage.setItem('vh_script_recent','[{"name":"示例剧本"}]');
</script>
<script src="main.js"></script><script src="workbench.js"></script>
<script src="audio-out.js"></script><script src="audiocpp.js"></script><script src="soundtrack.js"></script>
'''
PROBE = r'''
<!doctype html><meta charset="utf-8">
<pre id="report"></pre><iframe id="stage" height="740" width="400" src="panel.html"></iframe>
<script>
const stage=document.querySelector('#stage');
stage.onload=async()=>{
 const win=stage.contentWindow, doc=win.document, m=win.mock;
 const $=s=>doc.querySelector(s), all=s=>[...doc.querySelectorAll(s)];
 const go=name=>win.__atSwitchTab(name), click=s=>$(s).click();
 const active='#panel-audiocpp .ac-card:not([hidden])';
 const push=text=>all(active+' button').find(b=>b.textContent.includes(text)).click();
 const result={passed:0,fails:[]};
 function check(ok,msg){if(ok)result.passed++;else result.fails.push(msg)}
 const settle=async()=>{for(let i=0;i<15;i++)await Promise.resolve()};
 try {
    check(!$('#panel-audiocpp').children.length&&!m.sources,'工坊和音乐源延迟加载');
    click('.ws-group[data-group="audio"]');
    check($('#panel-sep').offsetWidth && !$('#panel-audiocpp').offsetWidth,'默认两轨');
    for (const width of [300,320,400,560,820]) {
      stage.width=width;
      for (const btn of all('[data-studio]')) {
        btn.click();
        const title=btn.dataset.studio;
        check(all(active).length===1 && $(active).dataset.mode===title && $(active).offsetWidth, '单项工坊 '+title);
        check(doc.documentElement.scrollWidth<=win.innerWidth, width+' '+title+' 不横溢');
        check(btn.parentNode.dataset.tools===$('#soundTasks [aria-pressed=true]').dataset.sound,'任务同步');
      }
    }
    check(win.localStorage.getItem('vh_ac_pkg_v1')==='D:/original','启动工坊不覆盖自定义引擎路径');
    check($(active).textContent.includes('声场已载入'),'声场直接载入');
    go('ac-music'); $(active+' textarea').value='轻快木吉他';
    click('[data-sound="fx"]');go('progress');go('music');
    check($('[data-sound="score"]').getAttribute('aria-pressed')==='true' && $('[data-tab=music]').offsetWidth,'识曲跨页导航同步');
    go('ac-music');click('[data-sound=fx]');click('[data-sound=score]');
    check($(active+' textarea').value==='轻快木吉他','保留每类上次任务和草稿');
    click('#atFindBtn');$('#atQuery').value='音频工坊';$('#atQuery').dispatchEvent(new win.Event('input'));
    check(all('#atResults [role=option]').length===5,'旧名称可搜到全部工坊任务');
    click('#atResult-ac-sfx');
    check($(active).dataset.mode==='sfx','搜索直达工坊子任务');
    push('插入'); check(m.position&&!m.inserts.length,'等待读取播放头');
    m.position('{"error":"没有激活的序列"}');
    check(!m.inserts.length&&$(active).textContent.includes('没有激活的序列'),'播放头读取失败不误插');
    push('插入');m.position('{"positionSec":4.5}');
    check(m.inserts.pop().positionSec===4.5,'收到播放头后插入');m.pending.shift()('{"ok":true}');
    go('audiocpp');push('读取时间轴选中');m.jobs.shift().cb(null);
    check($(active).textContent.includes('12.75'),'使用宿主返回的 seqStart');
    push('开始分离');m.jobs.shift().cb(null,'','');
    const grips=all(active+' [data-stem]');
    check(grips.length===3,'每一轨均有独立拖放手柄');
    grips.forEach(g=>{
        const data=new win.DataTransfer();
        g.dispatchEvent(new win.DragEvent('dragstart',{bubbles:true,dataTransfer:data}));
        check(data.getData('com.adobe.cep.dnd.file.0').endsWith('/'+g.dataset.stem+'.wav'),'拖放单轨 '+g.dataset.stem);
    });
    m.count=2;push('三轨铺回');
    check(!m.inserts.length && $(active).textContent.includes('添加目标音轨'),'缺轨不写');
    m.count=3;push('三轨铺回');push('三轨铺回');
    check(m.inserts.length===1 && m.inserts[0].positionSec===12.75,'防重复并对齐片段');
    m.pending.shift()('{"ok":true}');m.pending.shift()('{"error":"轨道锁定"}');
    check(m.inserts.length===2 && !m.pending.length&&$(active).textContent.includes('已插入 1 轨'),'失败立即停止，报告实际数量');
    m.inserts.length=0;push('三轨铺回');
    for(let i=0;i<3;i++){
      check(m.inserts.length===i+1 && m.inserts[i].trackIndex===i && m.inserts[i].positionSec===12.75,'按确认插入 A'+(i+1));
      m.pending.shift()('{"ok":true}');
    }
    check($(active).textContent.includes('A1 至 A3'),'三轨均成功才报告成功');
    go('soundtrack');await settle();
    check(m.sources===1&&$('#panel-soundtrack #searchBtn').textContent==='重试','音乐源失败可重试');
    click('#panel-soundtrack #searchBtn');await settle();
    check(m.sources===2&&$('#panel-soundtrack .chip.on'),'重连后有选中的音乐源');
    go('sfx');go('soundtrack');await settle();check(m.sources===2,'切页复用音乐源');
    check(win.localStorage.getItem('sfxDir')==='D:/音效'&&win.localStorage.getItem('vh_media_roots')==='["D:/素材"]'&&
      win.localStorage.getItem('vh_script_recent')==='[{"name":"示例剧本"}]','保留原有目录和阅读记录');
 } catch(e) { result.fails.push(e.stack); }
 result.fails.push(...m.errors);
 document.querySelector('#report').textContent=JSON.stringify(result);
};
</script>'''

if __name__ == '__main__':
    run_panel = runpy.run_path(str(Path(__file__).with_name('test-workbench.py')))['run_panel']
    sys.exit(run_panel(MOCK, PROBE, ('main', 'workbench', 'audio-out', 'audiocpp', 'soundtrack'), '声音任务'))
