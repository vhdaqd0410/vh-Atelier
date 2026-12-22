// MyHongguo 保持独立播放，主面板只操作可见的搜索、选集和置顶控件。
(function(){
    'use strict';
    function $(id){return document.getElementById(id);}
    if(!$('hgDesk')||!window.vhDeskMusic)return;
    var cp=require('child_process'),fs=require('fs'),os=require('os'),path=require('path');
    var root=new CSInterface().getSystemPath(SystemPath.EXTENSION);
    var helper=null, compiling=null, busy=false, current=null, task=null, query='';
    var key='vh.desktopDrama.music.v1', history=[], writable=true;
    function note(s,error){
        $('hgNote').textContent=s;
        $('hgNote').dataset.error=String(!!error);
    }
    function meter(s){$('hgMeter').textContent=s;}
    function execute(file,args,timeout){
        return new Promise(function(resolve,reject){
            cp.execFile(file,args,{windowsHide:true,timeout:timeout,encoding:'utf8',maxBuffer:1048576},function(err,out){
                if(err)return reject(Error(err.killed?'客户端响应超时，请确认窗口状态':'无法连接桌面助手，请检查 .NET Framework 4.x 和安装路径'));
                resolve(out.trim());
            });
        });
    }
    function prepare(){
        if(helper&&fs.existsSync(helper))return Promise.resolve(helper);
        if(compiling)return compiling;
        var fx=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319');
        var folder=fs.mkdtempSync(path.join(os.tmpdir(),'vh_desk_'));
        var exe=path.join(folder,'MyHongguoBridge.exe');
        var refs=['UIAutomationClient','UIAutomationTypes','WindowsBase'].map(function(n){
            return '/r:'+path.join(fx,'WPF',n+'.dll');
        });
        compiling=execute(path.join(fx,'csc.exe'),['/nologo','/target:exe','/codepage:65001',
            '/r:System.Web.Extensions.dll','/r:Microsoft.CSharp.dll'].concat(refs,['/out:'+exe,path.join(root,'bg','MyHongguo.cs')]),25000)
            .then(function(){helper=exe;compiling=null;return exe;},function(e){compiling=null;throw e;});
        return compiling;
    }
    async function command(action,name,ep){
        var exe=await prepare();
        var raw=await execute(exe,[action,query,name||'',String(ep||0)],26000);
        var result=JSON.parse(raw);
        if(!result.ok)throw Error(result.error||'请检查 MyHongguo 窗口');
        return result;
    }
    function button(parent,title,fn){
        var b=document.createElement('button');
        b.textContent=title;b.onclick=fn;parent.appendChild(b);
    }
    function actions(){
        var ep=Number($('hgEpisode').value);
        $('hgEpisode').disabled=$('hgOnce').disabled=$('hgLoop').disabled=busy;
        $('hgGo').disabled=$('hgReload').disabled=$('hgSync').disabled=$('hgLaunch').disabled=$('hgPin').disabled=busy;
        $('hgPlay').disabled=busy||!current||!Number.isInteger(ep)||ep<1||ep>current.count;
        $('hgPrev').disabled=$('hgPlay').disabled||ep===1;
        $('hgNext').disabled=$('hgPlay').disabled||ep===current.count;
        $('hgStop').hidden=$('hgLive').hidden=!task;
        $('hgOnce').hidden=$('hgLoop').hidden=!!task;
        $('hgMeter').dataset.active=String(!!task);
    }
    function syncSeries(r){
        current=r;
        $('hgMatches').textContent='';
        $('hgTitle').textContent=r.title;
        $('hgCount').textContent='共 '+r.count+' 集';
        $('hgNow').hidden=false;
        $('hgEpisode').max=String(r.count);
        $('hgEpisode').value=r.episode||1;
        $('hgSaveAs').value=r.title;
        $('hgTag').value=r.episode||'';
        draw(r.title);
        note('选集后点播放，画面在 MyHongguo 窗口显示。');
    }
    async function run(action,name,ep){
        if(busy)return;
        if(action==='search'||action==='results'){
            query=$('hgSearch').value.trim();
            if(!query){$('hgSearch').focus();note('先输入短剧名');return;}
            $('hgMatches').textContent='';
            $('hgNow').hidden=true;current=null;
        }
        if(action!=='pin'&&action!=='launch')stop();
        busy=true;actions();note('正在连接 MyHongguo…');
        try{
            var r=await command(action,name,ep);
            if(action==='launch')note('已打开 MyHongguo，可在这里搜剧，或点同步当前剧。');
            else if(action==='pin')note('已切换客户端置顶状态。');
            else if(action==='search'||action==='results'){
                note('客户端返回 '+r.names.length+' 个剧名，点选后即可选集。');
                r.names.forEach(function(n){button($('hgMatches'),n,function(){run('choose',n);});});
            }else if(action==='play'){
                $('hgEpisode').value=ep;
                $('hgSaveAs').value=name;
                $('hgTag').value=ep;
                note('第 '+ep+' 集 · '+(r.confirmed?'已选中，请在客户端确认画面和声音':'已发送播放请求，请确认客户端集数'));
            }else syncSeries(r);
        }catch(e){note(e.message,true);}
        finally{busy=false;actions();}
    }
    function play(delta){
        if(!current)return;
        var ep=Number($('hgEpisode').value)+delta;
        if(Number.isInteger(ep)&&ep>=1&&ep<=current.count)run('play',current.title,ep);
    }

    // 独立保存每部剧的歌曲和命中集数，不改网页扒歌与本地视频的缓存。
    function stash(title,ep,matches){
        var group=history.find(function(g){return g.title===title;});
        if(!group)group={title:title,songs:[]};
        var n=0,seen={};
        matches.forEach(function(hit){
            var s=hit.song||{},id=String(s.id||'');
            if(!/^\d+$/.test(id)||!s.name||seen[id])return;
            seen[id]=true;
            var item=group.songs.find(function(x){return String(x.id)===id;});
            if(!item){
                item={id:id,name:s.name,artist:(s.artists||[]).map(function(a){return a.name;}).join(', '),
                    album:(s.album||{}).name||'',episodes:[],count:0};
                group.songs.push(item);n++;
            }
            item.count++;
            if(ep&&item.episodes.indexOf(ep)===-1)item.episodes.push(ep);
        });
        if(!group.songs.length)return 0;
        history=history.filter(function(g){return g!==group;});history.unshift(group);
        if(writable){
            try{localStorage.setItem(key,JSON.stringify(history));}
            catch(e){writable=false;}
        }
        draw(title);
        // 更新歌曲页，但连续识别期间留在追剧页。
        show(group,true);
        return n;
    }
    function show(group,background){
        if(!group)return;
        if(!background)stop();
        var songs=group.songs.map(function(s){
            var eps=s.episodes.slice().sort(function(a,b){return a-b;});
            return Object.assign({},s,{album:(eps.length?'第 '+eps.join('、')+' 集 · ':'')+(s.album||group.title)});
        });
        window.vhDeskMusic.show(group.title,songs,background);
    }
    function draw(title){
        var select=$('hgArchive'),recent=$('hgRecent');
        select.textContent='';recent.textContent='';
        history.forEach(function(g,i){
            var op=document.createElement('option');
            op.textContent=g.title+' · '+g.songs.length+' 首';op.value=String(i);
            select.appendChild(op);
            if(g.title===title)select.value=String(i);
        });
        var g=history[select.selectedIndex];
        select.hidden=!g;$('hgSongs').disabled=!g;
        $('hgTotal').textContent=(writable?'':'未写入磁盘 · ')+(g?history.length+' 部剧':'暂无记录');
        if(!g)return;
        g.songs.forEach(function(s){
            button(recent,s.name+' · '+s.artist+(s.episodes.length?'　集数 '+s.episodes.join('、'):'')+'　×'+s.count,
                function(){show(g);});
        });
    }
    function stop(message){
        if(!task)return;
        var ended=task;task=null;clearTimeout(ended.timer);clearTimeout(ended.deadline);
        if(ended.listening)window.vhDeskMusic.stop();
        meter(message||'已停止 · 本次新增 '+ended.found+' 首');actions();
    }
    function start(loop){
        if(task||busy)return;
        var job=task={found:0,round:0};
        job.deadline=setTimeout(function(){if(task===job)stop('已到 10 分钟，识曲已停止');},600000);
        actions();
        function listen(){
            if(task!==job)return;
            var title=$('hgSaveAs').value.trim()||'未标记剧名',ep=Number($('hgTag').value);
            if($('hgTag').validity.badInput||!Number.isInteger(ep)||($('hgTag').value&&ep<1)||ep>9999){stop('请检查记录集数');return;}
            job.round++;job.listening=true;
            meter('第 '+job.round+' 轮 · 正在采集系统声音并识别，已新增 '+job.found+' 首');
            try{
                window.vhDeskMusic.listen(function(err,hits){
                    if(task!==job)return;
                    job.listening=false;
                    if(err){stop(err);return;}
                    var added=0;
                    try{if(hits.length)added=stash(title,ep,hits);}
                    catch(e){stop('无法整理识曲结果，请检查服务并重试');return;}
                    job.found+=added;
                    var msg=hits.length?'本轮新增 '+added+' 首，已合并重复歌曲':'未识别到歌曲';
                    if(!loop){stop(msg);return;}
                    meter(msg+' · 准备下一轮');
                    job.timer=setTimeout(listen,750);
                });
            }catch(e){stop(e.message);}
        }
        listen();
    }
    $('hgSearch').onkeydown=function(e){if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229)run('search');};
    $('hgGo').onclick=function(){run('search');};
    $('hgReload').onclick=function(){run('results');};
    $('hgSync').onclick=function(){run('read');};
    $('hgPin').onclick=function(){run('pin');};
    $('hgLaunch').onclick=function(){run('launch');};
    $('hgPlay').onclick=function(){play(0);};
    $('hgEpisode').oninput=actions;
    $('hgEpisode').onkeydown=function(e){if(e.key==='Enter')play(0);};
    $('hgPrev').onclick=function(){play(-1);};
    $('hgNext').onclick=function(){play(1);};
    $('hgOnce').onclick=function(){start(false);};
    $('hgLoop').onclick=function(){start(true);};
    $('hgStop').onclick=function(){stop();};
    $('hgSongs').onclick=function(){show(history[$('hgArchive').selectedIndex]);};
    $('hgArchive').onchange=function(){draw(history[this.selectedIndex].title);};
    document.addEventListener('vh:panelchange',function(e){if(e.detail!=='bgm')stop();});
    document.addEventListener('visibilitychange',function(){if(document.hidden)stop();});
    window.addEventListener('unload',function(){
        stop();
        if(helper)try{fs.unlinkSync(helper);fs.rmdirSync(path.dirname(helper));}catch(e){}
    });
    try{
        var data=JSON.parse(localStorage.getItem(key)||'[]');
        if(!Array.isArray(data)||data.some(function(g){return !g||typeof g.title!=='string'||!Array.isArray(g.songs)||
            g.songs.some(function(s){return !s||!/^\d+$/.test(s.id)||!Array.isArray(s.episodes)||!Number.isInteger(s.count);});}))throw Error();
        history=data;
    }catch(e){writable=false;note('本地历史不可读，已保护原记录。新结果只在本次打开期间保留。',true);}
    window.vhHongguo={stop:stop,open:function(){window.__vhDramaView('desktop');run('launch');}};
    draw();actions();window.__vhDramaView('desktop');
})();
