// 搜索只读音效库生成的索引。独立于主面板的显示和播放状态。
(function () {
    'use strict';
    var hot=window.VHKeys, cs=new CSInterface();
    var fs=require('fs'), path=require('path'), cp=require('child_process'), os=require('os');
    var root=cs.getSystemPath(SystemPath.EXTENSION);
    var index=path.join(root,'collect','index.json'), favorites=path.join(root,'collect','favs.json');
    var cache=[], stamp='', current=[], revision=0, last='', child=null, closed=false;
    var temp, exe, queryTimer, retry=0, restart, ready=false;
    function report(text) {
        last=text;
        hot.notify('keyStatus',{text:text});
    }
    function readIndex() {
        var info=fs.statSync(index);
        var sig=info.size+'-'+info.mtimeMs+'-'+(fs.existsSync(favorites)?fs.statSync(favorites).mtimeMs:0);
        if(stamp===sig)return;
        var data=JSON.parse(fs.readFileSync(index,'utf8'));
        var fav=new Set();
        try {fav=new Set(JSON.parse(fs.readFileSync(favorites,'utf8').replace(/^\uFEFF/,'')));} catch(e){}
        cache=data.files.filter(function(f){return f.fullPath && f.name;}).map(function(f){
            return {title:f.name,detail:path.basename(f.dir||data.root),file:f.fullPath,
                favorite:fav.has(f.fullPath),text:(f.name+' '+path.relative(data.root,f.fullPath)).toLowerCase()};
        });
        cache.sort(function(a,b){return Number(b.favorite)-Number(a.favorite);});
        stamp=sig;
    }
    var toolList=[], waveTimer=null, waveQueue=[], waveJobs=new Set(), waveSent=new Set(), waveCache=new Map();
    function decodePeaks(pcm,stderr){
        var bins=new Array(173),max=1,view=new DataView(pcm.buffer,pcm.byteOffset,pcm.length);
        var samples=Math.floor(pcm.length/2),i=0;
        for(var n=0;n<bins.length;n++){
            var end=Math.ceil(samples*(n+1)/bins.length),peak=0;
            while(i<end){
                var amp=view.getInt16(2*i++,true);
                if(amp<0)amp=-amp;
                if(amp>peak)peak=amp;
            }
            bins[n]=peak;if(peak>max)max=peak;
        }
        // The preview is capped. Only the input header can establish a longer duration.
        var match=/^  Duration:\s*(\d+):(\d\d):(\d\d(?:\.\d+)?),/m.exec(String(stderr));
        var duration=match?Number(match[1])*3600+Number(match[2])*60+Number(match[3]):0;
        if(!duration&&pcm.length<120*16000)duration=pcm.length/16000;
        return {duration:duration,peaks:bins.map(function(p){return Math.round(16*Math.sqrt(p/max));})};
    }
    function loadWave(id){
        var task={row:current[id],rev:revision,id:id,proc:null,cancelled:false};
        waveJobs.add(task);
        function active(){return !task.cancelled&&!closed&&ready&&task.rev===revision&&task.row===current[id];}
        function finish(data){
            waveJobs.delete(task);
            if(data&&active()){
                waveSent.add(id);
                send({op:'peaks',rev:task.rev,id:id,peaks:data.peaks,duration:data.duration});
            }
            pumpWaves();
        }
        fs.stat(task.row.file,function(err,stat){
            if(!active()||err||!stat.isFile())return finish();
            var key=JSON.stringify([task.row.file,stat.size,stat.mtimeMs]);
            var cached=waveCache.get(key);
            if(cached){
                waveCache.delete(key);waveCache.set(key,cached);
                return finish(cached);
            }
            var ff=path.join(root,'bin','ffmpeg-win32-x64.exe');
            try{
                task.proc=cp.execFile(ff,['-nostdin','-hide_banner','-nostats','-loglevel','info','-i',task.row.file,'-map','0:a:0','-t','120','-vn','-ac','1','-ar','8000','-f','s16le','pipe:1'],
                    {windowsHide:true,encoding:'buffer',timeout:9000,maxBuffer:2000000},function(error,pcm,stderr){
                        if(!active()||error||!pcm||pcm.length<2)return finish();
                        var data=decodePeaks(pcm,stderr);
                        waveCache.set(key,data);
                        if(waveCache.size>256)waveCache.delete(waveCache.keys().next().value);
                        finish(data);
                    });
            }catch(e){finish();}
        });
    }
    function pumpWaves(){
        if(waveTimer!==null||closed||!ready)return;
        while(waveQueue.length&&waveJobs.size<2)loadWave(waveQueue.shift());
    }
    function visibleWaves(ids){
        var wanted=new Set();
        ids.forEach(function(id){
            if(Number.isInteger(id)&&current[id]&&current[id].file)wanted.add(id);
        });
        waveSent.forEach(function(id){
            if(wanted.has(id))wanted.delete(id);
            else waveSent.delete(id);
        });
        waveJobs.forEach(function(task){
            if(task.cancelled)return;
            if(wanted.delete(task.id))return;
            task.cancelled=true;
            // Hold the slot until execFile completes, even while a cancelled process exits.
            if(task.proc)try{task.proc.kill();}catch(e){}
        });
        var next=Array.from(wanted);
        if(next.length===waveQueue.length&&next.every(function(id,i){return id===waveQueue[i];}))return;
        clearTimeout(waveTimer);waveTimer=null;waveQueue=next;
        if(next.length)waveTimer=setTimeout(function(){waveTimer=null;pumpWaves();},80);
    }
    function waveform(msg){
        if(msg.rev!==revision||closed||!ready)return;
        if(msg.op==='wave'){
            waveSent.delete(msg.id);
            visibleWaves([msg.id]);
        }else if(Array.isArray(msg.ids))visibleWaves(msg.ids);
    }
    function search(msg){
        if(msg.finder){
            var terms=msg.q.toLowerCase().trim().split(/\s+/);
            current=toolList.filter(function(t){return terms.every(function(s){return t.text.indexOf(s)>=0;});})
                .map(function(t,i){return {id:i,title:t.title,detail:t.detail,name:t.name};});
            revision=msg.rev;
            send({op:'rows',rev:revision,rows:current,total:current.length,text:current.length+' 项功能'});
            return;
        }
        var rows=[], total=0, text='先在音效库选择目录并扫描';
        try {
            readIndex();
            var words=msg.q.toLowerCase().trim().split(/\s+/);
            cache.forEach(function(item){
                if(!words.every(function(word){return item.text.indexOf(word)!==-1;}))return;
                total++;
                if(rows.length<150) rows.push({id:rows.length,file:item.file,title:item.title,favorite:item.favorite,detail:item.detail});
            });
            if(cache.length) text=total ? (total>150?'前 150 / ':'')+total+' 项    右键收藏或定位    Shift + 空格 分词    预览前 120 秒' : '没有匹配的音效，可用文件名或目录名搜索';
        } catch(e) { if(e.code!=='ENOENT')text='音效索引暂不可读，请稍后重试或重新扫描'; }
        revision=msg.rev; current=rows;
        send({op:'rows',rev:msg.rev,rows:rows,total:total,text:text});
    }
    function send(msg) {
        if(ready && child && child.stdin.writable)child.stdin.write(JSON.stringify(msg)+'\n');
    }
    function configure(){
        if(!ready){report('快捷键服务未启动，请重开 Premiere');return;}
        var keys=[];
        try {
            var cfg=hot.load(),saved=cfg.keys,taps=cfg.taps||{};
            Object.keys(hot.actions).forEach(function(action){
                var key=hot.binding(saved[action],taps[action]);
                if(key){
                    var spec={action:action,mods:key.mods,vk:key.vk};
                    if(taps[action]===2||taps[action]===3)spec.taps=taps[action];
                    keys.push(spec);
                }
            });
            send({op:'configure',keys:keys,gap:cfg.tapGap||320});
            report(keys.length?'正在等待 Premiere 前台激活':'快捷键已关闭');
        } catch(e){ report('读取设置失败，未改动原设置'); }
    }
    var waiting=null;
    function openPanel(action,name){
        if(action!=='finderItem'&&!Object.prototype.hasOwnProperty.call(hot.actions,action))return;
        waiting={action:action,name:name,id:String(Date.now())};
        cs.requestOpenExtension('com.vh.atelier.panel','');
        hot.notify('activateTool',waiting);
        var original=waiting;
        setTimeout(function(){if(waiting===original)waiting=null;},12000);
    }
    function rowAction(msg){
        var row=msg.rev===revision&&current[msg.id];
        if(!row||!row.file)return;
        function feedback(text){send({op:'rowStatus',id:row.id,rev:msg.rev,ok:!!row.favorite,text:text});}
        if(msg.op==='favorite'){
            try{
                row.favorite=hot.setFavorite(row.file,msg.ok===true);
                stamp='';
                feedback(row.favorite?'已收藏音效':'已取消收藏');
                hot.notify('quickStars',{});
            }catch(e){feedback('收藏保存失败，已保留原收藏，请检查目录或稍后重试');}
            return;
        }
        if(!fs.existsSync(row.file)){feedback('音效已移动，请重新扫描音效库');return;}
        try{
            cp.spawn('explorer.exe',['/select,',row.file],{windowsHide:false,stdio:'ignore'})
                .on('error',function(){feedback('无法打开资源管理器');});
        }catch(e){feedback('无法打开资源管理器');}
    }
    // 轨道刷新有自己的请求号，不能改变搜索结果的 revision 或当前行。
    var trackContext=null,trackRequest=0;
    function readTracks(msg){
        var ticket=++trackRequest;
        var reply={op:'tracks',rev:msg.rev,ok:false,text:'',sequenceID:'',sequenceName:'',timecode:'',track:-1,tracks:[]};
        function fail(text){reply.text=text;send(reply);}
        try{
            cs.evalScript('sfxQuickTracksStr()',function(raw){
                if(ticket!==trackRequest)return;
                trackContext=null;
                var data;
                try{data=JSON.parse(raw);}catch(e){}
                if(!data||!data.sequenceID||!Array.isArray(data.tracks)||!data.tracks.length){
                    fail((data&&data.error)||'音轨读取失败，请刷新或重新打开 Premiere');return;
                }
                var preferred;
                try{preferred=hot.load().sfx;}catch(e){fail('无法读取插入设置，请检查设置文件');return;}
                trackContext={id:data.sequenceID,owner:data.owner};
                reply.sequenceID=data.sequenceID;
                reply.sequenceName=data.sequenceName;
                reply.timecode=data.timecode;
                reply.tracks=data.tracks;
                var index=Number.isInteger(preferred)&&preferred>=0?preferred:data.tracks.length-1;
                if(index<data.tracks.length)reply.track=index;
                else reply.text='默认音轨不存在，请重新选择音轨';
                reply.ok=true;
                send(reply);
            });
        }catch(e){fail('无法连接 Premiere，请重新打开快搜');}
    }
    function receive(msg) {
        if(msg.op==='tracks'){readTracks(msg);return;}
        if(msg.op==='favorite'||msg.op==='reveal'){rowAction(msg);return;}
        if(msg.op==='ready'){ready=true;configure();}
        if(msg.op==='status')report(msg.bad.length?'快捷键被占用，请更换 · '+msg.bad.map(function(k){return hot.actions[k];}).join('、'):'快捷键服务已就绪');
        if(msg.op==='action')openPanel(msg.action);
        if(msg.op==='wave'||msg.op==='waves')waveform(msg);
        if(msg.op==='tool'&&msg.rev===revision&&current[msg.id]&&current[msg.id].name)openPanel('finderItem',current[msg.id].name);
        if(msg.op==='query'){
            if(msg.finder&&!toolList.length){
                toolList=Object.keys(hot.actions).filter(function(k){return k!=='quick'&&k!=='finder'&&k!=='settings';})
                    .map(function(k){return {name:k,title:hot.actions[k],text:hot.actions[k].toLowerCase(),detail:'常用'};});
                toolList.unshift({name:'modelManager',title:'模型管理中心',text:'模型管理中心 模型下载 引擎',detail:'插件设置'});
                hot.notify('needTools',{});
            }
            visibleWaves([]);current=[];clearTimeout(queryTimer);
            queryTimer=setTimeout(function(){search(msg);},55);
        }
        if(msg.op==='insert'){
            var row=msg.rev===revision && current[msg.id];
            if(!row||!row.file){send({op:'result',rev:msg.rev,text:'搜索结果已变化，请重新选择'});return;}
            var target=null;
            if(msg.track!=null&&msg.track!==-1){
                if(!Number.isInteger(msg.track)||msg.track<0||typeof msg.sequenceID!=='string'||!msg.sequenceID.trim()){
                    send({op:'result',rev:msg.rev,ok:false,text:'音轨选择已失效，请刷新后重选'});return;
                }
                if(!trackContext || trackContext.id!==msg.sequenceID){
                    send({op:'result',rev:msg.rev,ok:false,text:'序列已变化，请刷新音轨'});return;
                }
                target={track:msg.track,sequenceID:msg.sequenceID,owner:trackContext.owner};
            }
            hot.insert(cs,'sfx',row.file,null,null,function(res){
                send({op:'result',rev:msg.rev,ok:!!res.ok,text:res.ok?'已插入 A'+(res.trackIndex+1)+' · '+row.title:res.error});
            },target);
        }
    }
    function start(){
        if(closed)return;
        child=cp.spawn(exe,[path.join(root,'bin','ffmpeg-win32-x64.exe')],{windowsHide:true,stdio:['pipe','pipe','ignore']});
        child.stdin.on('error',function(){});
        child.on('error',function(){report('无法启动快捷键服务');});
        child.stdout.setEncoding('utf8');
        var remainder='';
        child.stdout.on('data',function(s){
            var lines=(remainder+s).split('\n');
            remainder=lines.pop();
            lines.forEach(function(line){try{receive(JSON.parse(line));}catch(e){report('处理快捷键失败 · '+e.message);}});
        });
        child.on('close',function(){
            ready=false; child=null;visibleWaves([]);current=[];clearTimeout(queryTimer);
            if(!closed && retry++<2){restart=setTimeout(start,1200);return;}
            if(!closed)report('快捷键服务已停止，重开 Premiere 后重试');
            clean();
        });
    }
    function clean(){
        try{if(exe && fs.existsSync(exe))fs.unlinkSync(exe);if(temp)fs.rmdirSync(temp);}catch(e){}
    }
    hot.listen('toolList',function(msg){if(Array.isArray(msg.items))toolList=msg.items;});
    hot.listen('libraryStars',function(){stamp='';});
    hot.listen('keysSaved',configure);
    hot.listen('recordKey',function(m){send({op:'record',ok:!!m.active});});
    hot.listen('keyProbe',function(){report(last || '正在启动快捷键服务');});
    hot.listen('panelReady',function(){if(waiting)hot.notify('activateTool',waiting);});
    hot.listen('toolOpened',function(msg){if(waiting && waiting.id===msg.id)waiting=null;});
    hot.listen('openSearch',function(){
        if(ready)send({op:'open'});else report(last || '正在准备快捷键服务');
    });
    window.addEventListener('unload',function(){
        closed=true;visibleWaves([]);waveCache.clear();clearTimeout(restart);clearTimeout(queryTimer);
        if(child){send({op:'exit'});child.stdin.end();}else clean();
    });
    try {
        var compiler=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
        if(!fs.existsSync(compiler)){report('快搜需要 Windows .NET Framework 4.x');return;}
        temp=fs.mkdtempSync(path.join(os.tmpdir(),'vh-atelier-keys-'));
        exe=path.join(temp,'StudioSearch.exe');
        cp.execFile(compiler,['/nologo','/target:exe','/codepage:65001','/r:System.Web.Extensions.dll','/r:System.Drawing.dll',
            '/r:System.Windows.Forms.dll','/out:'+exe,path.join(root,'bg','StudioSearch.cs')],{windowsHide:true,timeout:25000},function(e){
            if(closed||e){clean();if(e)report('快捷键服务准备失败，请检查 .NET Framework 和组件权限');return;}
            start();
        });
    } catch(e){report('快捷键服务不可用 · '+e.message);}
})();
