// 仅在用户打开时检查。主版使用本机环境，客户版支持预览诊断单后手动附到反馈。
(function () {
    'use strict';
    const $=id=>document.getElementById(id),checks=window.VHClientChecks,client=window.ProClient;
    const personal=!!checks?.personal;
    const trigger=personal?$('atHealth'):document.querySelector('#panel-account [data-action=health]');
    if(!trigger||!checks||(!personal&&!client))return;
    const modal=document.createElement('section');
    modal.id='cpHealth';modal.hidden=true;modal.className='client';
    modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-labelledby','hcTitle');
    modal.innerHTML=''+
        '<div class="hc-shell"><header><div><h2 id="hcTitle">使用体检</h2><span id="hcProduct">Atelier Pro</span></div>'+
        '<button id="hcClose" type="button" aria-label="关闭体检">关闭</button></header>'+
        '<nav aria-label="使用体检"><button data-view="checks">运行环境</button><button data-view="models">按需选装</button><button data-view="report">诊断单</button></nav>'+
        '<main><article data-area="checks"><div id="hcSummary"><span aria-hidden="true"></span><div><strong id="hcVerdict"></strong><small id="hcHint"></small></div><button id="hcRefresh">重新检查</button></div>'+
        '<div id="hcChecks"></div><p>只读检查本机组件。显卡、实际推理和导出效果仍需结合具体素材确认。</p></article>'+
        '<article data-area="models" hidden><div class="hc-info"><b>只装需要的功能</b><p>未选装的模型不影响其他工具。完整校验会逐个读取本机文件，不会下载、移除或覆盖模型。</p></div><div id="hcModels"></div></article>'+
        '<article data-area="report" hidden><div class="hc-info"><b>仅包含以下内容</b><p>没有账号、设备编号、文件路径、项目名称和日志。可以复制给客服，也可以附到反馈后再编辑。</p></div>'+
        '<textarea id="hcReport" readonly aria-label="诊断单预览"></textarea><div class="hc-actions"><button id="hcCopy">复制诊断单</button><button class="cp-primary" id="hcSend">附到反馈</button></div>'+
        '<p>附到反馈只会填写草稿，点击「提交反馈」后才会发送。</p></article></main>'+
        '<footer><div id="hcNotice" role="status"></div><button id="hcNext">预览诊断单</button></footer></div>';
    document.body.appendChild(modal);
    $('hcProduct').textContent=checks.product;
    if(personal){
        $('hcSend').hidden=true;
        const info=modal.querySelector('[data-area=report]');
        info.querySelector('.hc-info p').textContent='仅包括版本和检查结论，不包含账号、文件路径及项目内容。';
        info.lastElementChild.remove();
    }
    const tabs=modal.querySelectorAll('[data-view]'),areas=modal.querySelectorAll('[data-area]');
    const categories=[
        ['字幕识别 · 任选一种','中文对白可用 FunASR。多语言可选 Whisper，先试 small，精度不足再换更大版本。',['funasr','fwsmall','fwmedium','fwlarge-v3']],
        ['配音与声音分离',personal?'三轨分离使用 DBS，语音克隆使用 CosyVoice3。':'三轨分离随安装包提供。需要语音克隆再装 CosyVoice3，请先取得配音授权。',['dbs','cosy']],
        personal?['声音模型','按需在模型管理中心选择本机组件。',['hubert','m5']]:
            ['换音色 V2','此模式需要 HuBERT 和 Seed-VC V2 两组模型。',['hubert','seed']],
        ['生成音乐与音效','按用途选择。Stable Audio 受单独许可约束，使用前请核对授权。',['music','sfx']],
        ['朗读设计 · 非商用','Breeze 自托管模型和生成结果受非商业许可限制，请勿用于商业项目。',['breeze']]
    ];
    let page='checks',previous=null,serial=0,current=null,active='',scanning=false;
    function node(parent,tag,text,cls){
        const el=document.createElement(tag);el.textContent=text;
        if(cls)el.className=cls;parent.appendChild(el);return el;
    }
    function control(parent,label,run){
        const button=node(parent,'button',label);button.type='button';button.onclick=run;return button;
    }
    const scan=document.createElement('section');
    scan.id='hcScan';scan.hidden=true;
    scan.innerHTML='<div class="hc-instrument" aria-hidden="true">'+
        '<svg viewBox="0 0 148 148"><circle cx="74" cy="74" r="66" class="hc-track"/>'+
        '<circle cx="74" cy="74" r="66" class="hc-indicator" pathLength="100"/>'+
        '<circle cx="74" cy="74" r="58" class="hc-ticks"/><path class="hc-sweep" d="M74 22a52 52 0 0 1 52 52"/>'+
        '<path class="hc-logo" d="M48 52h14l12 25 12-25h14L81 91H67Z"/>'+
        '<path class="hc-logo-alt" d="M48 52h14l12 25-7 14Z"/>'+
        '<path class="hc-ok" d="M51 74l15 15 31-32"/></svg><i></i></div>'+
        '<div class="hc-progress" role="progressbar" aria-label="本机检查进度" aria-valuemin="0">'+
        '<strong>正在检查本机</strong><span></span></div>'+
        '<div id="hcStages"></div><small>仅检查组件与目录，不会改动你的工程。</small>';
    const summary=$('hcSummary'),article=summary.parentElement;
    article.insertBefore(scan,summary);
    const stages=Object.keys(checks.labels), progress=scan.querySelector('.hc-progress');
    const dots=new Map();
    for(const code of stages){
        const chip=node($('hcStages'),'span',checks.labels[code]);
        dots.set(code,chip);
    }
    progress.setAttribute('aria-valuemax',String(stages.length));
    let scanController=null;
    function progressAt(done){
        const finished=done.length===stages.length;
        scan.classList.toggle('hc-complete',finished);
        scan.querySelector('.hc-indicator').style.strokeDashoffset=String(100-100*done.length/stages.length);
        progress.setAttribute('aria-valuenow',String(done.length));
        progress.querySelector('strong').textContent=finished?'正在整理检查结果':'正在检查本机';
        progress.querySelector('span').textContent=done.length+' / '+stages.length;
        for(const [id,chip] of dots)chip.classList.toggle('hc-read',done.includes(id));
    }
    function inFlight(value){
        scan.hidden=!value;
        article.classList.toggle('hc-busy',value);
        article.setAttribute('aria-busy',String(value));
        if(value)progressAt([]);
    }
    function endScan(){
        if(scanController)scanController.abort();
        scanController=null;
        inFlight(false);
    }
    function linger(start,signal){
        if(page!=='checks'||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return Promise.resolve();
        // 检查本身不延后。很快返回时让首帧、完成手势可见，慢检查直接显示结果。
        const dwell=1050-(performance.now()-start);
        if(dwell<=0)return Promise.resolve();
        return new Promise(resolve=>{
            const timer=setTimeout(resolve,dwell);
            signal.addEventListener('abort',()=>{clearTimeout(timer);resolve();},{once:true});
        });
    }
    function notice(text,bad=false){
        $('hcNotice').textContent=text;$('hcNotice').classList.toggle('hc-warn',bad);
    }
    function report(){
        $('hcReport').value=current?checks.report(current):'正在检查本机…';
        $('hcSend').disabled=$('hcCopy').disabled=!current||scanning||!!active;
    }
    function select(name){
        page=name;
        for(const tab of tabs)tab.setAttribute('aria-pressed',String(name===tab.dataset.view));
        for(const area of areas)area.hidden=area.dataset.area!==name;
        modal.querySelector('main').scrollTop=0;
        $('hcNext').hidden=name==='report';
        if(current&&name!=='checks'){
            current.models=checks.inventory();
            if(name==='models')drawModels();
        }
        if(name==='report')report();
        if(!active&&!scanning)notice(name==='report'?'请核对内容后再分享':'仅在本机运行');
    }
    function close(){
        if(active)window.VHModels.pause(active);
        active='';++serial;modal.hidden=true;current=null;scanning=false;endScan();
        $('hcReport').value='';$('hcChecks').textContent='';$('hcModels').textContent='';
        if(previous?.isConnected)previous.focus({preventScroll:true});
    }
    function manage(key) {
        if(typeof window.__vhOpenModels!=='function'){notice('请打开设置中的模型管理。',true);return;}
        close();window.__vhOpenModels(key);
    }
    function showResults(){
        const list=$('hcChecks');list.textContent='';
        const flagged=current.checks.filter(r=>r.state==='issue'||r.state==='attention');
        const waiting=current.checks.some(r=>r.state==='waiting');
        $('hcProduct').textContent=checks.product+' '+current.app;
        $('hcSummary').dataset.tone=flagged.length?'warn':'ok';
        $('hcVerdict').textContent=flagged.length?flagged.length+' 项需要处理':waiting?'更新已就绪':'基础环境未发现异常';
        $('hcHint').textContent=flagged.length?'按下方提示逐项处理，再重新检查。':'未选装模型不计入异常。';
        for(const line of current.checks){
            const box=node(list,'div','','hc-result');box.dataset.state=line.state;box.dataset.code=line.code;
            const head=node(box,'header','');
            node(head,'b',line.label);node(head,'span',checks.states[line.state]);
            node(box,'p',line.description);
            const foot=node(box,'div','','hc-row-actions');
            node(foot,'code',line.code);
            if(line.code==='UP01')control(foot,'检查更新 ↗',()=>{close();$('btnUpdate').click();});
            if(line.code==='AC01')control(foot,'模型管理 ↗',()=>manage('dbs'));
            if(line.code==='FS01')control(foot,'设置目录 ↗',()=>{
                close();$('atPrefs').click();document.querySelector('#vhSettings nav [data-id=paths]')?.click();
            });
        }
    }
    async function verify(key){
        if(active===key){window.VHModels.pause(key);return;}
        if(active||!current||scanning)return;
        const stamp=serial;
        active=key;drawModels();report();$('hcRefresh').disabled=true;
        const name=checks.models[key];
        notice('准备校验 '+name);
        let state='';
        try{
            state=(await window.VHModels.verify(key,pct=>{
                if(stamp===serial)notice(name+' · 校验 '+pct+'%');
            })).state;
        }catch(ignore){}
        if(stamp!==serial||client!==window.ProClient)return;
        active='';$('hcRefresh').disabled=false;
        current.models=checks.inventory();
        if(key==='dbs'&&state==='damaged'){
            const line=current.checks.find(item=>item.code==='AC01');
            line.state='issue';line.description='三轨模型校验不符，原件已保留。';
        }
        showResults();drawModels();report();
        const messages={pass:name+' 校验通过',cancelled:'已停止校验，文件未改动',busy:'请先等待其他模型任务结束',
            damaged:'校验不符，已保留原件。请选空目录重装。',changed:'模型目录或文件变动，请重新检查。',missing:'请核对模型文件和安装目录。'};
        notice(messages[state]||'校验未完成，请检查文件访问权限。',!['pass','cancelled'].includes(state));
    }
    function drawModels(){
        const list=$('hcModels');list.textContent='';
        if(!current){list.textContent='正在读取本机模型…';return;}
        for(const [name,hint,keys] of categories){
            const group=node(list,'div','','hc-model-group');
            node(group,'strong',name);node(group,'p',hint);
            for(const key of keys){
                const item=current.models[key];
                const row=node(group,'div','','hc-model-row');
                const meta=node(row,'div','');
                node(meta,'b',checks.models[key]);
                const text=item.integrity==='damaged'?'校验不符':item.unavailable?'未检测':item.integrity==='pass'?'校验通过':
                    item.ready?'已找到':item.running?'处理中':'未选装';
                node(meta,'small',text+(item.size?' · '+item.size:''),item.integrity==='damaged'?'hc-warn':'');
                if(item.ready||item.integrity==='damaged'){
                    const check=control(row,active===key?'停止校验':'完整校验',()=>verify(key));
                    check.disabled=!!active&&active!==key;
                    check.dataset.verify=key;
                }
                const entry=control(row,item.ready?'管理':'查看',()=>manage(key));
                entry.dataset.manage=key;entry.disabled=!!active;
            }
        }
    }
    async function refresh(){
        if(scanning||active)return;
        scanning=true;current=null;
        const stamp=++serial,started=performance.now();
        scanController=new AbortController();
        const signal=scanController.signal;
        inFlight(true);
        $('hcChecks').textContent='';$('hcModels').textContent='正在读取本机模型…';
        $('hcRefresh').disabled=true;$('hcVerdict').textContent='正在检查本机…';
        $('hcHint').textContent=personal?'正在检查主插件与本机组件。':'只启动安装包自带的组件。';$('hcSummary').dataset.tone='busy';
        notice('检查中…');report();
        try {
            const value=await checks.inspect(done=>{
                if(stamp===serial&&!signal.aborted)progressAt(done);
            },signal);
            if(stamp!==serial||signal.aborted)return;
            await linger(started,signal);
            if(stamp!==serial||client!==window.ProClient)return;
            current=value;
            showResults();drawModels();
            notice('本机检查完成');
        } catch(ignore) {
            if(stamp!==serial)return;
            current=null;
            $('hcChecks').textContent='';$('hcModels').textContent='';
            $('hcSummary').dataset.tone='warn';$('hcVerdict').textContent='检查未完成';$('hcHint').textContent='请重新检查，或联系支持。';
            notice('无法读取组件信息',true);
        } finally {
            if(stamp===serial){scanning=false;endScan();$('hcRefresh').disabled=false;report();}
        }
    }
    function open(name){
        if(!modal.hidden){select(name);return;}
        previous=personal?$('atMoreBtn'):document.activeElement;
        if(personal){$('atMore').hidden=true;$('atMoreBtn').setAttribute('aria-expanded','false');}
        modal.hidden=false;select(name);refresh();$('hcClose').focus();
    }
    $('hcCopy').onclick=()=>{
        const reportBox=$('hcReport');reportBox.focus();reportBox.select();
        try{if(document.execCommand('copy')){notice('已复制诊断单');return;}}catch(ignore){}
        notice('已选中，请按 Ctrl+C 复制');
    };
    if(!personal)$('hcSend').onclick=()=>{
        if(!current||scanning||active)return;
        const box=$('fbBody'),info=$('hcReport').value;
        const text=box.value.includes(info)?box.value:(box.value?box.value+'\n\n':'')+info;
        if(text.length>box.maxLength){notice('超出反馈字数限制，原文已保留，请复制诊断单。',true);return;}
        close();$('btnFeedback').click();box.value=text;
        box.dispatchEvent(new Event('input',{bubbles:true}));box.focus();
        $('fbResult').hidden=false;$('fbResult').dataset.warn='false';
        $('fbResult').textContent='已填入诊断单。请补充问题和标题，确认后再提交。';
    };
    $('hcRefresh').onclick=refresh;$('hcClose').onclick=close;
    $('hcNext').onclick=()=>select('report');
    for(const tab of tabs)tab.onclick=()=>select(tab.dataset.view);
    modal.onclick=e=>{if(e.target===modal)close();};
    trigger.onclick=()=>open('checks');
    if(!personal)$('fbDiagnose').onclick=()=>open('report');
    window.addEventListener('unload',()=>{if(!modal.hidden)close();});
    new MutationObserver(()=>{if(!modal.hidden&&document.documentElement.hasAttribute('data-locked'))close();})
        .observe(document.documentElement,{attributes:true,attributeFilter:['data-locked']});
    window.addEventListener('keydown',e=>{
        if(modal.hidden||document.documentElement.hasAttribute('data-locked'))return;
        e.stopImmediatePropagation();
        if(e.isComposing)return;
        if(e.key==='Escape'){e.preventDefault();close();}
        if(e.key==='Tab'){
            const nodes=[...modal.querySelectorAll('button,textarea')].filter(n=>!n.disabled&&n.offsetWidth);
            const head=nodes[0],tail=nodes[nodes.length-1];
            if(e.shiftKey&&e.target===head){e.preventDefault();tail?.focus();}
            else if(!e.shiftKey&&e.target===tail){e.preventDefault();head?.focus();}
        }
    },true);
})();
