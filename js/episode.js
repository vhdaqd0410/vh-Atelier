// 本集 · 当前序列的台词与用声，两个版本共用。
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
    desk.setAttribute('role','dialog');desk.setAttribute('aria-label','本集台词与用声');desk.setAttribute('aria-modal','true');
    desk.innerHTML=`
    <header class="ed-top">
        <button id="edClose" title="返回面板 · Esc" aria-label="返回面板"><svg viewBox="0 0 24 24"><path d="M20 12H4m7-7-7 7 7 7"/></svg></button>
        <div class="ed-heading"><strong id="edTitle">本集</strong><small id="edProject">正在读取活动序列</small></div>
        <time id="edClock" title="播放头距离序列起点的时间">--:--</time>
        <button id="edReload" title="重新读取工程、序列和字幕" aria-label="刷新本集"><svg viewBox="0 0 24 24"><path d="M20 5v5h-5M4 19v-5h5M4.5 9a8 8 0 0 1 14.9-1L20 10m0 5a8 8 0 0 1-15 1l-1-2"/></svg></button>
    </header>
    <div class="ed-pages">
        <button id="edCuesTab" aria-pressed="true">定位台词</button>
        <button id="edSoundsTab" aria-pressed="false">本集用声</button>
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
    </div>
    <div id="edStatus" role="status"></div>
    <nav class="ed-links" aria-label="打开其他面板">
        <button data-next="media">素材</button><button data-next="subtitle">字幕</button><button data-next="clone">配音</button>
        <button data-next="sfx">音效</button><button data-next="musiclib">音乐</button><button data-next="export">交付 ↗</button>
    </nav>`;
    desk.querySelectorAll('button').forEach(b=>b.type='button');
    document.body.appendChild(desk);
    let ctx=null, doc=null, gen=0, cues=[], results=[], selected=-1, limit=50, warningOnly=false;
    let previous=null, source='', sourceError='', composing=false, timer=0, busy=false, contextLoading=false;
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
    const sound=window.VHEpisodeSounds?.({$,host,add,button,blank,run,jump,go,fmt,contextNow,saveText,status,root});
    $('edSoundsTab').hidden=!sound;
    function tab(sounds=false) {
        if (!sounds) sound?.suspend();
        desk.dataset.content=sounds?'sounds':'cues';
        $('edCuesTab').setAttribute('aria-pressed',String(!sounds));
        $('edSoundsTab').setAttribute('aria-pressed',String(sounds));
    }
    function close(restoreFocus=true) {
        ++gen;contextLoading=false;desk.hidden=true;document.body.classList.remove('vh-episode-open');composing=false;ctx=null;doc=null;cues=[];results=[];
        sound?.reset();clearTimeout(timer);$('edMatches').textContent='';
        $('edQuery').value='';
        if(restoreFocus && previous && previous.isConnected) previous.focus({preventScroll:true});
    }
    function blank(parent,title,hint) {
        const empty=add(parent,'div','','ed-empty');
        add(empty,'strong',title);add(empty,'span',hint);return empty;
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
        } finally {busy=false;}
    }
    async function jump(sec,clip) {
        if (!ctx) return;
        const stamp=gen;
        const target={project:ctx.project,id:ctx.id,sec};
        if (clip) target.sound={track:clip.track,index:clip.index,node:clip.node,file:clip.file,end:clip.end,sourceIn:clip.sourceIn,sourceOut:clip.sourceOut};
        const res=await host('vhEpisodeJump('+JSON.stringify(JSON.stringify(target))+')');
        if (gen!==stamp) return;
        $('edClock').textContent=fmt(res.sec);
        status('已定位到 '+fmt(res.sec)+' · 相对序列起点');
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
        const stamp=++gen;
        // 重新确认工程号的过程中不要留下可以操作的旧台词。
        sound?.reset();doc=null;cues=[];results=[];selected=-1;
        $('edMatches').textContent='';
        let current;
        status('正在读取当前序列…');
        try {current=await host('vhEpisodeContext()');}
        catch (e) {
            if (stamp!==gen) return;
            ctx=null;doc=null;cues=[];source='未关联';sourceError='';warningOnly=false;
            $('edTitle').textContent='本集';$('edProject').textContent='等待活动序列';$('edClock').textContent='--:--';
            query();status(e.message,true);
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
            warningOnly=false;
            $('edQuery').value='';
        }
        if (text!=null) $('edQuery').value=String(text).slice(0,300);
        doc=null;cues=[];source='本集字幕';sourceError='';
        let message='';
        try { doc=store.read(current); } catch(e) {message=e.message;}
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
        if (desk.dataset.content==='sounds') {status('点名称定位 · 点波形试听原声 · 剪辑改动后请刷新');return;}
        status(message || (cues.length?'↑ ↓ 选句 · Enter 定位 · 时间相对序列起点':'选择本集 SRT 或使用字幕识别结果'),!!message);
        if(switching && $('edQuery').offsetWidth) $('edQuery').focus();
    }
    function open(text) {
        previous=document.activeElement;
        desk.hidden=false;document.body.classList.add('vh-episode-open');tab(false);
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
    function go(name) {
        close(false);
        window.__atSwitchTab?.(name);
        if(name==='sfx'||name==='musiclib') $(name==='sfx'?'sfxSearch':'mllibSearch')?.focus();
    }
    function click(id,fn) {$(id).addEventListener('click',()=>run(fn));}
    click('epOpen',()=>open());
    click('edClose',()=>close());
    click('edReload',()=>load());
    click('edCuesTab',()=>{
        tab(false);$('edQuery').focus();
        if(ctx) status(cues.length?'↑ ↓ 选句 · Enter 定位 · 时间相对序列起点':'选择本集 SRT 或使用字幕识别结果');
    });
    click('edSoundsTab',()=>{
        if (!ctx || contextLoading) return;
        tab(true);$('edSoundQuery').focus();
        status('点名称定位 · 点波形试听原声 · 剪辑改动后请刷新');
        return sound.read(ctx);
    });
    click('edIssues',()=>{warningOnly=!warningOnly;query();});
    click('edLive',async()=>{await change(d=>{d.srt='';});await load();});
    click('edPick',pickSubtitle);
    click('edClear',()=>{$('edQuery').value='';query();$('edQuery').focus();});
    $('edQuery').addEventListener('compositionstart',()=>{composing=true;clearTimeout(timer);});
    $('edQuery').addEventListener('compositionend',()=>{composing=false;query();});
    $('edQuery').addEventListener('input',()=>{
        clearTimeout(timer);
        if(!composing) timer=setTimeout(()=>{timer=0;query();},65);
    });
    desk.querySelectorAll('button[data-next]').forEach(b=>b.onclick=()=>go(b.dataset.next));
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
        if(e.target!==$('edQuery') || !['Enter','ArrowDown','ArrowUp'].includes(e.key))return;
        e.preventDefault();
        if(timer) {clearTimeout(timer);timer=0;query();}
        if(e.key==='Enter') {
            if(results[selected]) run(()=>jump(results[selected].start));
        } else highlight(selected+(e.key==='ArrowDown'?1:-1));
    },true);
    // 交付检查只核对本集所用字幕。
    async function review(target,duration) {
        const found=[];
        let record;
        try {record=store.read(target);} catch (_) {return ['本集记录无法读取，请核对字幕'];}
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
    window.addEventListener('pagehide',()=>sound?.reset());
    document.addEventListener('visibilitychange',()=>{if(document.hidden) sound?.suspend();});
    window.VHEpisode={open,follow,review};
})();
