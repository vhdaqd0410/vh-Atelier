"""在隔离的临时浏览器里验证快捷键、原配置与选段。"""
from pathlib import Path
import sys
import runpy

MOCK = r'''
<script>
window.errors=[];window.addEventListener('error',e=>errors.push(e.message));
window.files={}; window.events={}; window.sent=[];
window.SystemPath={EXTENSION:'extension'};
window.CSEvent=function(t){this.type=t};
window.CSInterface=function(){
 this.getSystemPath=()=>'/unit';
 this.getExtensionID=()=>'com.vh.atelier.panel';
 this.registerKeyEventsInterest=()=>{};
 this.addEventListener=(key,f)=>events[key]=f;
 this.dispatchEvent=ev=>sent.push(ev.type);
};
window.CSInterface.prototype.evalScript=(s,cb)=>{window.command=s;if(cb)cb('ERR:mock')};
window.__vhAudioOut={getCustom:()=>'/old'};
window.require=name=>({
 fs:{existsSync:k=>!!files[k]||k==='/new',statSync:()=>({isDirectory:()=>true}),
     mkdirSync(){},writeFileSync:(k,v)=>files[k]=v,readFileSync:k=>files[k],
     renameSync:(k,n)=>{files[n]=files[k];delete files[k]}},
 path:{join:(...s)=>s.join('/'),dirname:()=>'/unit',isAbsolute:s=>s.startsWith('/')}
})[name];
localStorage.sfxDir='/sound'; localStorage.mllibDir='/music';
localStorage.vh_media_roots='["/first"]';localStorage.vh_script_recent='keep';
</script>
<script src="audio-actions.js"></script><script src="main.js"></script><script src="workbench.js"></script>
<script src="timeline-bar.js"></script><script src="preferences.js"></script><script src="clip-select.js"></script>'''

