// 由用户主动运行。检查安装包自带组件，报告只按白名单重建，不读取工程、账户、日志或凭据。
(function () {
    'use strict';
    const personal=!!document.getElementById?.('atHealth');
    const product=personal?'vh-Atelier':'Atelier Pro';
    const labels={PR01:'Premiere 连接',PY01:'字幕运行环境',FF01:'音视频处理',ND01:'后台运行环境',
        AC01:'声音引擎与三轨',FS01:'模型产物目录',UP01:'上次更新'};
    const models={fwsmall:'Whisper small',fwmedium:'Whisper medium','fwlarge-v3':'Whisper large-v3',funasr:'FunASR',cosy:'CosyVoice3',
        dbs:'DBS 三轨',hubert:'HuBERT',seed:'Seed-VC V2',music:'ACE-Step',sfx:'Stable Audio',breeze:'Breeze'};
    if(personal){
        labels.ND01='面板运行环境';labels.UP01='本机版本';
        delete models.seed;models.m5='M5';
    }
    const states={pass:'正常',attention:'待核对',issue:'异常',waiting:'待安装',unknown:'未确认'};
    const safeVersion=input=>/^\d{1,4}(?:\.\d{1,6}){1,3}$/.test(String(input||''))?String(input):'未知';
    function environment(cs) {
        return new Promise(resolve=>{
            const timer=setTimeout(()=>resolve('未知'),3500);
            try{cs.evalScript('String(app.version)',v=>{clearTimeout(timer);resolve(safeVersion(v));});}
            catch(ignore){clearTimeout(timer);resolve('未知');}
        });
    }
    function execute(fs,exe,args,valid,signal) {
        return new Promise(resolve=>{
            try {
                if (signal?.aborted||!exe||!fs.statSync(exe).isFile())return resolve(false);
                const proc=require('child_process').execFile(exe,args,
                    {timeout:15000,windowsHide:true,encoding:'utf8',maxBuffer:131072},
                    (err,raw)=>resolve(!err&&valid.test(String(raw||''))));
                if (!proc) resolve(false);
                else if(signal){
                    const cancel=()=>{try{proc.kill();}catch(ignore){}resolve(false);};
                    signal.addEventListener('abort',cancel,{once:true});
                    proc.once?.('close',()=>signal.removeEventListener('abort',cancel));
                }
            } catch(ignore){resolve(false);}
        });
    }
    function directory(fs,path){
        const output=window.__vhAudioOut;
        try {
            let folder=personal?output.outputRoot():output.root();
            if(!folder||!path.isAbsolute(folder))return 'issue';
            const selected=personal?output.getRootChoice():output.getCustom();
            if(selected&&path.resolve(selected)!==path.resolve(folder))return 'attention';
            // 尚未生成文件时检查最近的现有父目录，不创建空项目文件夹。
            let fresh=false;
            while(!fs.existsSync(folder)){
                const parent=path.dirname(folder);
                if(!parent||parent===folder)return 'issue';
                fresh=true;folder=parent;
            }
            if(!fs.statSync(folder).isDirectory())return 'issue';
            fs.accessSync(folder,fs.constants.W_OK);
            return fresh?'unknown':'pass';
        } catch(ignore){return 'issue';}
    }
    function inventory() {
        const result={};
        for(const key of Object.keys(models)){
            try {
                const source=window.VHModelCatalog[key];
                const amount=source.files.reduce((v,f)=>v+f.size,0);
                result[key]={ready:!!VHModels.ready(key),integrity:VHModels.integrity(key),
                    running:VHModels.status(key).running,size:VHModels.formatSize(amount)};
            } catch(ignore){result[key]={ready:false,integrity:'unknown',unavailable:true};}
        }
        return result;
    }
    async function inspect(notify,signal){
        const completed=new Set();
        function checked(code,value) {
            completed.add(code);
            if(notify&&!signal?.aborted)notify([...completed]);
            return value;
        }
        function track(code,promise){return promise.then(value=>checked(code,value));}
        const fs=require('fs'),path=require('path'),cs=new CSInterface(),root=cs.getSystemPath(SystemPath.EXTENSION);
        let app='未知',updateStatus='',engine=false;
        try{app=safeVersion(JSON.parse(fs.readFileSync(path.join(root,'version.json'),'utf8')).version);}catch(ignore){}
        try{updateStatus=window.ProClient?.updateStatus?.()?.state||'';}catch(ignore){updateStatus='error';}
        const python="import sys,importlib.util;sys.stdout.reconfigure(encoding='utf-8');import ctranslate2,av;print('OK' if all(importlib.util.find_spec(x) for x in ('faster_whisper','funasr','torch','onnxruntime','numpy','docx')) else 'MISSING')";
        let exePy=path.join(root,'runtime','python','python.exe'),installed=true;
        if(personal){
            try{exePy=window.__vhUtils.detectPython(root);}catch(ignore){exePy='';}
            try{const manifest=fs.readFileSync(path.join(root,'CSXS','manifest.xml'),'utf8');
                installed=app!=='未知'&&manifest.includes('ExtensionBundleVersion="'+app+'"');}catch(ignore){installed=false;}
        }
        checked('UP01');
        const command=personal
            ? "import sys,importlib.util;sys.stdout.reconfigure(encoding='utf-8');print('OK' if any(importlib.util.find_spec(x) for x in ('faster_whisper','funasr')) else 'MISSING')"
            : python;
        const args=personal?['-B','-X','utf8','-c',command]:['-I','-B','-X','utf8','-c',command];
        const [pr,py,ff,node]=await Promise.all([
            track('PR01',environment(cs)),
            track('PY01',execute(fs,exePy,args,/^OK\s*$/,signal)),
            track('FF01',execute(fs,path.join(root,'bin','ffmpeg-win32-x64.exe'),['-hide_banner','-version'],/^ffmpeg version/i,signal)),
            track('ND01',personal?Promise.resolve(typeof process!=='undefined'&&!!process.versions?.node):
                execute(fs,path.join(root,'runtime','node','node.exe'),['--version'],/^v\d+\./,signal))
        ]);
        if(signal?.aborted)throw Error('检查已关闭');
        const checks=[],list=inventory();
        try {
            const exe=path.join(window.__vhAcRoot?.()||path.join(root,'engine','audio'),'audiocpp_cli.exe');
            const file=fs.statSync(exe);engine=file.isFile()&&file.size>0;
        } catch(ignore){}
        checked('AC01');
        function add(code,state,description) {checks.push({code,label:labels[code],state,description});}
        const repair=personal?'请核对主插件的本机运行环境。':'请先退出 Premiere，再用正式安装器修复。';
        add('PR01',pr==='未知'?'attention':'pass',pr==='未知'?'未收到宿主回复，请关闭弹窗后重试。':'Premiere Pro '+pr);
        if(personal)add('PY01',py?'pass':'attention',py?'本机 Python 可启动，已找到字幕识别组件。':'本机 Python 未找到字幕组件，请到字幕识别检查所选引擎。');
        else add('PY01',py?'pass':'issue',py?'已加载音频解码和推理库，并找到字幕组件。':repair);
        add('FF01',ff?'pass':'issue',ff?'内置 FFmpeg 可启动。':repair);
        add('ND01',node?'pass':'issue',node?(personal?'面板 Node 环境可用。':'内置 Node 可启动。'):repair);
        add('AC01',!engine?'issue':list.dbs.ready?'pass':'attention',!engine?'未找到 audio.cpp，请核对引擎目录。':
            list.dbs.ready?'已找到音频引擎和三轨模型文件。':'请在模型管理中检查三轨模型。');
        const output=checked('FS01',directory(fs,path));
        add('FS01',output,output==='pass'?'目录可访问，仍需确保剩余空间充足。':output==='unknown'?'首次生成时会创建目录，父目录可访问。':
            output==='attention'?'自选目录不可用，已回退到默认目录。':'目录不可用，请在设置中重选。');
        if(personal)add('UP01',installed?'pass':'attention',installed?'插件版本与安装清单一致。':'本机清单和版本不一致，请检查更新。');
        else add('UP01',updateStatus==='waiting'?'waiting':updateStatus==='failed'||updateStatus==='error'?'attention':'pass',
            ({waiting:'更新已就绪，请保存工程并退出 Premiere。',failed:'上次更新未完成，请检查更新。',done:'上次更新已完成。',error:'读取更新状态失败，请检查更新。'})[updateStatus]||'本机没有失败记录，未联网检查版本。');
        return {app,pr,checks,models:list};
    }
    function report(value) {
        const lines=[product+' '+safeVersion(value.app)+'  ·  PR '+safeVersion(value.pr)];
        function field(key){return Object.prototype.hasOwnProperty.call(states,key)?states[key]:states.unknown;}
        for(const [code,label] of Object.entries(labels)){
            const hit=value.checks.find(row=>row.code===code);
            lines.push(code+' '+label+' '+field(hit?.state));
        }
        const names={ready:[],verified:[],damaged:[],missing:[]};
        for(const [k,label] of Object.entries(models)){
            const item=value.models[k];
            names[item?.integrity==='damaged'?'damaged':item?.ready?item.integrity==='pass'?'verified':'ready':'missing'].push(label);
        }
        for(const [id,label] of [['verified','已校验'],['ready','已找到'],['damaged','校验不符'],['missing','未就绪']]){
            if(names[id].length)lines.push(label+'　'+names[id].join('、'));
        }
        return lines.join('\n');
    }
    window.VHClientChecks={inspect,inventory,models,report,states,labels,product,personal};
})();
