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
        try {fav=new Set(JSON.parse(fs.readFileSync(favorites,'utf8')));} catch(e){}
        cache=data.files.filter(function(f){return f.fullPath && f.name;}).map(function(f){
            return {title:f.name,detail:path.basename(f.dir||data.root),file:f.fullPath,
                favorite:fav.has(f.fullPath),text:(f.name+' '+path.relative(data.root,f.fullPath)).toLowerCase()};
        });
        cache.sort(function(a,b){return Number(b.favorite)-Number(a.favorite);});
        stamp=sig;
    }
    function search(msg){
        var rows=[], text='先在音效库选择目录并扫描';
        try {
            readIndex();
            var words=msg.q.toLowerCase().trim().split(/\s+/);
            var total=0;
            cache.forEach(function(item){
                if(!words.every(function(word){return item.text.indexOf(word)!==-1;}))return;
                total++;
                if(rows.length<150) rows.push({id:rows.length,file:item.file,title:(item.favorite?'★  ':'')+item.title,detail:item.detail});
            });
            if(cache.length) text=total ? (total>150?'前 150 / ':'')+total+' 项    Ctrl + Enter 连续插入    Shift + 空格 分词' : '没有匹配的音效，可用文件名或目录名搜索';
        } catch(e) { if(e.code!=='ENOENT')text='音效索引暂不可读，请稍后重试或重新扫描'; }
        revision=msg.rev; current=rows;
        send({op:'rows',rev:msg.rev,rows:rows,text:text});
    }
    function send(msg) {
        if(ready && child && child.stdin.writable)child.stdin.write(JSON.stringify(msg)+'\n');
    }
    function configure(){
        if(!ready){report('快捷键服务未启动，请重开 Premiere');return;}
        var keys=[];
        try {
            var saved=hot.load().keys;
            Object.keys(hot.actions).forEach(function(action){
                var key=hot.binding(saved[action]);
                if(key)keys.push({action:action,mods:key.mods,vk:key.vk});
            });
            send({op:'configure',keys:keys});
            report(keys.length?'正在等待 Premiere 前台激活':'快捷键已关闭');
        } catch(e){ report('读取设置失败，未改动原设置'); }
    }
    var waiting=null;
    function openPanel(action){
        if(!Object.prototype.hasOwnProperty.call(hot.actions,action))return;
        waiting={action:action,id:String(Date.now())};
        cs.requestOpenExtension('com.vh.atelier.panel','');
        hot.notify('activateTool',waiting);
        var original=waiting;
        setTimeout(function(){if(waiting===original)waiting=null;},12000);
    }
    function receive(msg) {
        if(msg.op==='ready'){ready=true;configure();}
        if(msg.op==='status')report(msg.bad.length?'快捷键被占用，请更换 · '+msg.bad.map(function(k){return hot.actions[k];}).join('、'):'快捷键服务已就绪');
        if(msg.op==='action')openPanel(msg.action);
        if(msg.op==='query'){
            current=[]; clearTimeout(queryTimer);
            queryTimer=setTimeout(function(){search(msg);},55);
        }
        if(msg.op==='insert'){
            var row=msg.rev===revision && current[msg.id];
            if(!row){send({op:'result',rev:msg.rev,text:'搜索结果已变化，请重新选择'});return;}
            hot.insert(cs,'sfx',row.file,null,null,function(res){
                send({op:'result',rev:msg.rev,ok:!!res.ok,text:res.ok?'已插入 A'+(res.trackIndex+1)+' · '+row.title:res.error});
            });
        }
    }
    function start(){
        if(closed)return;
        child=cp.spawn(exe,[],{windowsHide:true,stdio:['pipe','pipe','ignore']});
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
            ready=false; child=null;
            if(!closed && retry++<2){restart=setTimeout(start,1200);return;}
            if(!closed)report('快捷键服务已停止，重开 Premiere 后重试');
            clean();
        });
    }
    function clean(){
        try{if(exe && fs.existsSync(exe))fs.unlinkSync(exe);if(temp)fs.rmdirSync(temp);}catch(e){}
    }
    hot.listen('keysSaved',configure);
    hot.listen('recordKey',function(m){send({op:'record',ok:!!m.active});});
    hot.listen('keyProbe',function(){report(last || '正在启动快捷键服务');});
    hot.listen('panelReady',function(){if(waiting)hot.notify('activateTool',waiting);});
    hot.listen('toolOpened',function(msg){if(waiting && waiting.id===msg.id)waiting=null;});
    hot.listen('openSearch',function(){
        if(ready)send({op:'open'});else report(last || '正在准备快捷键服务');
    });
    window.addEventListener('unload',function(){
        closed=true;clearTimeout(restart);clearTimeout(queryTimer);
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
