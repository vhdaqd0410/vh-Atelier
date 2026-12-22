// 听歌识曲。声音只保留在当前子进程和面板内存中，结束即释放。
(function(){
    'use strict';
    const $=id=>document.getElementById(id),root=$('listen');
    if(!root)return;
    const Buffer=require('buffer').Buffer;
    const fs=require('fs'),path=require('path'),cp=require('child_process'),os=require('os');
    const ext=new CSInterface().getSystemPath(SystemPath.EXTENSION);
    const files=require(path.join(ext,'js','listen-file.js'));
    const storage='vh.listen.library.v1',audio=$('lsAudio'),device=$('lsDevice');
    let task=null,continuous=false,probe=null,python='',node='',playing='',version=0,loaded=false;
    let rows=[],savedOnly=false,limit=20,writeOK=true;
    const downloads=new Map(),bars=[],levels=[];
    function info(text,error){
        $('lsInfo').textContent=text;$('lsInfo').dataset.error=String(!!error);
    }
    function report(e){
        info(e.message||String(e),true);
        if(window.__vhLog)try{window.__vhLog.err('[listen] '+e.message);}catch(ignore){}
    }
    function mode(loop){
        continuous=loop;
        $('lsOnce').setAttribute('aria-pressed',String(!loop));
        $('lsLoop').setAttribute('aria-pressed',String(loop));
        $('lsAction').textContent=task?'停止识别':loop?'开始连续识别':'开始识别';
        if(!task)$('lsTime').textContent=loop?'最多 10 分钟':'9 秒';
    }
    function ui(){
        root.dataset.busy=String(!!task);
        device.disabled=$('lsRefresh').disabled=!!task||!!probe;
        $('lsStart').disabled=!!probe;
        $('lsOnce').disabled=$('lsLoop').disabled=!!task;
        mode(continuous);
    }
    for(let i=0;i<60;i++){
        const bar=document.createElementNS('http://www.w3.org/2000/svg','rect');
        bar.setAttribute('width','3');bar.setAttribute('rx','1.5');bar.setAttribute('x',String(1+i*5));
        $('lsWave').appendChild(bar);bars.push(bar);
    }
    function waveform(value){
        if(value==null)levels.length=0;
        else{levels.push(Math.min(1,Math.sqrt(value)*1.45));if(levels.length>60)levels.shift();}
        bars.forEach((bar,i)=>{
            const idle=2+Math.abs(Math.cos(i*.52)*Math.sin(i*.17))*24*Math.sin(i*Math.PI/60);
            const h=levels.length?2+48*(levels[i+levels.length-60]||0):idle;
            bar.setAttribute('height',String(h));bar.setAttribute('y',String(26-h/2));
        });
    }
    // 每个进程只属于创建它的那次任务。取消后忽略已排队的消息。
    function processLines(job,exe,args,timeout,receive,input){
        return new Promise((resolve,reject)=>{
            const proc=cp.spawn(exe,args,{windowsHide:true,stdio:['pipe','pipe','ignore']});
            let settled=false,buffer='';
            job.child=proc;
            const timer=setTimeout(()=>finish(Error(input?'在线比对超时，请检查网络':'未收到系统声音，请确认正在播放并检查设备')),timeout);
            function finish(error){
                if(settled)return;
                settled=true;clearTimeout(timer);
                if(job.child===proc)job.child=null;
                job.cancel=null;
                if(error){try{proc.kill();}catch(ignore){}reject(error);}
                else resolve();
            }
            job.cancel=()=>finish(Error('已停止'));
            proc.on('error',()=>finish(Error(input?'无法启动匹配组件':'无法启动录音组件')));
            proc.stdin.on('error',()=>finish(Error('音频处理进程提前退出')));
            proc.stdout.setEncoding('utf8');
            proc.stdout.on('data',data=>{
                if(settled)return;
                const lines=(buffer+data).split('\n');buffer=lines.pop();
                for(let line of lines){
                    line=line.trim();
                    if(!line||(input&&!line.startsWith('VH_LISTEN ')))continue;
                    if(input)line=line.slice(10);
                    try{
                        const value=JSON.parse(line);
                        if(value.error)throw Error(value.error);
                        receive(value);
                    }catch(e){finish(e);return;}
                }
            });
            proc.on('close',code=>finish(code===0?null:Error('声音处理异常，请检查运行环境')));
            proc.stdin.end(input);
        });
    }
    function refresh(){
        if(task||probe)return;
        const job=probe={};
        python='';
        ui();info('正在读取系统播放设备…');
        const candidates=[path.join(ext,'runtime','python.exe')];
        for(const v of ['Python310','Python311','Python312','Python313','Python314']){
            candidates.push(path.join(os.homedir(),'AppData','Local','Programs','Python',v,'python.exe'));
        }
        const choices=candidates.filter(x=>fs.existsSync(x)).concat('python');
        (async()=>{
            let error;
            for(const exe of choices){
                if(probe!==job)return;
                try{
                    let result;
                    await processLines(job,exe,['-B',path.join(ext,'py','listen_system.py'),'--devices'],6500,x=>{result=x;});
                    if(probe!==job)return;
                    if(!result||!Array.isArray(result.items))throw Error('没有读到播放设备');
                    python=exe;
                    const previous=localStorage.getItem('vh.listen.device')||'';
                    device.textContent='';
                    const label=s=>s.replace(/ \[Loopback\]$/,'');
                    device.add(new Option('系统默认'+(result.default?' · '+label(result.default):''),''));
                    for(const name of result.items)device.add(new Option(label(name),name));
                    const missing=previous&&!result.items.includes(previous);
                    device.value=missing?'':previous;device.title=device.selectedOptions[0].text;
                    if(!result.items.length)info('未找到播放设备，请接入耳机或扬声器后刷新',true);
                    else if(missing)info('上次的播放设备已断开，请核对当前设备',true);
                    else info('先在外部播放音乐。仅向网易云发送音频指纹，不保存录音。');
                    return;
                }catch(e){error=e;}
            }
            if(probe===job)report(error||Error('没有可用的录音环境'));
        })().finally(()=>{if(probe===job){probe=null;ui();}});
    }
    function stop(text,error){
        if(!task)return;
        const old=task;task=null;
        clearTimeout(old.timer);clearTimeout(old.deadline);
        if(old.cancel)old.cancel();
        $('lsStage').textContent=error?'识别中断':text?'识别结束':'已停止';
        $('lsProgress').style.width=error||!text?'0%':'100%';
        waveform();ui();
        if(error)report(error);
        else info(text||'已停止，识曲记录已保留。');
    }
    async function round(job){
        let meta=null,complete=false,bytes=0,parts=[],result=null;
        const prefix=continuous?'第 '+(++job.round)+' 轮 · ':'';
        $('lsStage').textContent=prefix+'连接播放设备';
        $('lsProgress').style.width='0%';$('lsTime').textContent='0 / 9 秒';
        waveform(0);
        try{
            await processLines(job,python,['-B',path.join(ext,'py','listen_system.py'),'--listen',device.value],16000,m=>{
                if(m.event==='start')meta=m;
                if(m.event==='audio'){
                    const chunk=Buffer.from(m.pcm,'base64');
                    bytes+=chunk.length;
                    if(bytes>96*1024*1024)throw Error('设备数据量过大，请切换为立体声');
                    parts.push(chunk);waveform(m.level);
                    $('lsStage').textContent=prefix+(m.level<.001?'声音很轻':'正在聆听');
                    $('lsProgress').style.width=Math.min(75,m.time/9*75)+'%';
                    $('lsTime').textContent=m.time.toFixed(1)+' / 9 秒';
                }
                if(m.event==='end')complete=true;
            });
            if(job!==task)return;
            if(!meta||!complete||!parts.length)throw Error('音频采集中断，请检查播放设备');
            $('lsStage').textContent=prefix+'生成音频指纹';
            $('lsTime').textContent='比对中';
            await processLines(job,node,[path.join(ext,'js','listen-match.js'),String(meta.rate),String(meta.channels)],25000,m=>{
                if(m.stage){
                    $('lsStage').textContent=prefix+m.stage+'比对';
                    $('lsTime').textContent=m.attempt+' / '+m.total;
                    $('lsProgress').style.width=(75+22*m.attempt/m.total)+'%';
                }
                if(m.songs)result=m;
            },Buffer.concat(parts));
            parts=[];
            if(job!==task)return;
            if(!result)throw Error('识曲服务没有返回结果');
            const hits=result.songs;
            if(hits.length)archive(hits);
            const message=(hits.length?'识别到 '+hits.length+' 首，已合并重复歌曲。':'未匹配到歌曲，试试对白较少的片段。')+
                (result.errors?'部分比对请求失败。':'')+(!writeOK?'记录仅在本次打开期间保留。':'');
            if(!continuous){stop(message);return;}
            info(message);job.timer=setTimeout(()=>round(job),250);
        }catch(e){if(task===job)stop('',e);}
    }
    function begin(){
        if(task){stop();return;}
        if(!python){refresh();return;}
        node=node||window.__vhLocalSvc.findNode();
        if(!node){report(Error('找不到 Node.js，无法生成指纹'));return;}
        closePlayer();
        const job=task={round:0};
        job.deadline=setTimeout(()=>{if(task===job)stop('已到 10 分钟，连续识曲已停止。');},600000);
        info('正在采集系统播放声音，请暂停其他音源。离开此页会停止识别。');
        ui();round(job);
    }

    function readHistory(){
        const seen=new Set();
        function add(item){
            if(!item||!/^\d+$/.test(item.id)||typeof item.name!=='string'||seen.has(String(item.id)))return;
            const row={id:String(item.id),name:item.name,artist:String(item.artist||''),count:Number(item.count)||1};
            if(typeof item.file==='string'&&/\.(mp3|m4a|flac|wav|ogg)$/i.test(item.file)&&path.isAbsolute(item.file))row.file=item.file;
            rows.push(row);seen.add(row.id);
        }
        try{
            const history=JSON.parse(localStorage.getItem(storage)||'[]');
            if(!Array.isArray(history))throw Error();
            history.forEach(add);
        }catch(e){writeOK=false;}
        // Preserve the original archives. Only read song metadata for the new page.
        try{JSON.parse(localStorage.getItem('vh_identify_history')||'[]').forEach(add);}catch(e){}
        try{JSON.parse(localStorage.getItem('vh.desktopDrama.music.v1')||'[]').forEach(group=>group.songs.forEach(add));}catch(e){}
    }
    function persist(){
        if(writeOK)try{localStorage.setItem(storage,JSON.stringify(rows));}catch(e){writeOK=false;}
    }
    function archive(songs){
        for(const s of songs.slice().reverse()){
            const item=rows.find(r=>r.id===s.id)||{id:s.id,count:0};
            rows=rows.filter(r=>r!==item);
            item.name=s.name;item.artist=s.artist;item.count+=s.count;
            rows.unshift(item);
        }
        $('lsQuery').value='';savedOnly=false;limit=20;
        persist();draw();
    }
    function directory(){
        return localStorage.getItem('vh.listen.dir')||localStorage.getItem('mllibDir')||'';
    }
    function choose(){
        const start=directory();
        const r=window.cep.fs.showOpenDialog(false,true,'选择识曲下载目录',start||os.homedir(),[]);
        if(!r||r.err||!r.data||!r.data[0])return '';
        const dest=r.data[0];
        localStorage.setItem('vh.listen.dir',dest);dirLabel();
        info('下载目录已设为 '+dest);
        return dest;
    }
    function dirLabel(){
        const dir=directory();
        $('lsDir').textContent=dir?'下载至 '+(path.basename(dir)||dir):'选择下载目录';
        $('lsDir').title=dir||'选择下载目录';
    }
    async function source(row,download){
        await window.__ncmEnsure();
        for(const br of [320000,128000]){
            const data=await window.__listenUrl(row.id,br);
            if(!data||!data.url)continue;
            if(download&&data.freeTrialInfo)throw Error('此曲只提供试听，无法下载完整歌曲');
            return data.url;
        }
        throw Error('暂无可用音源，请检查网易云登录和歌曲权限');
    }
    function closePlayer(){
        version++;playing='';
        audio.onerror=null;audio.pause();audio.removeAttribute('src');audio.load();
        $('lsPlayer').hidden=true;
        draw();
    }
    async function preview(row){
        if(task)stop();
        const same=playing===row.id;
        closePlayer();if(same)return;
        const token=version;
        playing=row.id;
        $('lsPlayer').hidden=false;$('lsPlaying').textContent=row.name+' · 加载中';
        draw();
        function failed(){
            if(token!==version)return;
            closePlayer();info('无法试听，请检查音源、网络或系统解码器。',true);
        }
        try{
            let url;
            if(row.file&&fs.existsSync(row.file))url=require('url').pathToFileURL(row.file).href;
            else url=await source(row,false);
            if(token!==version)return;
            audio.onerror=failed;audio.src=url;
            $('lsPlaying').textContent=row.name+' · '+row.artist;
            await audio.play();
        }catch(e){if(version===token){closePlayer();report(e);}}
    }
    function available(row){return row.file&&fs.existsSync(row.file);}
    async function download(row){
        if(downloads.has(row.id))return;
        let dir=directory();
        try{
            if(!dir||!fs.existsSync(dir))dir=choose();
            if(!dir)return;
            downloads.set(row.id,'获取音源…');draw();
            const url=await source(row,true);
            const file=await files.save(url,row,dir,pct=>{
                downloads.set(row.id,pct);
                const btn=$('lsList').querySelector('[data-download="'+row.id+'"]');
                if(btn)btn.textContent=pct;
            });
            row.file=file;persist();
            if(window.__musiclibAddFiles)window.__musiclibAddFiles([{path:file}]);
            info('已保存 '+path.basename(file)+'，可拖入时间线。'+(!writeOK?'记录暂未写入磁盘。':''));
        }catch(e){report(e);}
        finally{downloads.delete(row.id);draw();}
    }
    function make(parent,tag,cls,text){
        const el=document.createElement(tag);
        if(cls)el.className=cls;
        if(text!=null)el.textContent=text;
        parent.appendChild(el);return el;
    }
    function draw(){
        const q=$('lsQuery').value.trim().toLowerCase();
        const list=$('lsList');
        list.textContent='';
        const filtered=rows.filter(r=>(!savedOnly||r.file)&&(r.name+' '+r.artist).toLowerCase().includes(q));
        $('lsSaved').setAttribute('aria-pressed',String(savedOnly));
        $('lsFilter').hidden=!rows.length;
        $('lsCount').textContent=filtered.length;
        $('lsMore').hidden=filtered.length<=limit;
        $('lsEmpty').hidden=!!filtered.length;
        if(!filtered.length)$('lsEmpty').textContent=rows.length?'没有符合条件的歌曲':'识别到的歌曲会出现在这里，下载后可拖入时间线。';
        for(const row of filtered.slice(0,limit)){
            const article=make(list,'article');
            article.dataset.playing=String(row.id===playing);
            const top=make(article,'div','ls-line'),meta=make(top,'div','ls-meta');
            make(meta,'b','',row.name).title=row.name;
            make(meta,'small','',row.artist||'未知歌手').title=row.artist;
            make(top,'span','ls-count','命中 '+row.count+' 次');
            const bar=make(article,'div','ls-controls');
            make(bar,'button','',row.id===playing?'关闭试听':'试听').onclick=()=>preview(row);
            if(available(row)){
                const drag=make(bar,'span','','⠿ 拖入时间线');
                drag.draggable=true;drag.title=row.file;
                drag.ondragstart=e=>{
                    if(!available(row)){e.preventDefault();info('找不到本地文件，请重新下载。',true);draw();return;}
                    e.dataTransfer.effectAllowed='copy';
                    e.dataTransfer.setData('com.adobe.cep.dnd.file.0',row.file);
                };
                make(bar,'button','','定位').onclick=()=>{
                    if(!available(row)){draw();return;}
                    cp.execFile('explorer.exe',['/select,',path.normalize(row.file)],{windowsHide:true},()=>{});
                };
            }else{
                const save=make(bar,'button','ls-download',downloads.get(row.id)||(row.file?'重新下载':'下载'));
                save.dataset.download=row.id;
                save.disabled=downloads.has(row.id);
                save.onclick=()=>download(row);
            }
        }
    }
    function leave(){
        if(task)stop();
        if(probe){const old=probe;probe=null;if(old.cancel)old.cancel();ui();}
        if(playing)closePlayer();
    }
    $('lsStart').onclick=begin;$('lsRefresh').onclick=refresh;
    $('lsOnce').onclick=()=>mode(false);
    $('lsLoop').onclick=()=>{mode(true);info('每轮听 9 秒，最多 10 分钟。离开此页自动停止。');};
    device.onchange=()=>{localStorage.setItem('vh.listen.device',device.value);device.title=device.selectedOptions[0].text;};
    $('lsClose').onclick=closePlayer;
    $('lsDir').onclick=()=>{try{choose();}catch(e){report(e);}};
    $('lsQuery').oninput=()=>{limit=20;draw();};
    $('lsSaved').onclick=()=>{savedOnly=!savedOnly;limit=20;draw();};
    $('lsMore').onclick=()=>{limit+=20;draw();};
    document.addEventListener('vh:panelchange',e=>{if(e.detail!=='bgm')leave();});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)leave();});
    window.addEventListener('unload',leave);
    window.__bgmOnShow=function(){
        if(!loaded){readHistory();loaded=true;}
        draw();dirLabel();if(!python)refresh();
    };
    waveform();ui();
    if($('panel-bgm').style.display!=='none')window.__bgmOnShow();
})();
