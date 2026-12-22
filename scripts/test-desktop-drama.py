"""桌面追剧在独立的浏览器内验证，不连接真实播放器、不采集声音。"""
from pathlib import Path
import runpy
import sys

base = Path(__file__).resolve().parent
mock = runpy.run_path(str(base/'test-sound-settings.py'))['MOCK'].split('<script src="audio-actions')[0]
mock += r'''
<script>
window.CSInterface.prototype.evalScript=function(s,cb){if(cb)cb('{}')};
const original=window.require, fs=original('fs'), path=original('path');
Object.assign(fs,{mkdtempSync:()=>'/fake',existsSync:()=>true,unlinkSync(){},rmdirSync(){}});
window.process={env:{SystemRoot:'/windows'}};
window.jobs=[];window.commands=[];window.added=[];localStorage.mllibDir='/music';
window.__musiclibAddFiles=f=>added.push(...f);
window.__ncmEnsure=async()=>({logged:true});
window.__vhLocalSvc={create:()=>({ensureServer:async()=>({logged:true}),api:async(u,o)=>{
    if(u==='/song/download'){window.savedRequest=o.body;return {code:0,data:{jobId:'song'}}}
    if(u.startsWith('/status'))return {code:0,data:{state:'done',kind:'songdl',result:{file:'/music/test.mp3'}}};
    return {code:0,data:[]};
}})};
window.require=n=>({
 fs,path,os:{tmpdir:()=>'/demo',homedir:()=>'/demo'},
 child_process:{execFile(file,args,opt,cb){
    if(file.endsWith('csc.exe')){cb(null,'');return}
    if(file.endsWith('MyHongguoBridge.exe')){
        commands.push(args);
        cb(null,JSON.stringify({ok:true,names:['测试剧','第二部'],title:'测试剧',count:100,episode:0,confirmed:true}));
        return;
    }
    if(!String(args[0]).endsWith('identify_record.py'))throw Error('意外启动');
    jobs.push(cb);return {kill(){window.stopped=true}};
 }}
})[n];
window.XMLHttpRequest=class {
    open(m,u){if(!u.endsWith('/identify'))throw Error('未知服务')}
    setRequestHeader(){}
    send(){this.readyState=4;this.status=200;const song={id:17,name:'配乐一',artists:[{name:'测试'}]};
      this.responseText=JSON.stringify({data:{result:[{song},{song}]}});this.onreadystatechange()}
};
</script>
<script src="main.js"></script><script src="workbench.js"></script>
<script src="bgm.js"></script><script src="drama-player.js"></script><script src="myhongguo.js"></script>'''

probe = r'''<!doctype html><meta charset="utf-8"><pre id="report"></pre>
<iframe id="stage" width="320" height="800" src="panel.html"></iframe>
<script>
const stage=document.getElementById('stage');
stage.onload=async()=>{
    const w=stage.contentWindow,d=w.document,$=s=>d.querySelector(s);
    const r={passed:0,fails:[]};
    function check(v,msg){if(v)r.passed++;else r.fails.push(msg)}
    async function click(s){$(s).click();for(let i=0;i<18;i++)await Promise.resolve();}
    function hit(){w.jobs.shift()(null,'{"ok":true}')}
    try{
        w.localStorage.vh_bgm_uistate='{"view":"home","at":123}';
        w.__atSwitchTab('bgm');
        check($('#hgDesk').offsetHeight>0&&!w.commands.length&&!w.jobs.length,'默认桌面模式不自动启动或录音');
        $('#hgSearch').value='测试剧';await click('#hgGo');
        check(w.commands[0][0]==='search' && $('#hgMatches').children.length===2,'客户端搜索结果');
        await click('#hgMatches button');
        check($('#hgCount').textContent.includes('100') && $('#hgPrev').disabled,'集数来自客户端');
        $('#hgEpisode').value='100';$('#hgEpisode').dispatchEvent(new w.Event('input'));await click('#hgPlay');
        check(w.commands.at(-1).join('|')==='play|测试剧|测试剧|100' && $('#hgNext').disabled,'播放末集和边界保护');
        await click('#hgPin');check(w.commands.at(-1)[0]==='pin','置顶');
        await click('#hgOnce');hit();await click('#hgPrev');await click('#hgOnce');hit();
        let group=JSON.parse(w.localStorage['vh.desktopDrama.music.v1'])[0];
        check(group.songs.length===1&&group.songs[0].episodes.join(',')==='100,99'&&group.songs[0].count===2,'同剧去重和集数');
        await click('#hgLoop');await click('#hgStop');check(w.stopped,'停止终止采集');
        hit();check(JSON.parse(w.localStorage['vh.desktopDrama.music.v1'])[0].songs[0].count===2,'停止后不接收旧结果');
        $('#hgSaveAs').value='第二部';await click('#hgLoop');hit();
        check($('#hgArchive').children.length===2,'同一配乐分剧存档');
        check($('#dramaCount').textContent==='1'&&!$('#hgStop').hidden&&$('#hgDesk').offsetHeight>0,'命中更新歌曲页并继续识别');
        check(JSON.parse(w.localStorage.vh_bgm_uistate).at===123,'桌面追剧保留网页进度');
        await click('#hgSongs');check($('#hgStop').hidden&&$('#bgmResultTitle').textContent.includes('第二部'),'切页停录并进入歌曲页');
        await click('#bgmResultList .bgm-m-dl');
        check(w.added[0]?.path==='/music/test.mp3'&&JSON.stringify(w.savedRequest).includes('/music'),'音乐库目录与增量入库');
        check(w.localStorage.vh_script_recent==='keep','不动剧本历史');
        await click('#btnBgmOpenApp');
        check(w.commands.at(-1)[0]==='launch'&&$('#hgDesk').offsetHeight>0,'网页入口也只打开 MyHongguo');
        await click('#hgLoop');w.stopped=false;w.__atSwitchTab('media');
        check(w.stopped&&$('#hgStop').hidden,'离开面板停止录音');hit();
    }catch(e){r.fails.push(e.stack)}
    r.fails.push(...w.errors);
    document.getElementById('report').textContent=JSON.stringify(r);
};
</script>'''

if __name__ == '__main__':
    runner=runpy.run_path(str(base/'test-workbench.py'))['run_panel']
    sys.exit(runner(mock,probe,('main','workbench','bgm','drama-player','myhongguo'),'桌面追剧'))
