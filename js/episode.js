// 本集 · 时间线旁的台词定位与本机批注，两个版本共用。
(function () {
    'use strict';
    const $ = id => document.getElementById(id);
    const trigger=$('epOpen'), kit=window.VHEpisodeKit;
    if (!trigger || !kit || typeof require !== 'function' || !window.CSInterface) return;
    const fs=require('fs'), path=require('path'), cs=new CSInterface();
    const root=cs.getSystemPath(SystemPath.EXTENSION), major=String((cs.getHostEnvironment?.()||{}).appVersion||'').match(/^\d{1,3}/);
    const store=kit.store(path.join(root,'collect',major?'PPRO-'+major[0]:'','episodes'));
    const desk=document.createElement('section');
    desk.id='epDesk'; desk.hidden=true;
    desk.setAttribute('role','dialog');desk.setAttribute('aria-label','本集工作记录');desk.setAttribute('aria-modal','true');
    desk.innerHTML=`
    <header class="ed-top">
        <button id="edClose" title="返回面板 · Esc" aria-label="返回面板"><svg viewBox="0 0 24 24"><path d="M20 12H4m7-7-7 7 7 7"/></svg></button>
        <div class="ed-heading"><strong id="edTitle">本集</strong><small id="edProject">正在读取活动序列</small></div>
        <time id="edClock" title="播放头距离序列起点的时间">--:--</time>
        <button id="edPlaces" aria-expanded="false" aria-controls="edLocation" title="记住剪辑点和素材目录">续剪</button>
        <button id="edReload" title="重新读取工程、序列和字幕" aria-label="刷新本集"><svg viewBox="0 0 24 24"><path d="M20 5v5h-5M4 19v-5h5M4.5 9a8 8 0 0 1 14.9-1L20 10m0 5a8 8 0 0 1-15 1l-1-2"/></svg></button>
    </header>
    <div id="edLocation" hidden>
        <div>
            <strong>剪辑点</strong>
            <button id="edResume" hidden title="跳到已记住的位置"></button>
            <button id="edRemember">记住播放头</button>
            <button id="edForget" hidden>清除</button>
        </div>
        <div>
            <strong>素材目录</strong>
            <button id="edAsset" hidden></button>
            <button id="edUseMedia" hidden>用在看目录</button>
            <button id="edPickMedia">选目录</button>
            <button id="edDropMedia" title="保留磁盘上的文件和目录" hidden>解除</button>
        </div>
    </div>
    <div class="ed-script">
        <svg viewBox="0 0 24 24"><path d="M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1zM12 6v14"/></svg>
        <button id="edScript" title="打开剧本">打开剧本库</button>
        <button id="edBind" title="记住正在阅读的剧本与章节">关联在读</button>
        <button id="edChoose" title="选择本地 DOCM、DOCX 或 PDF">选剧本</button>
        <button id="edUnlink" title="仅解除关联，保留源文件" hidden>解除</button>
    </div>
    <div class="ed-pages">
        <button id="edCuesTab" aria-pressed="true">定位台词</button>
        <button id="edSoundsTab" aria-pressed="false">本集用声</button>
        <button id="edNotesTab" aria-pressed="false">审片批注 <span id="edPending"></span></button>
    </div>
    <div class="ed-layout">
      <section class="ed-audio">
        <div class="ed-search">
            <svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="m15.5 15.5 5 5"/></svg>
            <input id="edSoundQuery" type="search" placeholder="搜文件名、目录或 A3" aria-label="搜索本集用声" maxlength="200">
            <select id="edSoundScope" aria-label="声音来源">
                <option value="audio">独立音频</option><option value="all">全部音轨</option>
                <option value="sfx">音效库</option><option value="musiclib">音乐库</option>
            </select>
        </div>
        <div class="ed-source">
            <span id="edSoundCount" role="status"></span>
            <button id="edSoundExport" title="仅导出筛选结果，省略文件路径" disabled>导出用声清单</button>
        </div>
        <div id="edSoundList" class="ed-rows" aria-label="本集用声"></div>
      </section>
      <section class="ed-left">
        <div class="ed-search">
            <svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="m15.5 15.5 5 5"/></svg>
            <input id="edQuery" type="text" placeholder="搜中英文台词，回车定位" aria-label="搜索本集台词" maxlength="300" autocomplete="off">
            <button id="edClear" aria-label="清空搜索" hidden>×</button>
        </div>
        <div class="ed-source">
            <span id="edSource"></span>
            <button id="edIssues" hidden aria-pressed="false">时间异常</button>
            <button id="edLive" hidden>用识别结果</button>
            <button id="edPick">选 SRT</button>
        </div>
        <div id="edMatches" class="ed-rows" aria-label="台词匹配结果"></div>
      </section>
      <section class="ed-right">
        <div class="ed-note-head">
            <strong>审片批注</strong>
            <select id="edFilter" aria-label="筛选批注"><option value="all">全部</option><option value="open">待修改</option><option value="review">待复核</option><option value="done">已完成</option></select>
            <button id="edShare" title="另存为本地 TXT 清单">导出清单</button>
        </div>
        <div class="ed-compose">
            <textarea id="edDraft" rows="2" maxlength="800" aria-label="修改意见" placeholder="记下要改的地方…"></textarea>
            <div><span id="edTarget">Ctrl + Enter 保存</span><button id="edCancel" hidden>取消</button><button id="edSave">记在播放头</button></div>
        </div>
        <div id="edNotes" class="ed-rows" aria-label="本集审片清单"></div>
      </section>
    </div>
    <div id="edStatus" role="status"></div>
    <nav class="ed-links" aria-label="继续剪辑">
        <button data-next="media">素材</button><button data-next="subtitle">字幕</button><button data-next="clone">配音</button>
        <button data-next="sfx">音效</button><button data-next="musiclib">音乐</button><button data-next="export">交付 ↗</button>
    </nav>`;
    desk.querySelectorAll('button').forEach(b=>b.type='button');
    document.body.appendChild(desk);
    let ctx=null, doc=null, gen=0, cues=[], results=[], selected=-1, limit=50, warningOnly=false, pending=null;
    let previous=null, source='', sourceError='', composing=false, timer=0, busy=false, deleting='', contextLoading=false;
    const drafts=new Map();
    const states={open:'待修改',review:'待复核',done:'已完成'};
    const key=c=>c ? JSON.stringify([c.project,c.id]) : '';
    const fmt=value=>{
        if (!Number.isFinite(value)) return '--:--';
        const text=window.__vhUtils.formatTime(value).replace(',','.');
        return text.startsWith('00:')?text.slice(3):text;
    };
    function status(text,bad) {
        $('edStatus').textContent=text; $('edStatus').classList.toggle('bad',!!bad);
    }
    function add(parent,tag,text,cls) {
        const el=document.createElement(tag);
        el.className=cls||'';el.textContent=text;parent.appendChild(el);return el;
    }
    function button(parent,text,cls,fn) {
        const node=add(parent,'button',text,cls);node.type='button';
        node.addEventListener('click',()=>run(fn));return node;
    }
    async function run(action) {
        const stamp=gen;
        try {await action();} catch(e) {if (stamp===gen && !desk.hidden) status(e.message||'操作失败，请重试',true);}
    }
    function host(code) {
        return new Promise((resolve,reject)=>{
            const timeout=setTimeout(()=>reject(Error('PR 暂未响应，请稍后刷新')),8000);
            try {
                cs.evalScript(code,raw=>{
                    clearTimeout(timeout);
                    try {
                        const value=JSON.parse(raw);
                        if(!value||value.error) throw Error(value?.error||'请先打开序列');
                        resolve(value);
                    } catch (e) {reject(Error(raw && raw[0]==='{'?e.message:'请先打开工程和序列，更新后请重启 PR'));}
                });
            } catch (e) {clearTimeout(timeout);reject(e);}
        });
    }
    const sound=window.VHEpisodeSounds?.({$,host,add,button,blank,run,jump,go,fmt,contextNow,saveText});
    $('edSoundsTab').hidden=!sound;
    function tab(notes,sounds=false) {
        desk.dataset.page=notes?'notes':'cues';
        $('edNotesTab').setAttribute('aria-pressed',String(notes));
        desk.dataset.content=sounds?'sounds':'cues';
        $('edCuesTab').setAttribute('aria-pressed',String(!notes&&!sounds));
        $('edSoundsTab').setAttribute('aria-pressed',String(sounds));
    }
    function keepDraft() {
        if(!ctx) return;
        const text=$('edDraft').value;
        if (text || pending) drafts.set(key(ctx),{text,pending});
        else drafts.delete(key(ctx));
    }
    function compose(item,text) {
        pending=item;
        $('edDraft').value=text || '';
        $('edTarget').textContent=item?fmt(item.sec):'Ctrl + Enter 保存';
        $('edSave').textContent=item?(item.id?'保存修改':'保存批注'):'记在播放头';
        $('edCancel').hidden=!item;
    }
    function close(restoreFocus=true) {
        keepDraft();++gen;contextLoading=false;desk.hidden=true;document.body.classList.remove('vh-episode-open');composing=false;ctx=null;doc=null;cues=[];results=[];
        sound?.reset();clearTimeout(timer);$('edMatches').textContent='';$('edNotes').textContent='';
        $('edQuery').value='';$('edDraft').value='';
        if(restoreFocus && previous && previous.isConnected) previous.focus({preventScroll:true});
    }
    function blank(parent,title,hint) {
        const empty=add(parent,'div','','ed-empty');
        add(empty,'strong',title);add(empty,'span',hint);return empty;
    }
    function reading() {return window.__vhScript?.getReadingScript?.();}
    function label(r) {return path.basename(r.path)+(r.ep==null?'':' · 第 '+r.ep+' 集');}
    function places(on) {
        $('edLocation').hidden=!on;
        $('edPlaces').setAttribute('aria-expanded',String(on));
    }
    function drawScript() {
        const media=doc?.media, dir=window.__vhEpisodeMedia?.current();
        const resume=doc?.resume, hasTime=Number.isFinite(resume);
        $('edPlaces').classList.toggle('ed-linked',hasTime||!!media);
        $('edPlaces').title=hasTime?'回到 '+fmt(resume)+' · 管理本集素材目录':'记住剪辑点和素材目录';
        $('edResume').hidden=$('edForget').hidden=!hasTime;
        $('edResume').textContent=hasTime?'回到 '+fmt(resume):'';
        $('edRemember').textContent=hasTime?'更新位置':'记住播放头';
        $('edAsset').hidden=$('edDropMedia').hidden=!media;
        $('edAsset').title=media || '';
        $('edAsset').textContent=media?(path.basename(media)||media)+' ↗':'';
        $('edPickMedia').textContent=media?'换目录':'选目录';
        $('edUseMedia').hidden=!dir || dir===media;
        $('edUseMedia').title=dir?'关联素材面板中当前的目录 '+dir:'';
        const link=desk.querySelector('[data-next="media"]');
        link.title=media?'打开本集素材 '+media:'打开素材面板';
        const data=doc?.script, current=reading();
        $('edScript').textContent=data?label(data):'打开剧本库';
        $('edScript').title=data?data.path:'从剧本库选择正在阅读的章节';
        $('edBind').hidden=!current?.path || (data?.path===current.path && data?.ep===current.ep && (data.line??null)===(current.line??null));
        $('edBind').title=current?.path?'关联 '+label(current):'请先打开剧本';
        $('edUnlink').hidden=!data;
    }
    async function contextNow() {
        const stamp=gen, fresh=await host('vhEpisodeContext()');
        if (!ctx || stamp!==gen || key(ctx)!==key(fresh)) throw Error('序列已切换，请刷新本集');
        return fresh;
    }
    async function change(update) {
        if (busy) throw Error('正在保存，请稍后重试');
        if (!doc || !ctx?.project) throw Error('请先保存工程并刷新本集');
        busy=true;
        try {
            const fresh=await contextNow();
            const next=JSON.parse(JSON.stringify(doc));
            update(next,fresh);
            store.save(fresh,next);doc=next;
            drawNotes();drawScript();
        } finally {busy=false;}
    }
    async function jump(sec,clip) {
        if (!ctx) return;
        const stamp=gen;
        const target={project:ctx.project,id:ctx.id,sec};
        if (clip) target.sound={track:clip.track,index:clip.index,node:clip.node,file:clip.file,end:clip.end};
        const res=await host('vhEpisodeJump('+JSON.stringify(JSON.stringify(target))+')');
        if (gen!==stamp) return;
        $('edClock').textContent=fmt(res.sec);
        status('已定位到 '+fmt(res.sec)+' · 相对序列起点');
    }
    function drawNotes() {
        const box=$('edNotes'),notes=(doc?.notes||[]).slice().sort((a,b)=>a.sec-b.sec);
        box.textContent='';
        const remaining=notes.filter(n=>n.status!=='done').length;
        $('edPending').textContent=remaining?String(remaining):'';
        $('edShare').disabled=!notes.length;
        const visible=notes.filter(n=>$('edFilter').value==='all'||n.status===$('edFilter').value);
        if (!visible.length) {
            blank(box,notes.length?'当前筛选没有批注':'还没有批注',notes.length?'切到“全部”查看其他状态。':'在播放头记一条，或点台词右边的 + 绑定到那一句。');
        }
        visible.forEach(n=>{
            const item=add(box,'article','','ed-note');
            item.dataset.state=n.status;
            const header=add(item,'header','');
            button(header,fmt(n.sec),'ed-time',()=>jump(n.sec)).title='跳到这个剪辑点';
            const next={open:'review',review:'done',done:'open'}[n.status];
            button(header,states[n.status],'ed-progress',async()=>{
                await change(record=>{record.notes.find(row=>row.id===n.id).status=next;});
                status('已标为'+states[next]);
            }).title='标为'+states[next];
            add(item,'p',n.text);
            const actions=add(item,'div','','ed-actions');
            button(actions,'编辑','',()=>{
                if ($('edDraft').value.trim()) throw Error('请先保存或清空正在输入的批注');
                compose({sec:n.sec,id:n.id},n.text);$('edDraft').focus();
            });
            button(actions,deleting===n.id?'确认删除':'删除',deleting===n.id?'ed-danger':'',async()=>{
                if(deleting!==n.id) {deleting=n.id;drawNotes();return;}
                await change(record=>{record.notes=record.notes.filter(row=>row.id!==n.id);});
                if(pending?.id===n.id) compose(null);
                deleting='';status('已删除本条批注');
            });
            if(deleting===n.id) button(actions,'取消','',()=>{deleting='';drawNotes();});
        });
    }
    async function saveNote() {
        const draft=$('edDraft').value.trim(), ref=pending;
        if(!draft) throw Error('先写下要修改的内容');
        const id=ref?.id || require('crypto').randomBytes(8).toString('hex');
        let sec;
        await change((r,fresh)=>{
            sec=ref?ref.sec:fresh.sec;
            if(!Number.isFinite(sec)||sec<0) throw Error('无法读取播放头');
            const index=r.notes.findIndex(n=>n.id===id);
            if (ref?.id && index<0) throw Error('批注已变化，请刷新');
            if(index>=0) r.notes[index].text=draft;
            else r.notes.push({id,sec,text:draft,status:'open'});
        });
        if ($('edDraft').value.trim()===draft && pending===ref) compose(null);
        keepDraft();$('edFilter').value='all';drawNotes();status('已保存 · '+fmt(sec));
    }
    function exportNotes() {
        if (!doc?.notes.length) return;
        const list=[path.basename(ctx.project)+' · '+ctx.name,'时间相对序列起点',''];
        doc.notes.slice().sort((a,b)=>a.sec-b.sec).forEach(n=>list.push(fmt(n.sec)+'   '+states[n.status]+'   '+n.text.replace(/[\r\n]+/g,' ')));
        saveText('审片批注',list);
    }
    function saveText(title,list) {
        const filenameHint=ctx.name.replace(/[\\/:*?"<>|]/g,'_')+'-'+title+'.txt';
        const chosen=window.cep.fs.showSaveDialogEx('另存本集'+title,'',['txt'],filenameHint,'','保存','文件名');
        if (!chosen?.data) return;
        let filename=String(chosen.data);
        if (!/\.txt$/i.test(filename)) filename+='.txt';
        try { fs.writeFileSync(filename,'\uFEFF'+list.join('\r\n'),{flag:'wx',encoding:'utf8'}); }
        catch (e) {throw Error(e.code==='EEXIST'?'同名清单已存在，请换一个文件名':'清单保存失败，请检查目录和文件名');}
        status('已另存 '+path.basename(filename));
    }
    function renderCues() {
        const box=$('edMatches'),q=$('edQuery').value;
        box.textContent='';
        $('edClear').hidden=!q;
        const issues=cues.filter(row=>row.warning).length;
        $('edIssues').hidden=!issues;
        $('edIssues').textContent='时间异常 '+issues;
        $('edIssues').setAttribute('aria-pressed',String(warningOnly));
        $('edLive').hidden=!doc?.srt;
        $('edLive').title='解除本集外部字幕关联，保留源文件';
        $('edPick').textContent=doc?.srt?'换 SRT':'选 SRT';
        $('edSource').title=doc?.srt||source;
        const matched=kit.search(cues,q);
        results=warningOnly?matched.filter(line=>line.warning):matched;
        const count=results.length;
        $('edSource').textContent=source+(cues.length?' · '+(q||warningOnly?count+' / ':'')+cues.length+' 句':'');
        selected=count?Math.min(Math.max(0,selected),count-1):-1;
        if(!count) {
            const empty=blank(box,sourceError?'字幕暂时不可用':cues.length?'没有匹配的台词':'开始定位台词',
                sourceError || (cues.length?'试试更短的对白，或取消时间异常筛选。':'选一份本集 SRT，或先识别当前序列。识别结果会在这里显示。'));
            if(!cues.length) {
                button(empty,'选择本地 SRT','ed-cta',pickSubtitle);
                button(empty,'去字幕识别 ↗','',()=>go('subtitle'));
            }
            return;
        }
        results.slice(0,limit).forEach((row,index)=>{
            const line=add(box,'div','','ed-cue-row');
            const pick=button(line,'','ed-cue',async()=>{
                highlight(index,false);await jump(row.start);
            });
            pick.setAttribute('aria-pressed',String(index===selected));
            const time=add(pick,'span',fmt(row.start),'ed-time');
            if (row.exact===false) add(time,'small','相近');
            if (row.warning) add(time,'small',row.warning,'ed-alert');
            const chunk=add(pick,'span','','ed-speech');
            const last=row.last ?? row.i;
            if(q && row.i>0) add(chunk,'small',cues[row.i-1].text);
            add(chunk,'strong',cues.slice(row.i,last+1).map(c=>c.text).join(' '));
            if(q && last+1<cues.length) add(chunk,'small',cues[last+1].text);
            button(line,'+','ed-cue-note',()=>{
                if ($('edDraft').value.trim()) throw Error('请先保存或清空正在输入的批注');
                compose({sec:row.start},'');tab(true);$('edDraft').focus();status('批注将记在这句台词的起点');
            }).title='在这句台词的起点添加批注';
        });
        if (count>limit) button(box,'再显示 '+Math.min(50,count-limit)+' 句','ed-more',()=>{limit+=50;renderCues();});
    }
    function highlight(index,scroll=true) {
        if(!results.length)return;
        const next=Math.max(0,Math.min(results.length-1,index));
        if (next>=limit) {limit=next+50;renderCues();}
        const nodes=$('edMatches').querySelectorAll('.ed-cue');
        nodes[selected]?.setAttribute('aria-pressed','false');
        selected=next;
        nodes[selected]?.setAttribute('aria-pressed','true');
        if(scroll)nodes[selected]?.scrollIntoView({block:'nearest'});
    }
    function query() {
        limit=50;selected=0;renderCues();$('edMatches').scrollTop=0;
    }
    function choose(label,extensions) {
        const fsDialog=window.cep?.fs;
        if (!fsDialog) throw Error('请在 PR 里打开本集');
        const res=(fsDialog.showOpenDialogEx||fsDialog.showOpenDialog).call(fsDialog,false,false,label,'',extensions,'','选择');
        const file=res?.data?.[0];
        if(file && !extensions.includes(path.extname(file).slice(1).toLowerCase()))throw Error('文件格式不匹配，请重新选择');
        return file;
    }
    async function readSubtitle(file,duration) {
        const stats=await fs.promises.stat(file);
        if (!stats.isFile() || stats.size>8*1024*1024) throw Error('请选择 8 MB 以内的 SRT 字幕');
        const raw=await fs.promises.readFile(file);
        let text=raw;
        if(typeof raw!=='string') {
            if (raw[0]===255 && raw[1]===254) text=raw.toString('utf16le');
            else {
                text=raw.toString('utf8');
                if(text.includes('\uFFFD')&&typeof TextDecoder==='function') text=new TextDecoder('gb18030').decode(new Uint8Array(raw));
            }
        }
        const rows=kit.index(window.__vhUtils.parseSRT(text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')),duration);
        if(!rows.length) throw Error('没有读到有效台词，请检查 SRT 时间码');
        return rows;
    }
    async function pickSubtitle() {
        const file=choose('选择当前序列对应的 SRT',['srt']);
        if(!file||!ctx)return;
        const stamp=gen;
        const next=await readSubtitle(file,ctx.duration);
        if (stamp!==gen)return;
        await change(d=>{d.srt=file;});
        sourceError='';source=path.basename(file);cues=next;warningOnly=false;query();
        status('已关联本地字幕，时间从序列起点算起');
    }
    async function load(text) {
        if (desk.hidden) return;
        const expected=gen+1;
        contextLoading=true;
        try {await readActive(text);}
        finally {if(gen===expected) contextLoading=false;}
    }
    async function readActive(text) {
        clearTimeout(timer);timer=0;
        keepDraft();
        const stamp=++gen;
        // 重新确认工程号的过程中不要留下可以操作的旧台词。
        sound?.reset();doc=null;cues=[];results=[];selected=-1;
        $('edMatches').textContent='';$('edNotes').textContent='';drawScript();
        let current;
        status('正在读取当前序列…');
        try {current=await host('vhEpisodeContext()');}
        catch (e) {
            if (stamp!==gen) return;
            ctx=null;doc=null;cues=[];source='未关联';sourceError='';warningOnly=false;compose(null);
            $('edTitle').textContent='本集';$('edProject').textContent='等待活动序列';$('edClock').textContent='--:--';
            drawNotes();drawScript();query();status(e.message,true);
            return;
        }
        if(stamp!==gen)return;
        const switching=key(ctx)!==key(current);
        ctx=current;
        if (desk.dataset.content==='sounds') sound?.read(ctx);
        $('edTitle').textContent=ctx.name;
        $('edTitle').title=ctx.name;
        $('edProject').textContent=ctx.project?path.basename(ctx.project).replace(/\.prproj$/i,''):'工程未保存';
        $('edProject').title=ctx.project;
        $('edClock').textContent=fmt(ctx.sec);
        if(switching) {
            $('edFilter').value='all';deleting='';warningOnly=false;
            $('edQuery').value='';
        }
        const draft=drafts.get(key(ctx));
        compose(draft?.pending||null,draft?.text||'');
        if (text!=null) $('edQuery').value=String(text).slice(0,300);
        doc=null;cues=[];source='本集字幕';sourceError='';
        let message='';
        try { doc=store.read(current); } catch(e) {message=e.message;}
        drawScript();drawNotes();
        if (doc?.srt) {
            source=path.basename(doc.srt);
            $('edMatches').textContent='正在加载本地字幕…';
            try {
                const loaded=await readSubtitle(doc.srt,ctx.duration);
                if(stamp!==gen)return;
                cues=loaded;
            } catch (e) {
                if(stamp!==gen)return;
                sourceError=e.code?'原路径不可访问，记录已保留。请重新选择 SRT 或改用识别结果。':e.message;
            }
        } else {
            const live=window.__subtitleBridge?.forEpisode?.(ctx.project,ctx.id);
            if(live?.length) {source='识别结果'; cues=kit.index(live,ctx.duration);}
        }
        if(stamp!==gen)return;
        query();
        if (desk.dataset.content==='sounds') {status('按时间排列 · 点片段定位，调整剪辑后请刷新');return;}
        status(message || (cues.length?'↑ ↓ 选句 · Enter 定位 · 时间相对序列起点':'剧本关联和批注仅保存在这台电脑'),!!message);
        if(switching && $('edQuery').offsetWidth && desk.dataset.page!=='notes') $('edQuery').focus();
    }
    function open(text) {
        previous=document.activeElement;
        desk.hidden=false;document.body.classList.add('vh-episode-open');tab(false);places(false);
        run(()=>load(typeof text==='string'?text:''));
    }
    function follow(data) {
        if (desk.hidden || busy) return;
        if (!data.id && !ctx) return;
        if (key(data)!==key(ctx)) {
            if (!contextLoading) run(()=>load());
        } else {
            if(data.seq) $('edTitle').textContent=data.seq;
            if(data.playerSec!=null)$('edClock').textContent=fmt(data.playerSec);
        }
    }
    async function openAssets() {
        const folder=doc?.media;
        if (!folder) {go('media');return;}
        const stamp=gen;
        try {
            if (!(await fs.promises.stat(folder)).isDirectory()) throw Error();
        } catch (_) {
            if (stamp===gen) {
                places(true);
                status('目录暂时不可用，请点“换目录”。原路径 '+folder,true);
            }
            return;
        }
        if (stamp!==gen || folder!==doc?.media) return;
        await contextNow();
        if (!window.__vhEpisodeMedia) throw Error('素材面板未加载');
        go('media');window.__vhEpisodeMedia.open(folder);
    }
    async function bindMedia(folder) {
        if(!folder) return;
        const stamp=gen;
        try {if (!(await fs.promises.stat(folder)).isDirectory()) throw Error();}
        catch (_) {throw Error('选中的目录无法访问，请重新选择');}
        if (stamp!==gen) return;
        await change(d=>{d.media=folder;});
        status('已关联 '+folder+'，点下方“素材”打开');
    }
    function go(name) {
        close(false);
        window.__atSwitchTab?.(name);
        if(name==='sfx'||name==='musiclib') $(name==='sfx'?'sfxSearch':'mllibSearch')?.focus();
    }
    function click(id,fn) {$(id).addEventListener('click',()=>run(fn));}
    click('epOpen',()=>open());
    click('edClose',()=>close());
    click('edReload',()=>load());
    click('edPlaces',()=>places($('edLocation').hidden));
    click('edResume',()=>jump(doc?.resume));
    click('edRemember',async()=>{
        await change((d,now)=>{
            if(!Number.isFinite(now.sec)||now.sec<0 || (now.duration>0 && now.sec>=now.duration))
                throw Error('请把播放头放在本集范围内');
            d.resume=now.sec;
        });
        status('已记住 '+fmt(doc.resume)+' · 下次点“续剪”回到这里');
    });
    click('edForget',async()=>{await change(d=>{d.resume=null;});status('已清除本集剪辑点');});
    click('edAsset',openAssets);
    click('edPickMedia',()=>{
        const dialog=window.cep?.fs;
        if(!dialog) throw Error('请在 PR 中选择素材目录');
        const picked=(dialog.showOpenDialogEx||dialog.showOpenDialog).call(dialog,false,true,'关联本集素材目录',doc?.media||'',[],'','选择');
        return bindMedia(picked?.data?.[0]);
    });
    click('edUseMedia',()=>bindMedia(window.__vhEpisodeMedia?.current()));
    click('edDropMedia',async()=>{await change(d=>{d.media='';});status('已解除本集目录关联，原素材不受影响');});
    click('edCuesTab',()=>{
        tab(false);$('edQuery').focus();
        if(ctx) status(cues.length?'↑ ↓ 选句 · Enter 定位 · 时间相对序列起点':'剧本关联和批注仅保存在这台电脑');
    });
    click('edSoundsTab',()=>{
        if (!ctx || contextLoading) return;
        tab(false,true);$('edSoundQuery').focus();
        status('按时间排列 · 点片段定位，调整剪辑后请刷新');
        return sound.read(ctx);
    });
    click('edNotesTab',()=>{tab(true);$('edDraft').focus();});
    click('edBind',async()=>{
        const latest=reading();
        if(!latest?.path) throw Error('请先打开剧本');
        await change(d=>{d.script={path:latest.path,ep:latest.ep??null,line:latest.line??null};});
        status('已关联 '+label(latest));
    });
    click('edChoose',async()=>{
        const file=choose('关联本集剧本',['docx','docm','pdf']);
        if(!file)return;
        const current=reading();
        await change(d=>{d.script={path:file,ep:current?.path===file?current.ep:null,line:current?.path===file?current.line:null};});
        status('已关联剧本。切到相应章节后，可点“关联在读”记住集数。');
    });
    click('edScript',async()=>{
        if(!doc?.script) {go('script');return;}
        const bound=doc.script;
        await contextNow();
        if(!fs.existsSync(bound.path)) throw Error('剧本不在原路径。可用“选剧本”重新关联，原记录仍保留。');
        if(typeof window.__vhScript?.openForEpisode!=='function') throw Error('剧本阅读器暂不可用');
        close(false);
        await window.__vhScript.openForEpisode(bound.path,bound.ep,bound.line);
    });
    click('edUnlink',async()=>{await change(d=>{d.script=null;});status('已解除关联，剧本文件保留在原处');});
    click('edIssues',()=>{warningOnly=!warningOnly;query();});
    click('edLive',async()=>{await change(d=>{d.srt='';});await load();});
    click('edPick',pickSubtitle);
    click('edClear',()=>{$('edQuery').value='';query();$('edQuery').focus();});
    click('edSave',saveNote);
    click('edCancel',()=>{compose(null);keepDraft();});
    click('edShare',exportNotes);
    $('edFilter').addEventListener('change',drawNotes);
    $('edQuery').addEventListener('compositionstart',()=>{composing=true;clearTimeout(timer);});
    $('edQuery').addEventListener('compositionend',()=>{composing=false;query();});
    $('edQuery').addEventListener('input',()=>{
        clearTimeout(timer);
        if(!composing) timer=setTimeout(()=>{timer=0;query();},65);
    });
    desk.querySelectorAll('button[data-next]').forEach(b=>b.onclick=()=>b.dataset.next==='media'?run(openAssets):go(b.dataset.next));
    window.addEventListener('keydown',e=>{
        if (desk.hidden) return;
        // 在输入法选字、按空格和使用方向键时不触发底下的播放器、剧本和快速搜索。
        e.stopImmediatePropagation();
        if(e.isComposing||e.keyCode===229||composing)return;
        if(e.key==='Escape') {e.preventDefault();close();return;}
        if(e.key==='Tab') {
            const list=Array.from(desk.querySelectorAll('button,input,textarea,select')).filter(n=>!n.disabled&&n.offsetWidth);
            const first=list[0],last=list[list.length-1];
            if(e.shiftKey && e.target===first) {e.preventDefault();last?.focus();}
            else if (!e.shiftKey && e.target===last) {e.preventDefault();first?.focus();}
            return;
        }
        if (e.target===$('edDraft') && e.ctrlKey && e.key==='Enter') {
            e.preventDefault();if(!e.repeat)run(saveNote);
        }
        if(e.target!==$('edQuery') || !['Enter','ArrowDown','ArrowUp'].includes(e.key))return;
        e.preventDefault();
        if(timer) {clearTimeout(timer);timer=0;query();}
        if(e.key==='Enter') {
            if(results[selected]) run(()=>jump(results[selected].start));
        } else highlight(selected+(e.key==='ArrowDown'?1:-1));
    },true);
    // 交付检查只读本机所选序列的记录。未绑定剧本或字幕不打扰用户。
    async function review(target,duration) {
        const found=[];
        let record;
        try {record=store.read(target);} catch (_) {return ['本集记录无法读取，请核对批注'];}
        const open=record.notes.filter(n=>n.status==='open').length;
        const reviewCount=record.notes.filter(n=>n.status==='review').length;
        if(open || reviewCount) found.push([open?'待修改 '+open+' 条':'',reviewCount?'待复核 '+reviewCount+' 条':''].filter(Boolean).join('，'));
        const active=window.__subtitleBridge?.forEpisode?.(target.project,target.id);
        if(record.srt || active?.length) {
            try {
                const lines=record.srt ? await readSubtitle(record.srt,duration) : kit.index(active,duration);
                const count=lines.filter(row=>row.warning).length;
                if(count) found.push((record.srt?'关联字幕':'识别结果')+'有 '+count+' 句时间重叠或超出片尾');
            } catch (_) {found.push('已关联的 SRT 无法读取，请核对原路径');}
        }
        return found;
    }
    window.VHEpisode={open,follow,review};
})();
