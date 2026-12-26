// 仅限主插件。管理员会话只保留在当前面板内存。
(function(){
'use strict';
const root=document.getElementById('cmRoot'),legacy=document.getElementById('adLegacy');
if(!root)return;
const make=(p,tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text==null?'':text;if(cls)n.className=cls;p.appendChild(n);return n;};
let token='',data={users:[],products:[]},selected='',filter='',query='',busy=false,timeout;
let limit=60,listTop=0,returnTo='';
const DAY=86400000;
const paths={
    people:'M15 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2 M12.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0 M16 4.5a3.4 3.4 0 0 1 0 6.2 M18 15a4 4 0 0 1 3 4v2',
    shield:'M12 2.5 20 6v6c0 4.8-3.6 7.7-8 9.5-4.4-1.8-8-4.7-8-9.5V6Z M8.5 11.5l2.4 2.4 4.6-4.7',
    time:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 6.8V12l3.5 2',
    inbox:'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-5.5 3v-3A2 2 0 0 1 3 16V6a2 2 0 0 1 2-2Z M7.5 9h9 M7.5 13H13',
    device:'M4 4.5h16a1 1 0 0 1 1 1V15a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1Z M12 16v4 M8 20h8',
    key:'M15 3a6 6 0 0 0-5.8 7.5L3 16.7V21h4v-3h3v-2.8l2-1.2a6 6 0 1 0 3-11 M16.8 7.5h.1',
    search:'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M16 16l5 5',
    announce:'M4 9h4L19 4v15L8 14H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z M8 9v5l1.5 6h-3L5 14 M22 10v3',
    refresh:'M20 5v5h-5 M4 19v-5h5 M19.6 9.6A8 8 0 0 0 5 8 M4.4 14.4A8 8 0 0 0 19 16',
    exit:'M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5 M9 12h12 M16 7l5 5-5 5',
    back:'M14 5l-7 7 7 7',next:'M9 5l7 7-7 7',close:'M6 6l12 12 M6 18 18 6',
    eye:'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    lock:'M5 10h14v11H5Z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
    note:'M4 4h16v11l-5 5H4Z M14 20v-6h6 M8 9h8 M8 13h3'
};
function icon(parent,name){
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','cm-icon');
    svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
    const line=document.createElementNS(ns,'path');line.setAttribute('d',paths[name]);
    svg.appendChild(line);parent.prepend(svg);return svg;
}
function caption(parent,name,title){
    const h=make(parent,'h3',title);icon(h,name);return h;
}
function badge(parent,u,at=Date.now()){
    const tag=make(parent,'em',state(u,at),'cm-state');
    tag.dataset.state=tag.textContent==='试用中'?'trial':code(u,at);
    return tag;
}
function identity(parent,u){
    const label=(u.nickname||u.email||'?').trim();
    const avatar=make(parent,'span',Array.from(label)[0]?.toUpperCase()||'?','cm-avatar');
    avatar.setAttribute('aria-hidden','true');
    avatar.dataset.tint=String((u.email||label).split('').reduce((v,c)=>v+c.charCodeAt(0),0)%5);
    const name=make(parent,'span','','cm-person');
    make(name,'b',label,'cm-name').title=label;
    if(u.nickname)make(name,'span',u.email,'cm-mail').title=u.email;
}
const nav=make(root,'div','','cm-nav'),body=make(root,'div','','cm-body'),notice=make(root,'div','','cm-notice');
notice.setAttribute('role','status');
const sync=document.getElementById('cmSync');
function say(s,error=false){
    // 日常同步时间常驻入口旁，底部只在需要立即处理时提示。
    if(sync)sync.textContent=error?'':s;
    notice.textContent=error||!sync?s:'';
    notice.classList.toggle('cm-error',error);
}
function button(p,text,fn,cls){
    const b=make(p,'button',text,cls);b.type='button';b.onclick=()=>{if(!busy)fn();};return b;
}
function input(p,label,type='text',value=''){
    const wrap=make(p,'label',label,'cm-field');
    const n=make(wrap,'input');n.type=type;n.value=value;return n;
}
function clear(){
    token='';clearTimeout(timeout);selected='';query='';filter='';limit=60;listTop=0;returnTo='';data={users:[],products:[]};view();
}
function request(action,payload){
    const link=require(require('path').join(process.env.LOCALAPPDATA,'AtelierPrivate','client.cjs'));
    return link.request('/manage/'+action,payload||{},token);
}
async function task(fn){
    if(busy)return;
    busy=true;body.setAttribute('inert','');root.setAttribute('aria-busy','true');say('正在连接授权服务…');
    try{await fn();}
    catch(e){
        if(e.status===401||e.status===403)clear();
        say(e.code==='MODULE_NOT_FOUND'?'本机管理连接未配置。':e.message,true);
    }finally{body.removeAttribute('inert');root.removeAttribute('aria-busy');busy=false;}
}
async function refresh(message='已同步'){
    const next=await request('overview');
    if(!token)return;
    data=next;view();say(message+' · '+new Date().toLocaleTimeString());
}
function login(){
    const card=make(body,'div','','cm-login');
    const intro=make(card,'div','','cm-intro');
    const vault=make(intro,'div','','cm-vault');vault.setAttribute('aria-hidden','true');
    // 静态图形不包含登录信息，圆轨和节点只用于装饰。
    vault.innerHTML='<svg viewBox="0 0 300 156" fill="none"><g stroke="#68adc2" stroke-width=".85">'+
        '<ellipse opacity=".4" cx="150" cy="78" rx="134" ry="41" transform="rotate(-14 150 78)"/>'+
        '<ellipse opacity=".32" cx="150" cy="78" rx="134" ry="41" transform="rotate(14 150 78)" stroke-dasharray="3 5"/>'+
        '<circle cx="150" cy="78" r="71" opacity=".24"/><circle cx="150" cy="78" r="61" stroke-dasharray="1 5" opacity=".66"/>'+
        '<path d="M27 75h10m-5-5v10M263 80h11m-5-5v10" stroke-width="1.6"/>'+
        '<circle cx="76" cy="60" r="4" fill="#82c5f8"/><circle cx="220" cy="96" r="4" fill="#8fe5cb"/>'+
        '<path d="m150 29 45 17-1 36q-2 28-44 48-42-20-44-48l-1-36z" fill="#192f3d" stroke="#86cddd" stroke-width="2"/>'+
        '<path d="m150 36 38 15-1 30q-2 23-37 41-35-18-37-41l-1-30z" fill="#204553" stroke="#488598"/>'+
        '<path d="m150 36-38 15 1 30q2 23 37 41z" fill="#29516a" stroke="none"/></g>'+
        '<path d="M125 62h13l12 23 12-23h13l-19 36h-12z" fill="#9bf1d7"/>'+
        '<path d="M125 62h13l12 23-6 13z" fill="#86c4ff"/></svg>';
    make(intro,'h2','授权管理');
    make(intro,'p','客户授权、设备与反馈');
    const form=make(card,'form','','cm-access');
    make(form,'h3','管理员登录');
    const user=input(form,'管理员账号','text','admin');
    const passwordGroup=make(form,'div','','cm-field');
    make(passwordGroup,'label','密码').htmlFor='cmPassword';
    const secret=make(passwordGroup,'div','','cm-secret');
    const pwd=make(secret,'input');pwd.type='password';pwd.id='cmPassword';
    pwd.autocomplete='off';user.required=pwd.required=true;
    user.autocomplete='off';user.spellcheck=false;user.maxLength=80;pwd.maxLength=512;
    user.placeholder='请输入管理员账号';pwd.placeholder='请输入管理密码';
    const toggle=button(secret,'',()=>{
        pwd.type=pwd.type==='password'?'text':'password';
        toggle.setAttribute('aria-pressed',String(pwd.type==='text'));
        toggle.title=pwd.type==='text'?'隐藏密码':'显示密码';
    },'cm-eye');
    toggle.title='显示密码';toggle.setAttribute('aria-label','显示密码');toggle.setAttribute('aria-pressed','false');icon(toggle,'eye');
    const go=make(form,'button','登录客户管理','cm-primary');go.type='submit';
    form.onsubmit=e=>{
        e.preventDefault();
        task(async()=>{
            const values={username:user.value.trim(),password:pwd.value};pwd.value='';pwd.type='password';
            toggle.setAttribute('aria-pressed','false');toggle.title='显示密码';
            const session=await request('login',values);
            token=session.token;
            timeout=setTimeout(()=>{clear();say('管理会话到期，请重新登录。');},1800000);
            view();await refresh();
        });
    };
    icon(make(form,'small','管理会话将在 30 分钟后自动退出','cm-session'),'lock');
}
const dt=t=>t?new Date(t).toLocaleString('zh-CN',{hour12:false}):'长期';
const states={none:'未授权',active:'正常',paused:'已暂停',revoked:'已撤销',expired:'已到期'};
function code(u,at){
    if(u.status==='disabled')return 'disabled';
    const l=u.license;
    if(l?.state==='active'&&l.expiresAt>0&&l.expiresAt<=at)return 'expired';
    return l?.state||'none';
}
function state(u,at=Date.now()){
    const key=code(u,at);
    if(key==='active'&&u.license.trial)return '试用中';
    return key==='disabled'?'账号停用':states[key]||'未知';
}
const activeDevices=u=>u.devices.filter(d=>!d.revoked).length;
const soon=(u,at)=>code(u,at)==='active'&&u.license.expiresAt>at&&u.license.expiresAt-at<=DAY*7;
function dateText(time){
    if(!time)return '长期';
    const date=new Date(time),pad=n=>String(n).padStart(2,'0');
    return date.getFullYear()+'.'+pad(date.getMonth()+1)+'.'+pad(date.getDate());
}
function expires(parent,u,at){
    const l=u.license,day=make(parent,'span','','cm-expiry');
    if(!l){day.textContent='未开通';return;}
    day.title=dt(l.expiresAt);
    make(day,'span',dateText(l.expiresAt));
    if(soon(u,at)){
        day.classList.add('cm-soon');
        const delta=l.expiresAt-at;
        make(day,'span',delta<3600000?'不足 1 小时':delta<DAY?'剩 '+Math.ceil(delta/3600000)+' 小时':'剩 '+Math.ceil(delta/DAY)+' 天');
    }
}
const pending=u=>u.tickets.filter(t=>!t.reply).length;
function list(){
    let at=Date.now();
    const metrics=make(body,'div','','cm-metrics');
    const filters=[
        ['', '全部客户','people',()=>true],
        ['active','授权中','shield',u=>code(u,at)==='active'],
        ['soon','7天内到期','time',u=>soon(u,at)],
        ['todo','待回复','inbox',u=>pending(u)>0]
    ];
    for(const [id,label,name] of filters){
        const tile=button(metrics,'',()=>{filter=id;listView();},'cm-metric');
        tile.dataset.filter=id;
        const stat=make(tile,'span','','cm-stat');
        make(stat,'b');
        icon(stat,name);
        make(tile,'span',label,'cm-stat-label');
    }
    const tools=make(body,'div','','cm-search');
    const field=make(tools,'div','','cm-find');icon(field,'search');
    const search=make(field,'input');search.placeholder='搜索邮箱、昵称或备注';search.value=query;
    search.setAttribute('aria-label',search.placeholder);search.spellcheck=false;search.autocomplete='off';
    const reset=button(field,'',()=>{query=search.value='';listView();search.focus();},'cm-clear');
    reset.title='清空搜索';reset.setAttribute('aria-label',reset.title);icon(reset,'close');
    const select=make(tools,'select');select.setAttribute('aria-label','筛选客户');
    const other=[['trial','试用中'],['expired','已到期'],['none','未授权'],['paused','已暂停'],['revoked','已撤销'],['disabled','账号停用']];
    for(const [id,title] of [...filters,...other])make(select,'option',id?title:'全部状态').value=id;
    select.onchange=()=>{filter=select.value;listView();};
    const summary=make(body,'div','','cm-count');summary.setAttribute('role','status');
    const rows=make(body,'div','','cm-results');
    const labels=['客户','套餐','到期日期','设备','授权状态'];
    function openUser(u){
        listTop=root.scrollTop;selected=u.id;returnTo=u.id;view();
    }
    function draw(){
        rows.textContent='';
        for(const tile of metrics.children)tile.setAttribute('aria-pressed',String(tile.dataset.filter===filter));
        select.value=filter;reset.hidden=!query;
        const phrase=query.trim().toLowerCase();
        const match=filters.find(rule=>rule[0]===filter)?.[3]||
            (u=>filter==='trial'?code(u,at)==='active'&&u.license.trial:code(u,at)===filter);
        const users=data.users.filter(u=>match(u)&&(!phrase||[u.email,u.nickname,u.license?.note].join(' ').toLowerCase().includes(phrase)));
        if(filter==='soon')users.sort((a,b)=>a.license.expiresAt-b.license.expiresAt);
        if(filter==='todo')users.sort((a,b)=>pending(b)-pending(a));
        summary.textContent='';
        make(summary,'b',filter?select.options[select.selectedIndex].textContent:'客户列表');
        make(summary,'span',users.length+' 位');
        if(phrase||filter)button(summary,'重置筛选',()=>{filter=query=search.value='';listView();},'cm-link');
        if(!users.length){
            const empty=make(rows,'div','','cm-empty');icon(empty,'search');
            make(empty,'b',!data.users.length?'还没有客户':phrase?'没有匹配的客户':filter==='todo'?'反馈已全部处理':'暂无符合条件的客户');
            if(data.users.length)button(empty,'查看全部客户',()=>{filter=query=search.value='';listView();});
            return;
        }
        const columns=make(rows,'div','','cm-columns');columns.setAttribute('aria-hidden','true');
        for(const title of labels)make(columns,'span',title);
        appendUsers(users,0);
    }
    function appendUsers(users,start){
        const batch=document.createDocumentFragment();
        for(const u of users.slice(start,limit)){
            const b=button(batch,'',()=>openUser(u),'cm-user');
            b.dataset.id=u.id;
            const line=make(b,'span','','cm-identity');identity(line,u);
            const l=u.license;
            const plan=make(b,'span',l?.plan||(l?'未命名':'—'),'cm-plan');plan.title=plan.textContent;
            expires(b,u,at);
            const bound=make(b,'span',l?activeDevices(u)+'/'+l.maxDevices:'—','cm-bound');
            icon(bound,'device');bound.title='已绑定设备 / 设备上限';
            badge(b,u,at);
            const tail=icon(b,'next');tail.classList.add('cm-chevron');
            const pendingCount=pending(u);
            if(pendingCount||l?.note){
                const meta=make(b,'span','','cm-extra');
                if(pendingCount)icon(make(meta,'span',pendingCount+' 待回复','cm-pending'),'inbox');
                if(l?.note)make(meta,'span',l.note,'cm-note').title=l.note;
            }
        }
        rows.appendChild(batch);
        if(users.length>limit){
            const more=button(rows,'再显示 '+Math.min(60,users.length-limit)+' 位客户',()=>{
                const previous=limit;
                more.remove();limit+=60;appendUsers(users,previous);
            },'cm-more');
        }
    }
    function listView(resetLimit=true){
        if(resetLimit){limit=60;listTop=0;}
        at=Date.now();
        for(const [i,rule] of filters.entries()){
            const tile=metrics.children[i],n=data.users.filter(rule[3]).length;
            tile.querySelector('b').textContent=n;tile.title=rule[1]+' · '+n+' 位客户';
        }
        draw();
    }
    search.oninput=()=>{query=search.value;limit=60;listTop=0;draw();};
    listView(false);
}
function change(u,action,payload,description){
    if(!confirm(u.email+'\n\n'+description+'\n\n确认将变更提交到真实服务器？'))return;
    task(async()=>{
        await request(action,{...payload,userId:u.id,revision:u.revision});
        try{await refresh('已保存');}catch(e){
            if(e.status===401||e.status===403)throw e;
            say('已提交，请刷新核对最新状态。',true);
        }
    });
}
function edit(u){
    const l=u.license||{plan:'Pro',plugins:[],maxDevices:1,expiresAt:0};
    const head=make(body,'div','','cm-profile');
    const back=button(head,'',()=>{selected='';view();},'cm-back');
    back.setAttribute('aria-label','返回客户列表');back.title='返回客户列表';icon(back,'back');
    identity(head,u);badge(head,u);
    const workspace=make(body,'div','','cm-workspace');
    const primary=make(workspace,'div','','cm-stack'),side=make(workspace,'div','','cm-stack');
    const box=make(primary,'div','','cm-box cm-license');
    caption(box,'key','产品与授权');
    make(box,'span','授权产品','cm-field');
    const picks=make(box,'div','','cm-products');
    const note=input(box,'内部备注 · 仅管理员可见','text',l.note||'');
    note.maxLength=200;note.placeholder='填写客户来源、沟通记录等';
    note.readOnly=!data.canEditNote;

    const products=new Map(data.products.map(p=>[p.id,p.label]));
    l.plugins.forEach(id=>{if(!products.has(id))products.set(id,id);});
    function check(parent,name,on){
        const label=make(parent,'label','','cm-check'),c=make(label,'input');
        c.type='checkbox';c.checked=on;make(label,'span',name);return c;
    }
    const choices=[];
    for(const [id,title] of products){
        choices.push([id,check(picks,title,l.plugins.includes(id))]);
    }
    if(!l.plugins.length)make(picks,'small','请勾选要开通的产品。');
    const row=make(box,'div','','cm-line cm-fields');
    const plan=input(row,'套餐','text',l.plan||'Pro'),count=input(row,'设备上限','number',l.maxDevices);
    count.min='1';count.max='999';plan.maxLength=30;
    const options=make(box,'div','','cm-line cm-options');
    const trial=check(options,'试用授权',l.trial),forever=check(options,'长期有效',!l.expiresAt);
    const expiry=input(box,'到期时间 · 本机时区','datetime-local');
    const local=t=>{const a=new Date(t);return new Date(t-a.getTimezoneOffset()*60000).toISOString().slice(0,16);};
    const initial=l.expiresAt?local(l.expiresAt):'';
    expiry.value=initial;expiry.disabled=forever.checked;
    forever.onchange=()=>{expiry.disabled=forever.checked;};
    box.appendChild(note.parentNode);
    if(note.readOnly)make(box,'small','本页只读，编辑备注请到旧版后台。');
    const actions=make(box,'div','','cm-line cm-save');
    for(const days of [30,365])button(actions,'+'+days+' 天',()=>{
        const start=Math.max(Date.now(),!forever.checked&&Date.parse(expiry.value)||0);
        forever.checked=false;expiry.disabled=false;expiry.value=local(start+days*86400000);
    });
    button(actions,'保存授权',()=>{
        const plugins=choices.filter(pair=>pair[1].checked).map(pair=>pair[0]);
        const expiresAt=forever.checked?0:expiry.value&&expiry.value===initial?l.expiresAt:Date.parse(expiry.value);
        if(!plugins.length||!Number.isFinite(expiresAt)||!plan.value.trim()||!count.checkValidity()||!count.value)
            return say('请检查产品、套餐、设备数和到期时间。',true);
        change(u,'license',{plugins,expiresAt,maxDevices:Number(count.value),trial:trial.checked,plan:plan.value,...(note.value!==(l.note||'')?{note:note.value}:{})},
            '授权产品　'+plugins.map(id=>products.get(id)).join('、')+'\n套餐　'+plan.value+(trial.checked?' · 试用':' · 正式')+'\n到期　'+dt(expiresAt)+'\n设备上限　'+count.value+(note.value!==(l.note||'')?'\n备注　'+(note.value||'清空'):'')+'\n该账号各产品共用到期时间和设备上限。');
    },'cm-primary');
    const controls=make(primary,'div','','cm-box cm-access-control');
    caption(controls,'shield','账号与权限');
    const status=make(controls,'div','','cm-line');
    const paused=l.state==='paused',disabled=u.status==='disabled';
    if(u.license&&l.state!=='revoked')button(status,paused?'恢复授权':'暂停授权',()=>change(u,'pause',{paused:!paused},paused?'恢复授权，仍受原到期时间限制。':'暂停此账号的全部产品授权。'));
    button(status,disabled?'启用账号':'停用账号',()=>change(u,'status',{disabled:!disabled},disabled?'恢复账号登录。':'停用全部产品并注销该账号的现有登录。'),'cm-warn');
    const devices=make(side,'div','','cm-box cm-devices');
    const bound=activeDevices(u);
    make(caption(devices,'device','绑定设备'),'span',bound+' / '+l.maxDevices,'cm-total');
    const meter=make(devices,'div','','cm-meter');
    meter.setAttribute('aria-hidden','true');make(meter,'span').style.width=Math.min(100,100*bound/Math.max(1,l.maxDevices))+'%';
    if(!u.devices.length)make(devices,'small','暂无绑定设备');
    for(const d of u.devices){
        const item=make(devices,'div','','cm-device');
        const r=make(item,'div','','cm-line');
        make(r,'b',d.name||'设备');
        if(d.revoked)item.classList.add('cm-unbound');
        const label=d.revoked?'恢复绑定':'解绑';
        button(r,label,()=>change(u,'device',{id:d.id,revoked:!d.revoked},label+' '+d.name+' · '+d.id.slice(-6)+(d.revoked?'':'。此设备将无法登录，直到恢复绑定。')));
        make(item,'small',(d.plugin||'未知产品')+' · '+d.id.slice(-6)+(d.revoked?' · 已解绑':''));
        make(item,'small',d.lastSeen?'上次使用 '+dt(d.lastSeen):'暂无使用记录');
    }
    const tickets=make(side,'section','','cm-box cm-tickets');
    make(caption(tickets,'inbox','客户反馈'),'span',pending(u)?pending(u)+' 待回复':u.tickets.length+' 条','cm-total');
    if(!u.tickets.length)make(tickets,'small','暂无客户反馈');
    for(const t of u.tickets){
        const card=make(tickets,'div','','cm-ticket');
        make(card,'b',t.title);make(card,'small',t.kind+' · '+dt(t.created)+' · '+t.status);make(card,'p',t.body);
        const reply=make(card,'textarea');reply.setAttribute('aria-label','回复 '+t.title);reply.rows=3;reply.maxLength=1800;reply.value=t.reply||'';reply.placeholder='填写给客户的回复';
        button(card,t.reply?'更新回复':'发送回复',()=>{
            if(!reply.value.trim())return say('请填写回复内容。',true);
            change(u,'reply',{id:t.id,text:reply.value.trim(),answered:t.answered||0},'回复「'+t.title+'」\n'+reply.value.trim());
        },'cm-primary');
    }
}
function editAnnouncement(){
    if(root.dataset.screen==='announcement')return;
    const saved=data.announcement||{};
    body.textContent='';root.dataset.screen='announcement';
    nav.querySelector('b').textContent='公告管理';
    nav.querySelector('button').setAttribute('aria-pressed','true');
    const box=make(body,'div','','cm-box cm-announcement');
    const heading=caption(box,'announce','客户版公告');
    make(heading,'span',saved.text?'展示中':'未发布','cm-total');
    make(box,'small','发布后，已登录的客户可在插件顶栏看到这条公告。');
    const editArea=make(box,'div','','cm-compose');
    const entry=make(editArea,'div','','cm-stack'),sample=make(editArea,'div','','cm-sample');
    const field=make(entry,'label','公告类型','cm-field');
    const kind=make(field,'select');
    for(const k of ['新功能','优惠','通知'])make(kind,'option',k).value=k;
    kind.value=saved.kind||'通知';
    const content=make(entry,'label','公告正文','cm-field');
    const counter=make(content,'span','','cm-counter');
    const message=make(content,'textarea');message.rows=5;message.maxLength=180;message.setAttribute('aria-label','公告正文');
    message.value=saved.text||'';message.placeholder='输入公告正文，最多 180 字';
    icon(make(sample,'b','顶栏预览'),'announce');
    const preview=make(sample,'div','','cm-preview');
    const type=make(preview,'span','','cm-kind'),copy=make(preview,'p');
    make(sample,'small','较长的公告会在客户版顶栏循环滚动。');
    function showPreview(){
        type.textContent=kind.value;type.dataset.kind=kind.value;
        copy.textContent=message.value.trim()||'公告内容会显示在这里';
        counter.textContent='还可输入 '+(180-message.value.length)+' 字';
    }
    kind.onchange=message.oninput=showPreview;showPreview();
    const row=make(box,'div','','cm-line cm-publish');
    function submit(remove){
        if(!data.canPublish)return;
        const text=remove?'':message.value.trim();
        if(!remove&&!text)return say('请填写正文。',true);
        if(!confirm(remove?'确定撤下当前公告？':'确定向全部客户发布此公告？\n\n'+kind.value+' · '+text))return;
        task(async()=>{await request('announcement',{kind:kind.value,text,revision:saved.revision||''});await refresh(remove?'已撤下公告':'已发布公告');});
    }
    button(row,'返回',view);
    if(saved.text)button(row,'撤下',()=>submit(true),'cm-warn').disabled=!data.canPublish;
    button(row,'发布公告',()=>submit(false),'cm-primary');
    if(!data.canPublish){
        row.querySelector('.cm-primary').disabled=true;
        make(box,'small','官网公告接口尚未启用，可在此预览。');
    }
    root.scrollTop=0;
}
function view(){
    nav.textContent='';body.textContent='';
    root.scrollTop=0;nav.hidden=!token;root.dataset.screen='login';
    if(!token)return login();
    root.dataset.screen='list';
    make(nav,'b',selected?'客户详情':'授权管理');
    icon(button(nav,'公告',editAnnouncement),'announce');
    icon(button(nav,'刷新',()=>task(()=>refresh())),'refresh');
    icon(button(nav,'退出',()=>{
        try{request('logout').catch(()=>{});}catch(ignore){}
        clear();say('已退出管理台');
    }),'exit');
    const user=data.users.find(u=>u.id===selected);
    if(user){
        root.dataset.screen='details';edit(user);
    }else{
        selected='';nav.querySelector('b').textContent='授权管理';list();root.scrollTop=listTop;
        const last=[...body.querySelectorAll('.cm-user')].find(row=>row.dataset.id===returnTo);
        if(last&&!busy)last.focus({preventScroll:true});
    }
}
document.getElementById('cmSwitch').onclick=function(){
    legacy.hidden=!legacy.hidden;root.hidden=!legacy.hidden;
    this.textContent=legacy.hidden?'旧版后台与申请 ›':'‹ 返回客户管理';
    if(sync)sync.hidden=!legacy.hidden;
    if(!legacy.hidden)window.__adminPanelOnShow();
};
view();
})();
