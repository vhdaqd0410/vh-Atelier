// 本集用声。只读源片段，音频流经管道进入内存，不导出媒体，也不调用 PR 的播放头。
(function () {
    'use strict';
    const BINS=384, WAVE_RATE=12000, RATE=44100, CHUNK=4;
    function range(row) {
        const start=row.sourceIn,end=row.sourceOut;
        if(!Number.isFinite(start)||start<0||!Number.isFinite(end)||end<=start)
            throw Error('未取得源入出点，请刷新本集或重开 PR。');
        return {start,length:end-start,reverse:!!row.reversed};
    }
    function args(file,start,length) {
        // 用输入端准确寻址，只解码剪辑使用的区间，视频只读第一路音频。
        return ['-nostdin','-hide_banner','-v','error','-threads','1','-protocol_whitelist','file,pipe',
            '-ss',start.toFixed(6),'-t',length.toFixed(6),'-i',file,'-map','0:a:0','-vn','-sn','-dn','-threads','1'];
    }
    function draw(canvas,points) {
        const w=canvas.width,h=canvas.height,g=canvas.getContext('2d');
        g.clearRect(0,0,w,h);
        const bins=Math.max(60,Math.min(BINS,Math.round((canvas.clientWidth||320)/3)));
        let max=0.005;
        for(const v of points) if(v>max)max=v;
        const grad=g.createLinearGradient(0,0,w,0);
        grad.addColorStop(0,'#81c1f5');grad.addColorStop(1,'#8cdccd');
        g.fillStyle=grad;
        for(let i=0;i<bins;i++){
            let value=0;
            for(let j=Math.floor(i*BINS/bins);j<Math.floor((i+1)*BINS/bins);j++)value=Math.max(value,points[j]);
            const height=3+Math.sqrt(value/max)*(h-7);
            g.fillRect(Math.round(i*w/bins),Math.round((h-height)/2),Math.max(2,Math.round(w/bins*0.62)),Math.round(height));
        }
    }
    function readPeaks(cp,exe,row,job) {
        const clip=range(row),frames=Math.max(1,Math.ceil(clip.length*WAVE_RATE)), peaks=new Float32Array(BINS);
        return new Promise((resolve,reject)=>{
            const cmd=args(row.file,clip.start,clip.length).concat(['-ac','2','-ar',String(WAVE_RATE),'-f','s16le','pipe:1']);
            const child=job.child=cp.spawn(exe,cmd,{windowsHide:true,shell:false,stdio:['ignore','pipe','ignore']});
            let samples=0,tail=null,finished=false;
            const guard=setTimeout(()=>{child.kill();finish(false);},45000);
            function finish(ok){
                if(finished)return;
                finished=true;clearTimeout(guard);job.child=null;
                if(!ok||!samples)return reject(Error('无法读取这段音频，仍可定位到时间线。'));
                if(clip.reverse)peaks.reverse();
                resolve(peaks);
            }
            child.on('error',()=>finish(false));
            child.stdout.on('error',()=>finish(false));
            child.stdout.on('data',chunk=>{
                if(job.cancelled||finished)return;
                const raw=tail?require('buffer').Buffer.concat([tail,chunk]):chunk;
                const n=raw.length-raw.length%4;
                tail=n===raw.length?null:raw.subarray(n);
                for(let i=0;i<n;i+=4){
                    const index=Math.min(BINS-1,Math.floor(samples++*BINS/frames));
                    const peak=Math.max(Math.abs(raw.readInt16LE(i)),Math.abs(raw.readInt16LE(i+2)))/32768;
                    if(peaks[index]<peak)peaks[index]=peak;
                }
            });
            child.on('close',code=>finish(code===0&&!job.cancelled));
        });
    }
    function engine({root,list,status,contextNow}) {
        const fs=require('fs'),path=require('path'),exe=path.join(root,'bin','ffmpeg-win32-x64.exe');
        const cache=new Map(),views=new Map(),queue=[],jobs=new Set();
        let audio=null,active=null,observer=null,epoch=0;
        async function media(row){
            const file=row.file;
            if(typeof file!=='string'||!path.isAbsolute(file)||/["\u0000\r\n]/.test(file))throw Error('未找到本机源文件。');
            try {
                const stat=await fs.promises.stat(file);
                if(stat.isFile())return stat;
            }catch(ignore){}
            throw Error('源文件离线或路径不可访问，请先在 PR 重新链接。');
        }
        function queueVisible(entry) {
            const view=views.get(entry.target);
            if(!view)return;
            view.visible=entry.isIntersecting;
            if(!view.visible||view.loading||view.points)return;
            view.loading=true;queue.push(view);
        }
        function observe(){
            if(observer||!window.IntersectionObserver)return;
            observer=new IntersectionObserver(entries=>{entries.forEach(queueVisible);pump();},
                {root:list,rootMargin:'100px 0px'});
        }
        function pump(){
            while(queue.length&&jobs.size<2){
                const view=queue.shift();
                if(!view.visible||!view.line.isConnected){view.loading=false;continue;}
                const job={cancelled:false,child:null};
                jobs.add(job);
                load(view,job).finally(()=>{jobs.delete(job);pump();});
            }
        }
        async function load(view,job) {
            const {wave,row,canvas}=view;
            try {
                const clip=range(row);
                const info=await media(row);
                if(job.cancelled)return;
                const key=JSON.stringify([row.normal,clip.start,clip.length,clip.reverse,info.size,info.mtimeMs]);
                let points=cache.get(key);
                if(!points){
                    points=await readPeaks(require('child_process'),exe,row,job);
                    if(job.cancelled)return;
                    if(cache.size>=128)cache.delete(cache.keys().next().value);
                }
                cache.delete(key);cache.set(key,points);
                if(!job.cancelled){
                    view.points=points;draw(canvas,points);
                    wave.dataset.state='ready';view.label.textContent='';
                    observer?.unobserve(view.line);
                }
            } catch(e) {
                if(!job.cancelled){
                    wave.dataset.state='error';
                    const offline=/离线|路径/.test(e.message);
                    view.label.textContent=offline?'源文件离线':/入出点/.test(e.message)?'请刷新源区间':'暂无波形';
                    wave.title=e.message;
                    if(offline){view.play.disabled=true;wave.disabled=true;}
                    observer?.unobserve(view.line);
                }
            }
        }
        function stop(){
            const item=active;
            if(!item)return;
            active=null;clearTimeout(item.timer);cancelAnimationFrame(item.paint);
            if(item.child)try{item.child.kill();}catch(ignore){}
            for(const src of item.nodes){try{src.stop();src.disconnect();}catch(ignore){}}
            item.nodes.clear();
            const view=item.view;
            view.play.setAttribute('aria-pressed','false');view.play.title='试听源片段';
            view.play.setAttribute('aria-label','试听 '+view.row.name);
            view.line.classList.remove('is-playing');view.progress.style.width='0%';
            view.clock.textContent=view.duration;
            status('点名称定位 · 点波形试听原声 · 剪辑改动后请刷新');
        }
        function suspend(){
            stop();
            if(audio){const old=audio;audio=null;old.close().catch(()=>{});}
        }
        function reset(){
            ++epoch;suspend();queue.length=0;
            observer?.disconnect();observer=null;views.clear();
            for(const job of jobs){
                job.cancelled=true;
                if(job.child)try{job.child.kill();}catch(ignore){}
            }
        }
        function fail(item,text){
            if(item!==active)return;
            stop();status(text,true);
        }
        function playChunk(item){
            if(active!==item)return;
            const {view,clip,ctx}=item;
            const remaining=clip.length-item.offset;
            if(remaining<0.00001){item.finished=true;if(!item.nodes.size)stop();return;}
            const length=Math.min(remaining,CHUNK);
            const start=clip.start+(clip.reverse?Math.max(0,remaining-length):item.offset);
            const cmd=args(view.row.file,start,length);
            if(clip.reverse)cmd.push('-af','areverse');
            cmd.push('-ac','2','-ar',String(RATE),'-f','f32le','pipe:1');
            try{
                item.child=require('child_process').execFile(exe,cmd,
                    {windowsHide:true,shell:false,encoding:'buffer',maxBuffer:2*1024*1024,timeout:15000},
                    (error,raw)=>{
                        if(active!==item)return;
                        item.child=null;
                        if(error||!raw||raw.length<8)return fail(item,'这段声音无法解码，请检查源文件和入出点。');
                        try{
                            const size=Math.min(Math.floor(raw.length/8),Math.round(length*RATE));
                            const buffer=ctx.createBuffer(2,size,RATE);
                            const l=buffer.getChannelData(0),r=buffer.getChannelData(1);
                            for(let i=0;i<size;i++){l[i]=raw.readFloatLE(i*8);r[i]=raw.readFloatLE(i*8+4);}
                            const src=ctx.createBufferSource();
                            src.buffer=buffer;src.connect(ctx.destination);
                            const at=Math.max(ctx.currentTime+0.012,item.until);
                            const part={at,offset:item.offset,length:buffer.duration};
                            src.onended=()=>{
                                item.nodes.delete(src);src.disconnect();
                                if(active===item&&item.finished&&!item.nodes.size)stop();
                            };
                            item.nodes.set(src,part);src.start(at);
                            item.until=at+buffer.duration;
                            item.offset+=length;
                            item.finished=item.offset>=clip.length-0.00001;
                            if(!item.finished)item.timer=setTimeout(()=>playChunk(item),Math.max(0,(item.until-ctx.currentTime-1.25)*1000));
                        }catch(ignore){fail(item,'无法播放，请检查系统音频输出。');}
                    });
            }catch(ignore){fail(item,'无法启动音频解码组件。');}
        }
        function updateCursor(item) {
            if(item!==active)return;
            const {view,ctx,clip}=item;
            for(const part of item.nodes.values()){
                if(ctx.currentTime<part.at)continue;
                const at=part.offset+Math.min(part.length,ctx.currentTime-part.at);
                view.progress.style.width=Math.min(100,100*at/clip.length)+'%';
                view.clock.textContent=at.toFixed(1)+' / '+clip.length.toFixed(1)+' s';
            }
            item.paint=requestAnimationFrame(()=>updateCursor(item));
        }
        async function play(view,fraction) {
            if(active?.view===view&&fraction==null){stop();return;}
            stop();
            const clip=range(view.row);
            const ctx=audio||(audio=new (window.AudioContext||window.webkitAudioContext)());
            const item=active={ctx,clip,view,offset:(fraction||0)*clip.length,until:0,nodes:new Map()};
            view.play.setAttribute('aria-pressed','true');view.play.title='停止试听';
            view.play.setAttribute('aria-label','停止试听 '+view.row.name);
            view.line.classList.add('is-playing');view.clock.textContent='载入中…';
            try{
                await Promise.all([ctx.resume(),media(view.row),contextNow()]);
                if(active!==item)return;
                status('正在试听源片段 · 不含 PR 变速、效果及轨道混音');
                playChunk(item);updateCursor(item);
            }catch(e){fail(item,e.message||'无法试听这段声音。');}
        }
        async function reveal(row) {
            const stamp=epoch;
            await media(row);
            if(stamp!==epoch)return;
            const shell=path.join(process.env.SystemRoot||'C:\\Windows','explorer.exe');
            // Explorer 的 /select, 与路径必须连在一起，路径本身加引号才能保留空格和逗号。
            const child=require('child_process').spawn(shell,['/select,"'+path.normalize(row.file)+'"'],
                {shell:false,windowsVerbatimArguments:true,detached:true,windowsHide:false,stdio:'ignore'});
            child.once('error',()=>{if(stamp===epoch)status('资源管理器未能打开，请检查文件路径。',true);});
            child.unref();
        }
        function attach(view) {
            views.set(view.line,view);
            view.wave.addEventListener('click',event=>{
                const rect=view.wave.getBoundingClientRect();
                const fraction=event.detail&&rect.width?Math.max(0,Math.min(0.995,(event.clientX-rect.left)/rect.width)):0;
                play(view,fraction).catch(err=>status(err.message,true));
            });
            observe();
            if(observer)observer.observe(view.line);
            else {queueVisible({target:view.line,isIntersecting:true});pump();}
        }
        return {attach,play,reveal,reset,suspend,stop};
    }
    window.VHEpisodePreview=engine;
})();
