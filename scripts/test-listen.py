"""隔离浏览器测试，只用模拟输出和匹配，不读取真实设备或用户设置。"""
from pathlib import Path
import runpy
import sys
base=Path(__file__).resolve().parent
mock=runpy.run_path(str(base/'test-sound-settings.py'))['MOCK'].split('<script src="audio-actions')[0]+r'''
<script>
const original=window.require;
window.calls=[];window.killed=0;window.added=[];
window.__vhLocalSvc={findNode:()=>'/node'};
window.__ncmEnsure=async()=>({});
window.__listenUrl=async(id)=>({url:'https://mock/'+id});
window.__musiclibAddFiles=f=>added.push(...f);
window.cep={fs:{showOpenDialog(){return {err:0,data:[]}}}};
window.localStorage.vh_identify_history=JSON.stringify([{id:100,name:'早春',artist:'示例歌手'}]);
window.localStorage['vh.desktopDrama.music.v1']=JSON.stringify([{title:'旧剧',songs:[{id:12,name:'弦乐',artist:'合奏',count:1}]}]);
window.files['/music']=true;
window.require=n=>({
 fs:original('fs'),path:{...original('path'),basename:s=>s.split('/').pop()},
 os:{homedir:()=>'/home'},buffer:{Buffer:{from:s=>s,concat:a=>a.join('')}},
 url:{pathToFileURL:s=>({href:'file://'+s})},
 '/unit/js/listen-file.js':{save:async(url,song,dir,cb)=>{cb('50%');let file=dir+'/'+song.name+'.mp3';files[file]=true;return file}},
 child_process:{spawn(exe,args){
    const p={args,on(k,f){this[k]=f},kill(){killed++},stdout:{setEncoding(){},on(k,f){this[k]=f}},
    stdin:{on(){},end(b){p.bytes=b}},
    send(o){p.stdout.data((exe==='/node'?'VH_LISTEN ':'')+JSON.stringify(o)+'\n')}};
    if(args.includes('--devices'))Promise.resolve().then(()=>{p.send({event:'devices',items:['扬声器','耳机'],default:'扬声器'});p.close(0)});
    else calls.push(p);
    return p;
 }}
})[n];
window.capture=()=>{
 const p=calls.at(-1);
 p.send({event:'start',rate:48000,channels:2});
 p.send({event:'audio',level:0.34,time:6,pcm:'fake'});
 p.send({event:'end'});p.close(0);
};
window.match=()=>{const p=calls.at(-1);p.send({songs:[{id:'17',name:'雨后的街角',artist:'示例乐队',count:2}]});p.close(0)};
window.HTMLMediaElement.prototype.play=async function(){window.previewed=this.src};
window.HTMLMediaElement.prototype.load=function(){};
</script>
<script src="main.js"></script><script src="workbench.js"></script><script src="listen.js"></script>'''
probe=r'''<!doctype html><meta charset="utf-8"><pre id="report"></pre><iframe id="stage" width="300" height="790" src="panel.html"></iframe>
<script>
const stage=document.getElementById('stage');
stage.onload=async()=>{
 const w=stage.contentWindow,d=w.document,$=s=>d.querySelector(s),r={passed:0,fails:[]};
 const check=(v,s)=>v?r.passed++:r.fails.push(s);
 async function tick(){for(let i=0;i<16;i++)await Promise.resolve()}
 async function click(s){$(s).click();await tick()}
 try{
 w.__atSwitchTab('bgm');await tick();
 check(!w.calls.length&&$('#lsDevice').length===3,'进页仅读取设备');
 check($('#lsCount').textContent==='2','读取两种历史');
 check($('#listen').scrollWidth<=$('#listen').clientWidth,'窄栏');
 $('#lsDevice').value='耳机';$('#lsDevice').onchange();
 await click('#lsStart');check(w.calls[0].args.at(-1)==='耳机','可选系统输出');
 w.capture();await tick();check(w.calls.at(-1).bytes==='fake','采集数据送入内存');
 w.match();await tick();
 check($('#lsCount').textContent==='3'&&$('#lsStart').textContent.includes('开始识别'),'单次命中');
 await click('#lsStart');w.capture();await tick();w.match();await tick();
 check($('#lsCount').textContent==='3'&&$('.ls-count').textContent.includes('4'),'同歌合并');
 await click('.ls-controls button');check(w.previewed==='https://mock/17','在线试听');
 await click('.ls-download');check(w.added[0].path==='/music/雨后的街角.mp3','下载入库');
 const t=new w.DataTransfer();$('.ls-controls [draggable]').ondragstart({dataTransfer:t});
 check(t.getData('com.adobe.cep.dnd.file.0')===w.added[0].path,'CEP 拖入完整文件');
 await click('#lsSaved');check($('#lsCount').textContent==='1','按下载筛选');
 await click('#lsDir');check(!w.localStorage['vh.listen.dir'],'取消目录不改设置');
 await click('#lsLoop');await click('#lsStart');await click('#lsStart');
 check(w.killed===1&&$('#lsPlayer').hidden,'关闭试听和停止采集');
 w.capture();await tick();check(w.calls.length===5,'停止后忽略迟到采集');
 await click('#lsStart');w.capture();await tick();w.__atSwitchTab('media');
 check(w.killed===2,'离开页面中止匹配');
 w.match();await tick();check($('.ls-count').textContent.includes('4'),'忽略停止后到达的命中');
 w.__atSwitchTab('bgm');await click('#lsStart');w.capture();await tick();w.match();await tick();
 check($('#listen').dataset.busy==='true','连续模式命中后不退出');
 await click('#lsStart');
 check(w.localStorage.vh_script_recent==='keep'&&w.localStorage.mllibDir==='/music','配置不变');
 }catch(e){r.fails.push(e.stack)}
 r.fails.push(...w.errors);
 document.getElementById('report').textContent=JSON.stringify(r);
};
</script>'''
if __name__=='__main__':
    runner=runpy.run_path(str(base/'test-workbench.py'))['run_panel']
    sys.exit(runner(mock,probe,('main','workbench','listen'),'听歌识曲'))
