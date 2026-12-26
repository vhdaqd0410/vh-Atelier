// 本集用声 · 只在用户查看时读取时间线，不持久化工程中的媒体路径或音频。
(function () {
    'use strict';
    window.VHEpisodeSounds=function (ui) {
        const {$,host,add,button,blank,run,jump,go,fmt,contextNow,saveText}=ui;
        const path=require('path'), list=$('edSoundList'), input=$('edSoundQuery'), scope=$('edSoundScope');
        const share=$('edSoundExport'), count=$('edSoundCount');
        const preview=window.VHEpisodePreview({...ui,list});
        function icon(parent,data,cls) {
            const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
            const pathNode=document.createElementNS(svg.namespaceURI,'path');
            svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
            svg.setAttribute('class',cls);pathNode.setAttribute('d',data);svg.appendChild(pathNode);parent.appendChild(svg);
        }
        function suspend() {
            preview.suspend();
        }
        const audio=/\.(wav|wave|mp3|mp2|aac|m4a|m4b|ogg|opus|flac|aiff?|aifc|bwf|wma|ac3|caf|mka|au)$/i;
        let token=0, rows=[], filtered=[], limit=60, unread=0, loaded=false, ready=false;
        const norm=file=>path.normalize(file).replace(/\\/g,'/').toLowerCase();
        function roots() {
            const folders=[];
            for (const entry of [['musiclib','mllibDir','音乐库'],['sfx','sfxDir','音效库']]) {
                try {
                    const folder=localStorage.getItem(entry[1]);
                    if(folder && path.isAbsolute(folder)) folders.push({
                        name:entry[0],label:entry[2],prefix:norm(folder).replace(/\/+$/,'')+'/'
                    });
                } catch (_) {}
            }
            return folders.sort((a,b)=>b.prefix.length-a.prefix.length);
        }
        function reset() {
            ++token;preview.reset();
            rows=[];filtered=[];limit=60;unread=0;loaded=ready=false;
            input.value='';scope.value='audio';list.textContent='';count.textContent='';share.disabled=true;
        }
        function details(row) {
            return 'A'+(row.track+1)+(row.trackName?' · '+row.trackName:'')+
                (row.disabled?' · 已禁用':'')+(row.muted?' · 轨道静音':'');
        }
        async function find(row) {
            const stamp=token;
            await contextNow();
            if (stamp!==token) return;
            const inputId=row.lib.name==='sfx'?'sfxSearch':'mllibSearch';
            go(row.lib.name);
            $(inputId).dispatchEvent(new CustomEvent('vh:libraryFind',{detail:row.file}));
        }
        function draw() {
            if (!ready) return;
            preview.reset();
            const top=limit>60?list.scrollTop:0;
            list.textContent='';
            const parts=input.value.toLowerCase().trim().split(/\s+/);
            filtered=rows.filter(row=>
                (scope.value==='all' || (scope.value==='audio'?row.audio:row.lib?.name===scope.value)) &&
                parts.every(text=>row.key.includes(text)));
            const files=new Set(filtered.map(row=>row.normal));
            count.textContent=filtered.length+' 处 · '+files.size+' 个源文件'+(unread?' · '+unread+' 处无路径或时间':'');
            share.disabled=!filtered.length;
            if(!filtered.length) {
                blank(list,rows.length?'没有匹配的声音':'没有可列出的声音片段',
                    rows.length?'试试「全部音轨」查看视频原声，或清空搜索。':'这里只列出当前序列音轨中有源文件的片段，无法展开嵌套序列。');
            }
            for (const row of filtered.slice(0,limit)) {
                const line=add(list,'article','','ed-audio-row');
                const play=button(line,'','ed-audio-play',()=>preview.play(view));
                play.title='试听源片段';play.setAttribute('aria-label','试听 '+row.name);
                play.setAttribute('aria-pressed','false');
                icon(play,'M8 5.5v13l11-6.5z','ed-play-icon');
                icon(play,'M6.5 6.5h11v11h-11z','ed-stop-icon');
                const pick=button(line,'','ed-audio-locate',async()=>{
                    await jump(row.start,row);
                    list.querySelector('[aria-current]')?.removeAttribute('aria-current');
                    pick.setAttribute('aria-current','true');
                });
                pick.title='定位 '+fmt(row.start)+' 至 '+fmt(row.end)+'\n'+row.file;
                pick.setAttribute('aria-label','定位到 '+fmt(row.start)+' '+row.name);
                add(pick,'strong',row.name);
                const meta=add(line,'div','','ed-audio-meta');
                add(meta,'time',fmt(row.start),'ed-time');
                const label=details(row)+(row.reversed?' · 倒放':'')+(row.speed&&row.speed!==1?' · '+row.speed+'×':'');
                add(meta,'small',label,row.disabled||row.muted?'ed-alert':'').title=label;
                const duration=(row.end-row.start).toFixed(2)+' s';
                const clock=add(meta,'span',duration,'ed-duration');
                const tools=add(line,'div','','ed-audio-tools');
                if (row.lib) {
                    button(tools,row.lib.label+' ↗','ed-audio-lib',()=>find(row)).title='按完整路径到'+row.lib.label+'查找，不改动源文件';
                }
                const reveal=button(tools,'','ed-audio-folder',()=>preview.reveal(row));
                reveal.setAttribute('aria-label','在资源管理器中选中 '+row.name);
                reveal.title='在资源管理器中打开并选中源文件';
                icon(reveal,'M3 7V5a1 1 0 0 1 1-1h6l2 2h8a1 1 0 0 1 1 1v2M3 7v11.5a1 1 0 0 0 1 1h15l3-10H6l-2.5 9','ed-folder-icon');
                const wave=add(line,'button','','ed-audio-wave');wave.type='button';
                wave.title='点击波形从此处试听原声，时间线播放头不动';
                wave.setAttribute('aria-label','从波形位置试听 '+row.name);wave.dataset.state='loading';
                const canvas=add(wave,'canvas','');canvas.width=1152;canvas.height=72;
                const progress=add(wave,'span','','ed-wave-progress');
                const caption=add(wave,'span','读取波形…','ed-wave-label');
                const view={row,line,play,wave,canvas,progress,clock,duration,label:caption};
                preview.attach(view);
            }
            if(filtered.length>limit)button(list,'再显示 '+Math.min(60,filtered.length-limit)+' 处','ed-more',()=>{limit+=60;draw();});
            list.scrollTop=top;
        }
        async function read(ctx) {
            if (!ctx || loaded) return;
            const stamp=++token, folders=roots(), data=[];
            loaded=true;let cursor=null;
            try {
                do {
                    count.textContent='已读取 '+data.length+' 处…';
                    const payload=JSON.stringify({id:ctx.id,project:ctx.project,cursor});
                    const batch=await host('vhEpisodeSounds('+JSON.stringify(payload)+')');
                    if (stamp!==token) return;
                    if (!Array.isArray(batch.items)) throw Error('请重新打开 PR 后再读取音轨');
                    unread+=batch.skipped||0;
                    for (const item of batch.items) {
                        item.normal=norm(item.file);item.name=path.basename(item.file);
                        item.audio=audio.test(item.file);
                        item.lib=item.audio && folders.find(folder=>item.normal.startsWith(folder.prefix));
                        item.key=(item.normal+' '+details(item)).toLowerCase();
                        data.push(item);
                    }
                    cursor=batch.next;
                } while(cursor);
                rows=data.sort((a,b)=>a.start-b.start||a.track-b.track);
                ready=true;draw();
            } catch(e) {
                if (stamp!==token) return;
                loaded=false;count.textContent='读取中断';
                list.textContent='';blank(list,'用声清单暂不可用',e.message);
            }
        }
        function filter() {limit=60;draw();}
        input.addEventListener('input',filter);
        scope.addEventListener('change',filter);
        share.onclick=()=>run(async()=>{
            const stamp=token, now=await contextNow();
            if (stamp!==token || !filtered.length) return;
            const lines=[now.name+' · 用声清单','时间相对序列起点，按片段开始位置排列。','开始\t结束\t音轨\t文件名'];
            for (const item of filtered) {
                const cells=[fmt(item.start),fmt(item.end),details(item),item.name];
                lines.push(cells.map(value=>value.replace(/[\t\r\n]+/g,' ')).join('\t'));
            }
            saveText('用声清单',lines);
        });
        return {reset,read,suspend};
    };
})();
