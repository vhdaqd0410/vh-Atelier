// 模型默认不联网。下载写入独立的临时文件，校验完成后再发布，旧文件不覆盖。
(function () {
    'use strict';
    var fs=require('fs'), path=require('path'), https=require('https'), crypto=require('crypto');
    var catalog=window.VHModelCatalog, root=new CSInterface().getSystemPath(SystemPath.EXTENSION);
    var pending=null, messages={};
    function pkg(){return window.__vhAcRoot ? window.__vhAcRoot() : path.join(root,'engine','audio');}
    function target(key,f){return path.join(catalog[key].engine==='audio'?path.join(pkg(),'models'):root,f.rel);}
    function bytes(file){try{return fs.statSync(file).size;}catch(e){return 0;}}
    function ready(key){return catalog[key].files.every(function(f){return bytes(target(key,f))===f.size;});}
    var verifiedModels=Object.create(null);
    function modelSnapshot(key){
        return JSON.stringify(catalog[key].files.map(function(entry){
            var f=target(key,entry),stat=fs.statSync(f);
            if(!stat.isFile()||stat.size!==entry.size)throw Error('missing');
            return [f,stat.size,stat.mtimeMs,entry.sha];
        }));
    }
    function integrity(key){
        var prior=verifiedModels[key];
        try{return prior && prior.snapshot===modelSnapshot(key)?prior.state:'unknown';}
        catch(ignore){return 'unknown';}
    }
    async function verify(key,onProgress){
        if(pending)return {state:'busy'};
        if(!Object.prototype.hasOwnProperty.call(catalog,key)||!ready(key))return {state:'missing'};
        var job=pending={key:key,verifying:true,paused:false},done=0,last=-1;
        try{
            var snapshot=modelSnapshot(key),amount=total(key),result='pass';
            for(var entry of catalog[key].files){
                var hash=crypto.createHash('sha256');
                for await(var buf of fs.createReadStream(target(key,entry),{highWaterMark:524288})){
                    if(job.paused)return {state:'cancelled'};
                    hash.update(buf);
                    done+=buf.length;
                    var pct=Math.min(100,Math.floor(done*100/amount));
                    if(last!==pct&&onProgress){last=pct;onProgress(pct);}
                }
                if(job.paused)return {state:'cancelled'};
                if(hash.digest('hex')!==entry.sha){result='damaged';break;}
            }
            if(snapshot!==modelSnapshot(key))return {state:'changed'};
            verifiedModels[key]={snapshot:snapshot,state:result};
            return {state:result};
        }catch(ignore){return {state:'unreadable'};}
        finally{if(pending===job)pending=null;}
    }
    function pauseCheck(key){
        if(pending&&pending.verifying&&pending.key===key)pending.paused=true;
    }
    function size(n){return n>=1e9?(n/1e9).toFixed(2)+' GB':(n/1e6).toFixed(1)+' MB';}
    function total(key){return catalog[key].files.reduce(function(n,f){return n+f.size;},0);}
    function update(key,msg){
        messages[key]=msg;
        document.dispatchEvent(new CustomEvent('vh:model',{detail:key}));
    }
    function download(job,f,dst,url,depth) {
        return new Promise(function(resolve,reject){
            if(job.paused || depth>6 || !/^https:\/\//.test(url))return reject(Error('下载地址不可用'));
            var part=dst+'.vh-part', offset=bytes(part);
            if(offset===f.size)return resolve();
            if(offset>f.size)return reject(Error('临时文件超出预期大小'));
            var req=https.get(url,{headers:{Range:'bytes='+offset+'-', 'Accept-Encoding':'identity','User-Agent':'vh-Atelier'}},function(res){
                if([301,302,303,307,308].indexOf(res.statusCode)!==-1 && res.headers.location){
                    res.resume();
                    try{resolve(download(job,f,dst,new URL(res.headers.location,url).href,depth+1));}
                    catch(e){reject(e);}
                    return;
                }
                var partial=res.statusCode===206;
                if(!partial&&res.statusCode!==200){res.resume();return reject(Error('下载服务返回 '+res.statusCode));}
                if(partial && (res.headers['content-range']||'').indexOf('bytes '+offset+'-')!==0){
                    res.resume();return reject(Error('续传起点不一致'));
                }
                if(!partial)offset=0;
                var current=offset, last=0, out=fs.createWriteStream(part,{flags:offset?'a':'w'});
                require('stream').pipeline(res,out,function(err){
                    if(err)return reject(err);
                    if(current!==f.size)return reject(Error('下载未完成，可继续'));
                    resolve();
                });
                res.on('data',function(chunk){
                    current+=chunk.length;
                    if(current>f.size){res.destroy(Error('文件超出预期大小'));return;}
                    if(Date.now()-last>350){
                        last=Date.now();
                        update(job.key,'下载中 '+Math.floor(100*(job.done+current)/job.total)+'%');
                    }
                });
            });
            job.request=req;
            req.setTimeout(45000,function(){req.destroy(Error('连接超时'));});
            req.on('error',reject);
        });
    }
    async function getFile(job,f){
        var dst=target(job.key,f), part=dst+'.vh-part';
        if(bytes(dst)===f.size)return;
        if(fs.existsSync(dst))throw Error('同名文件大小不同，已保护原件，请先移走旧文件');
        fs.mkdirSync(path.dirname(dst),{recursive:true});
        for(var i=0;i<f.urls.length;i++){
            try {await download(job,f,dst,f.urls[i],0);break;}
            catch(e){if(job.paused||i===f.urls.length-1)throw e;}
        }
        update(job.key,'正在校验…');
        var hash=crypto.createHash('sha256');
        for await(var chunk of fs.createReadStream(part)) {
            if(job.paused)throw Error('已暂停');
            hash.update(chunk);
        }
        if(hash.digest('hex')!==f.sha || bytes(part)!==f.size){
            fs.unlinkSync(part);
            throw Error('文件校验失败，未安装，请重新下载');
        }
        if(fs.existsSync(dst))throw Error('目标文件已出现，已保留');
        fs.renameSync(part,dst);
    }
    async function start(key){
        if(pending||ready(key))return;
        var item=catalog[key];
        if(item.engine==='audio'&&!fs.existsSync(path.join(pkg(),'audiocpp_cli.exe'))){
            update(key,'先在下方设置 audio.cpp 引擎目录');return;
        }
        var job=pending={key:key,done:0,total:total(key),base:pkg()};
        update(key,'准备中…');
        try{
            for(var f of item.files){
                if(job.paused||job.base!==pkg())throw Error('引擎目录已变更，请重试');
                await getFile(job,f);
                job.done+=f.size;
            }
            messages[key]='已安装';
        }catch(e){messages[key]=job.paused?'已暂停，可续传':e.message;}
        finally{pending=null;update(key,messages[key]);}
    }
    function revealModel(key,file){
        var full=path.win32.normalize(file), folder=path.win32.dirname(full);
        function report(text){messages[key]=text;paint();}
        try{
            var child=require('child_process').spawn('explorer.exe',['/select,"'+full+'"'],
                {windowsVerbatimArguments:true,stdio:'ignore',detached:true});
            report('正在定位 · '+full);
            child.once('error',function(){report('定位失败，请复制目录 · '+folder);});
            child.once('exit',function(){report('文件位置 · '+full);});
            child.unref();
        }catch(e){report('定位失败 · '+e.message+' · '+folder);}
    }
    function mount(parent){
        parent.innerHTML='<b>模型管理中心</b><p data-model-summary></p><p>克隆和换音色共用一份模型。仅在点击下载后联网，可关闭设置继续下载。字幕还需要相应的识别运行环境。</p>';
        ['cosy','hubert','dbs','m5','sfx','music','breeze','funasr','fwsmall','fwmedium','fwlarge-v3'].forEach(function(key){
            var row=document.createElement('div');row.className='pref-row';
            row.innerHTML='<span></span><small></small><button></button>';
            row.firstChild.textContent=catalog[key].label;
            row.title=target(key,catalog[key].files[0]);
            row.children[1].textContent=size(total(key));
            var btn=row.lastChild;
            btn.dataset.model=key;
            btn.onclick=function(){
                if(ready(key)){
                    var file=target(key,catalog[key].files[0]);
                    revealModel(key,file);
                }else if(!pending)start(key);
                else if(pending.key===key){
                    pending.paused=true;
                    if(pending.request)pending.request.destroy(Error('已暂停'));
                }
            };
            parent.appendChild(row);
            var state=document.createElement('p');state.dataset.progress=key;parent.appendChild(state);
        });
        paint();
    }
    function paint(){
        var count=0,installed=0,summary;
        document.querySelectorAll('#vhSettings [data-model]').forEach(function(btn){
            if(!summary)summary=btn.parentNode.parentNode.querySelector('[data-model-summary]');
            var key=btn.dataset.model, busy=pending&&pending.key===key, present=ready(key);
            if(present){count++;installed+=total(key);}
            btn.disabled=!!(pending&&!busy&&!present);
            btn.title=present?'已安装 · 在资源管理器中定位':target(key,catalog[key].files[0]);
            var partial=catalog[key].files.some(function(f){return bytes(target(key,f)+'.vh-part')>0;});
            btn.textContent=present?'已安装 ↗':busy?'暂停':partial?'继续':'下载';
            var state=document.querySelector('#vhSettings [data-progress="'+key+'"]');
            state.style.cssText='overflow-wrap:anywhere;user-select:text;';
            state.textContent=present&&messages[key]==='已安装'?'':messages[key]||'';state.hidden=!state.textContent;
        });
        if(summary)summary.textContent='已安装 '+count+' / '+Object.keys(catalog).length+' 组 · '+size(installed)+' · 点击已安装可定位文件';
    }
    function promptFor(key){
        if(ready(key))return true;
        if(window.__vhOpenModels)window.__vhOpenModels(key);
        return false;
    }
    function command(mode,opts){
        var engine=pkg(), cli=path.join(engine,'audiocpp_cli.exe');
        if(!fs.existsSync(cli))throw Error('请先在设置中指定 audio.cpp 引擎');
        var args=['--family','cosyvoice3','--model',target('cosy',catalog.cosy.files[0]),
            '--backend',window.__vhAcBackend(),'--task',mode==='vc'?'vc':mode==='instruct'?'tts':'clon',
            '--voice-ref',opts.ref,'--out',opts.out,'--request-option','speed='+String(opts.speed||1)];
        if(mode==='vc')args.push('--audio',opts.source,'--num-inference-steps',String(opts.steps));
        else {
            args.push('--text',opts.text,'--request-option','template_name='+({clone:'zero_shot',cross:'cross_lingual',instruct:'instruct'})[mode]);
            if(mode==='clone')args.push('--reference-text',opts.transcript);
            if(mode==='instruct')args.push('--instruct',opts.instruction);
        }
        return {exe:cli,args:args,cwd:engine};
    }
    document.addEventListener('vh:model',paint);
    window.VHModels={verify:verify,integrity:integrity,pause:pauseCheck,formatSize:size,
        status:function(key){return {running:!!pending&&pending.key===key};},
        path:function(key){return target(key,catalog[key].files[0]);},mount:mount,ready:ready,require:promptFor,command:command,start:start};
})();
