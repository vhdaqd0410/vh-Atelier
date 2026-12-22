// 使用隔离视频对象和临时音频测试，禁止接触真实工程、素材和曲库。
const assert=require('assert'),fs=require('fs'),path=require('path'),vm=require('vm'),cp=require('child_process');
const read=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');
const wait=n=>new Promise(r=>setTimeout(r,n));
function episodeIds(){
    const code=read('bgm/server.js');
    const parse=vm.runInNewContext('('+code.slice(code.indexOf('function seriesIndex('),code.indexOf('async function getSeries('))+')');
    const info=parse('{"episode_cnt":88,"vid_list":["10000000000000000123","v1_xY-Z_02","v1_03"]}');
    assert.strictEqual(info.total,88);
    assert.strictEqual(info.vids.join(','),'10000000000000000123,v1_xY-Z_02,v1_03');
    assert.strictEqual(parse('{"episode_cnt":100,"vid_list":[]}').vids.length,0);
    assert.strictEqual(parse('{"vid_list":["v1_a","","v1_c"]}').vids.length,1);
    console.log('[OK] 数字与字母剧集编号，官网列表与总集数分开，缺集不串位');
}
episodeIds();
async function streaming(){
    const sessions=[],urls=[],listeners={};
    const video={dataset:{},videoWidth:640,paused:false,readyState:3,currentTime:0,
        play(){return Promise.resolve();},pause(){},load(){},removeAttribute(){},
        addEventListener(k,f){listeners[k]=f;},removeEventListener(k,f){if(listeners[k]===f)delete listeners[k];}};
    class Hls{
        constructor(o){sessions.push(this);this.cb={};this.config=o;}
        static isSupported(){return true;}
        on(k,f){this.cb[k]=f;}
        loadSource(){this.cb.manifest();}
        attachMedia(){}
        destroy(){this.destroyed=true;}
        fail(){this.cb.error(null,{fatal:true,type:'network'});}
    }
    Hls.Events={ERROR:'error',MANIFEST_PARSED:'manifest'};Hls.ErrorTypes={MEDIA_ERROR:'media'};
    class Xhr{
        open(_,url){urls.push(url);this.id=urls.length;}
        abort(){this.onabort();}
        send(){this.status=200;this.responseText=JSON.stringify({code:0,data:{url:'/test'+this.id,sourceId:'s'+this.id}});this.onload();}
    }
    const ctx={window:{Hls},document:{getElementById:()=>video},XMLHttpRequest:Xhr,setTimeout,clearTimeout};
    vm.runInNewContext(read('js/bgm-online.js'),ctx);
    const api=ctx.window.vhBgmOnline;
    let starts=0,err;
    const opts={seriesName:'test',ep:1,onReady:()=>starts++,onError:e=>err=e};
    const r=api.play(opts);
    assert.strictEqual(api.play(opts),r);
    await wait(5);assert.strictEqual(starts,0);
    sessions[0].fail();await wait(5);
    assert(urls[1].includes('exclude=s1'));assert(sessions[0].destroyed);
    listeners.playing();await r;assert.strictEqual(starts,1);
    video.currentTime=7.5;sessions[1].fail();await wait(5);
    assert.strictEqual(sessions[2].config.startPosition,7.5);listeners.playing();await wait(5);
    assert.strictEqual(starts,2);sessions[2].fail();await wait(5);
    assert(err&&urls.length===3);assert(!Object.keys(listeners).length);
    let unlock;
    const old=api.play({...opts,ep:2,ensure:()=>new Promise(r=>unlock=r)}).catch(e=>e);
    const latest=api.play({...opts,ep:3});
    unlock();await wait(5);assert((await old).cancelled);assert.strictEqual(video.dataset.ep,'3');
    listeners.playing();await latest;api.stop();assert(!Object.keys(listeners).length);
    console.log('[OK] 等待画面，启动和中途换源，重试上限，快速切集与清理');
}
async function drag(){
    const root=fs.mkdtempSync(path.join(require('os').tmpdir(),'vh-clip-'));
    try{
        const ff=process.env.VH_TEST_FFMPEG;
        const src=path.join(root,'片段 测试.wav');
        const ctx={require:n=>n==='child_process'?{
            execFile:(exe,args,opts,cb)=>{
                assert(args.includes(src));
                if(ff)return cp.execFile(ff,args,opts,cb);
                assert.strictEqual(args[args.indexOf('-ss')+1],'1.25');
                assert.strictEqual(args[args.indexOf('-t')+1],'0.75');
                fs.writeFileSync(args[args.length-1],Buffer.alloc(64));
                setImmediate(()=>cb(null));return {kill(){}};
            }}:require(n),
            localStorage:{getItem:()=>root},CSInterface:function(){this.getSystemPath=()=>root;},
            SystemPath:{},setTimeout,clearTimeout};
        if(ff)cp.execFileSync(ff,['-v','error','-f','lavfi','-i','sine=frequency=630:duration=4',src]);
        else fs.writeFileSync(src,'do not change');
        const original=fs.readFileSync(src);
        const code=read('js/clip-select.js');
        const make=vm.runInNewContext('('+code.slice(code.indexOf('function dragClip('),code.indexOf('    var editor;'))+')',ctx);
        const grip={classList:{toggle(){}}},h=make({source:src},grip);
        const send=()=>{let data={};h.drag({stopPropagation(){},preventDefault(){data.blocked=true;},dataTransfer:{setData:(k,x)=>data[k]=x}});return data;};
        h.prepare(.2,.7);h.prepare(1.25,2);
        assert(send().blocked);
        for(let i=0;i<100&&!grip.draggable;i++)await wait(50);
        let data=send(),file=data['com.adobe.cep.dnd.file.0'];
        assert(file&&file!==src&&file===data['text/plain']&&fs.existsSync(file));
        if(ff){
            const samples=cp.execFileSync(ff,['-v','error','-i',file,'-f','s16le','-ac','1','-ar','48000','pipe:1']);
            assert(Math.abs(samples.length/96000-.75)<.001);
            assert(samples.some(n=>n>0));
        }
        h.prepare(null,null);assert(send().blocked);
        h.cancel();assert(fs.existsSync(file)&&original.equals(fs.readFileSync(src)));
        for(const lib of ['sfx','musiclib']){
            const source=read('js/'+lib+'.js');
            assert(source.indexOf('item.__selection.drag(ev)')>0&&source.indexOf('item.__selection.drag(ev)')<source.indexOf("setData('com.adobe.cep.dnd.file.0'"));
        }
        console.log('[OK] 两个库优先选段、生成中禁止拖原件、起止点、撤选保留项目媒体',ff?'实际音频 0.75 秒':'模拟解码');
    }finally{fs.rmSync(root,{recursive:true,force:true});}
}
function generationTasks(){
    const code=read('js/audiocpp.js'), calls=[], status=[], state={};
    const context={state,path,process:{platform:'win32',env:{}},setTimeout,clearTimeout,clearInterval,
        cp:{execFile(exe,args,opt,cb){calls.push({exe,args,cb});return {pid:100+calls.length};}}};
    vm.runInNewContext(code.slice(code.indexOf('var generationJobs'),code.indexOf('function runSfx')),context);
    for(const k of ['music','sfx']){
        state[k+'Stop']={};state[k+'Btn']={};state[k+'Running']=true;
        context.generateAudio(k,'cli',[],2000,null,t=>status.push(t),()=>status.push('success'));
    }
    context.stopGeneration('music');context.stopGeneration('music');
    assert.equal(calls.length,3);
    assert(calls[2].exe.endsWith('taskkill.exe')&&calls[2].args.join(' ')==='/PID 101 /T /F');
    calls[0].cb(null);
    assert(!state.musicRunning&&state.musicStop.disabled&&state.sfxRunning&&!state.sfxStop.disabled);
    assert(!status.includes('success'));
    calls[1].cb(null);
    assert(!state.sfxRunning&&status.includes('success'));
    console.log('[OK] 两个生成任务独立停止、重复点击及取消后晚到的成功回调');
}
generationTasks();
streaming().then(drag).catch(e=>{console.error(e);process.exitCode=1;});
