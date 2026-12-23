// 使用隔离视频对象和临时音频测试，禁止接触真实工程、素材和曲库。
const assert=require('assert'),fs=require('fs'),path=require('path'),vm=require('vm'),cp=require('child_process');
const read=n=>fs.readFileSync(path.join(__dirname,'..',n),'utf8');
const wait=n=>new Promise(r=>setTimeout(r,n));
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
        const make=vm.runInNewContext('('+code.slice(code.indexOf('function dragClip('),code.indexOf('    function sourceRange('))+')',ctx);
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
        for(const lib of ['musiclib']){
            const source=read('js/'+lib+'.js');
            assert(source.indexOf('item.__selection.drag(ev)')>0&&source.indexOf('item.__selection.drag(ev)')<source.indexOf("setData('com.adobe.cep.dnd.file.0'"));
        }
        const sfx=read('js/sfx.js');
        assert(!sfx.includes('item.__selection.drag(ev)'));
        assert(sfx.includes('nm.draggable = true')&&sfx.includes('sourceRange: true'));
        assert(code.includes('if(opts.sourceRange)editor.dragger=sourceRange(opts,node)'));
        const route=code.slice(code.indexOf('function sourceRange('),code.indexOf('    var editor;'));
        assert(!/execFile|ffmpeg|dnd.file|\.wav/.test(route)&&route.includes('opts.onSend'));
        console.log('[OK] 音效库使用源区间，音乐库保持 WAV 拖放，撤选保留项目媒体',ff?'实际音频 0.75 秒':'模拟解码');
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
drag().catch(e=>{console.error(e);process.exitCode=1;});