PROBE = r'''
<!doctype html><meta charset="utf-8"><pre id="report"></pre><iframe id="stage" height="650" width="320" src="panel.html"></iframe>
<script>
const stage=document.querySelector('#stage');
stage.onload=()=>{
 const w=stage.contentWindow,d=w.document,$=s=>d.querySelector(s),click=s=>$(s).click();
 const r={passed:0,fails:[]},check=(ok,s)=>ok?r.passed++:r.fails.push(s);
 const key=(el,code)=>el.dispatchEvent(new w.KeyboardEvent('keydown',{ctrlKey:true,key:code,code,bubbles:true}));
 try{
   for(const id of ['soundModels','atModels']){
     click('#'+id);
     check(!$('#vhSettings').hidden&&!$('.pref-page[data-id="models"]').hidden,id+' 可直达模型管理');
     click('#vhSettings [data-exit]');
   }
   check(w.__vhFinder.items().some(t=>t.name==='modelManager'),'找功能含模型管理中心');
   click('#atPrefs');check(!$('#vhSettings').hidden&&$('#pref-sfxDir').value==='/sound','读取已有路径');
   check(!Object.keys(w.files).length,'打开不落盘');
   for(const width of [300,360,520]){
     stage.width=width;
     for(const id of ['keys','paths','models','tracks']){
       click('#vhSettings nav [data-id="'+id+'"]');
       const p=$('.pref-pages');
       check(p.scrollWidth<=p.clientWidth+1,width+' '+id+' 不溢出');
     }
   }
   click('#vhSettings nav [data-id="keys"]');
   let b=$('[data-key="musiclib"]');b.focus();key(b,'F2');
   check($('.pref-msg').textContent.includes('已用于'),'拒绝重复组合');
   key(b,'F7');check(b.textContent==='Ctrl+F7','接受组合键');
   click('#vhSettings [data-exit]');check(!Object.keys(w.files).length,'取消不写入');
   click('#atPrefs');b=$('[data-key="musiclib"]');b.focus();key(b,'F8');
   $('#pref-sfx').value='2';$('#pref-mediaRoot').value='/new';$('#pref-subtitleModel').value='fw-small';
   click('#vhPrefsSave');const c=w.VHKeys.load();
   check(c.keys.musiclib==='Ctrl+F8'&&c.sfx===2&&c.musiclib===-1,'保存与重读目标轨道和快捷键');
   check($('#selModel').value==='fw-small','应用字幕模型');
   check(w.localStorage.vh_media_roots==='["/first","/new"]'&&w.localStorage.sfxDir==='/sound'&&
     w.localStorage.mllibDir==='/music'&&w.localStorage.vh_script_recent==='keep','保留目录及历史');
   const wave=d.createElement('div');d.body.appendChild(wave);wave.getBoundingClientRect=()=>({left:0,width:200});
   let sent,preview;
   w.__vhClipSel.attach({waveEl:wave,title:'<片名>',getDuration:()=>10,onPreview:(...x)=>preview=x,onSend:(...x)=>sent=x});
   for(const [target,ev,x] of [[wave,'mousedown',160],[d,'mousemove',20],[d,'mouseup',20]])
     target.dispatchEvent(new w.MouseEvent(ev,{clientX:x,bubbles:true}));
   check($('.vh-cut b').textContent==='<片名>','显示片名');
   click('.vh-cut button');check(String(preview)==='1,8','反向拖选后试听');
   let input=$('.vh-cut input');input.value='9';input.dispatchEvent(new w.Event('input'));
   check($('.vh-cut button').disabled,'出点保护');input.value='2.35';input.dispatchEvent(new w.Event('input'));
   click('.vh-cut button+button');check(String(sent)==='2.35,8','使用微调后的范围');
   d.dispatchEvent(new w.Event('vh:panelchange'));check(!$('.vh-cut'),'切页清理');
   check(w.sent.includes('com.vh.atelier.keysSaved'),'通知后台');
   $('#tlSaveEp').dispatchEvent(new w.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
   check(d.activeElement===$('#pref-episodes'),'右键分集按钮编辑默认值');
   $('#pref-episodes').value='2-4,9';$('#pref-autoOpen').value='no';
   $('#pref-width').value='1921';click('#vhPrefsSave');
   check(!$('#vhSettings').hidden&&w.__vhTimelineBar.defaults().width===1080,'非法尺寸不写入');
   $('#pref-width').value='1920';$('#pref-height').value='1080';$('#pref-fps').value='29.97';
   click('#vhPrefsSave');
   check($('#tlSeqFmt').textContent==='1920×1080·29.97'&&!w.__vhTimelineBar.defaults().autoOpen,'工具栏保存并刷新');
   w.prompt=(s,v)=>v;click('#tlSaveEp');
   check(w.command.includes('[2,3,4,9]'),'默认集数用于创建副本');
   click('#tlSeqFmt');check(!w.command.includes('tlSetSeqFormatStr'),'首次点击只确认');
   click('#tlSeqFmt');check(w.command.includes('29.97')&&w.command.includes('tlSetSeqFormatStr'),'目标帧率传给宿主');
   $('#tlSeqFmt').dispatchEvent(new w.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
   check(d.activeElement===$('#pref-width'),'右键修改序列');
   click('#vhSettings [data-exit]');
   click('#atPrefs');
   function taps(id,n){
     let m=$('[data-taps="'+id+'"]');m.value=n;m.dispatchEvent(new w.Event('change'));
     let b=$('[data-key="'+id+'"]');b.focus();
     for(const type of ['keydown','keyup'])b.dispatchEvent(new w.KeyboardEvent(type,{code:'ControlLeft',key:'Control',ctrlKey:type==='keydown',bubbles:true}));
   }
   taps('quick',2);taps('finder',3);
   taps('script',2);
   check($('.pref-msg').textContent.includes('已用于'),'相同连按冲突');
   $('#pref-tapGap').value='450';$('#pref-tapGap').dispatchEvent(new w.Event('change'));
   click('#vhPrefsSave');
   const saved=w.VHKeys.load();
   check(saved.keys.quick==='Ctrl'&&saved.keys.finder==='Ctrl'&&saved.taps.quick===2&&saved.taps.finder===3,'同键双击三击');
   check(saved.tapGap===450&&saved.keys.musiclib==='Ctrl+F8'&&saved.sfx===2,'间隔与原配置共存');
   click('#atPrefs');
   check($('[data-taps="quick"]').value==='2'&&$('[data-taps="finder"]').value==='3','连按重开可见');
   click('#vhSettings [data-exit]');
 }catch(e){r.fails.push(e.stack)}
 r.fails.push(...w.errors);
 document.querySelector('#report').textContent=JSON.stringify(r);
};
</script>'''

if __name__ == '__main__':
    runner = runpy.run_path(str(Path(__file__).with_name('test-workbench.py')))['run_panel']
    sys.exit(runner(MOCK, PROBE, ('audio-actions','main','workbench','timeline-bar','preferences','clip-select'), '设置与选段'))
