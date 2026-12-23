// 仅限主插件。管理员会话只保留在当前面板内存。
(function(){
'use strict';
const root=document.getElementById('cmRoot'),legacy=document.getElementById('adLegacy');
if(!root)return;
const make=(p,tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text||'';if(cls)n.className=cls;p.appendChild(n);return n;};
let token='',data={users:[],products:[]},selected='',filter='',query='',busy=false,timeout;
const nav=make(root,'div','','cm-line'),body=make(root,'div'),notice=make(root,'div','','cm-notice');
notice.setAttribute('role','status');
function say(s,error=false){notice.textContent=s;notice.classList.toggle('cm-error',error);}
function button(p,text,fn,cls){
    const b=make(p,'button',text,cls);b.type='button';b.onclick=()=>{if(!busy)fn();};return b;
}
function input(p,label,type='text',value=''){
    const wrap=make(p,'label',label);
    const n=make(wrap,'input');n.type=type;n.value=value;return n;
}
function clear(){
    token='';clearTimeout(timeout);selected='';query='';filter='';data={users:[],products:[]};view();
}
function request(action,payload){
    const link=require(require('path').join(process.env.LOCALAPPDATA,'AtelierPrivate','client.cjs'));
    return link.request('/manage/'+action,payload||{},token);
}
async function task(fn){
    if(busy)return;
    busy=true;body.setAttribute('inert','');say('正在连接授权服务…');
    try{await fn();}
    catch(e){
        if(e.status===401||e.status===403)clear();
        say(e.code==='MODULE_NOT_FOUND'?'本机管理连接未配置。':e.message,true);
    }finally{body.removeAttribute('inert');busy=false;}
}
async function refresh(message='已同步'){
    const next=await request('overview');
    if(!token)return;
    data=next;view();say(message+' · '+new Date().toLocaleTimeString());
}
function login(){
    const form=make(body,'form','','cm-box');
    make(form,'h3','管理员登录');
    make(form,'p','使用现有管理员账号。客户授权和工单连接真实服务器。');
    const user=input(form,'管理员账号','text','admin'),pwd=input(form,'密码','password');
    pwd.autocomplete='off';user.required=pwd.required=true;
    const go=make(form,'button','登录客户管理','cm-primary');go.type='submit';
    form.onsubmit=e=>{
        e.preventDefault();
        task(async()=>{
            const values={username:user.value.trim(),password:pwd.value};pwd.value='';
            const session=await request('login',values);
            token=session.token;
            timeout=setTimeout(()=>{clear();say('管理会话到期，请重新登录。');},1800000);
            view();await refresh();
        });
    };
    make(body,'small','仅在本机使用 · 30 分钟后自动退出。');
}
const dt=t=>t?new Date(t).toLocaleString('zh-CN',{hour12:false}):'长期';
const states={none:'未授权',active:'正常',paused:'已暂停',revoked:'已撤销',expired:'已到期'};
function state(u){return u.status==='disabled'?'账号停用':states[u.license?.state||'none']||'未知';}
const pending=u=>u.tickets.filter(t=>!t.reply).length;
function list(){
    const tools=make(body,'div','','cm-line');
    tools.classList.add('cm-search');
    const search=make(tools,'input');search.placeholder='搜索邮箱、昵称或备注';search.value=query;
    const rows=make(body,'div','','cm-results');
    const n=data.users.reduce((v,u)=>v+pending(u),0);
    button(tools,filter?'查看全部':'待回复 '+n,()=>{filter=filter?'':'todo';listView();},filter?'cm-primary':'');
    function draw(){
        rows.textContent='';
        const users=data.users.filter(u=>(!filter||pending(u))&&[u.email,u.nickname,u.license?.note].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
        make(rows,'small','共 '+users.length+' 位客户');
        for(const u of users){
            const b=button(rows,'',()=>{selected=u.id;view();},'cm-box cm-user');
            const line=make(b,'span','','cm-line');
            make(line,'b',u.nickname||u.email);make(line,'em',state(u),state(u)==='正常'?'':'cm-warn');
            if(u.nickname)make(b,'small',u.email);
            const l=u.license;
            if(l?.note)make(b,'span',l.note,'cm-note');
            make(b,'small',l?(l.plan||'未命名')+' · '+dt(l.expiresAt)+' · 设备 '+u.devices.filter(x=>!x.revoked).length+'/'+l.maxDevices:'尚未开通');
            if(pending(u))make(b,'em',pending(u)+' 条反馈待回复');
        }
    }
    function listView(){view();}
    search.oninput=()=>{query=search.value;draw();};draw();
}
function change(u,action,payload,description){
    if(!confirm(u.email+'\n\n'+description+'\n\n确认将变更提交到真实服务器？'))return;
    task(async()=>{
        await request(action,{...payload,userId:u.id,revision:u.revision});
        try{await refresh('已保存');}catch(e){say('已提交，请刷新核对最新状态。',true);}
    });
}
function edit(u){
    const l=u.license||{plan:'Pro',plugins:[],maxDevices:1,expiresAt:0};
    const head=make(body,'div','','cm-line');
    button(head,'‹ 客户',()=>{selected='';view();});
    make(head,'b',u.nickname?u.nickname+' · '+u.email:u.email);make(head,'em',state(u));
    const box=make(body,'div','','cm-box');
    make(box,'h3','产品与授权');
    const note=input(box,'授权备注 · 仅管理员可见','text',l.note||'');
    note.maxLength=200;note.placeholder='填写客户来源、沟通记录等';
    note.readOnly=!data.canEditNote;
    if(note.readOnly)make(box,'small','当前网关支持查看备注，编辑请用旧版后台。');
    const products=new Map(data.products.map(p=>[p.id,p.label]));
    l.plugins.forEach(id=>{if(!products.has(id))products.set(id,id);});
    function check(parent,name,on){
        const label=make(parent,'label','','cm-check'),c=make(label,'input');
        c.type='checkbox';c.checked=on;make(label,'span',name);return c;
    }
    const choices=[];
    for(const [id,title] of products){
        choices.push([id,check(box,title,l.plugins.includes(id))]);
    }
    if(!l.plugins.length)make(box,'small','请明确选择产品。PR 客户版要求单独开通。');
    const row=make(box,'div','','cm-line');
    const plan=input(row,'套餐','text',l.plan||'Pro'),count=input(row,'设备上限','number',l.maxDevices);
    count.min='1';count.max='999';plan.maxLength=30;
    const options=make(box,'div','','cm-line');
    const trial=check(options,'试用',l.trial),forever=check(options,'长期',!l.expiresAt);
    const expiry=input(box,'到期时间 · 本机时区','datetime-local');
    const local=t=>{const a=new Date(t);return new Date(t-a.getTimezoneOffset()*60000).toISOString().slice(0,16);};
    const initial=l.expiresAt?local(l.expiresAt):'';
    expiry.value=initial;expiry.disabled=forever.checked;
    forever.onchange=()=>{expiry.disabled=forever.checked;};
    const actions=make(box,'div','','cm-line');
    for(const days of [30,365])button(actions,'+'+days+' 天',()=>{
        const start=Math.max(Date.now(),Date.parse(expiry.value)||0);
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
    const status=make(box,'div','','cm-line');
    const paused=l.state==='paused',disabled=u.status==='disabled';
    if(u.license&&l.state!=='revoked')button(status,paused?'恢复授权':'暂停授权',()=>change(u,'pause',{paused:!paused},paused?'恢复授权，仍受原到期时间限制。':'暂停此账号的全部产品授权。'));
    button(status,disabled?'启用账号':'停用账号',()=>change(u,'status',{disabled:!disabled},disabled?'恢复账号登录。':'停用全部产品并注销该账号的现有登录。'),'cm-warn');
    const devices=make(body,'div','','cm-box');
    make(devices,'h3','设备绑定 · '+u.devices.filter(d=>!d.revoked).length+' / '+l.maxDevices);
    if(!u.devices.length)make(devices,'small','暂无绑定设备');
    for(const d of u.devices){
        const r=make(devices,'div','','cm-line');
        make(r,'b',(d.name||'设备')+' · '+d.id.slice(-6));
        const label=d.revoked?'恢复绑定':'解绑';
        button(r,label,()=>change(u,'device',{id:d.id,revoked:!d.revoked},label+' '+d.name+' · '+d.id.slice(-6)+(d.revoked?'':'。此设备将无法登录，直到恢复绑定。')));
        make(devices,'small',(d.plugin||'未知产品')+' · '+(d.lastSeen?dt(d.lastSeen):'未记录'));
    }
    make(body,'h3','客户反馈 · '+u.tickets.length);
    for(const t of u.tickets){
        const card=make(body,'div','','cm-box');
        make(card,'b',t.title);make(card,'small',t.kind+' · '+dt(t.created)+' · '+t.status);make(card,'p',t.body);
        const reply=make(card,'textarea');reply.rows=3;reply.maxLength=1800;reply.value=t.reply||'';reply.placeholder='填写给客户的回复';
        button(card,t.reply?'更新回复':'发送回复',()=>{
            if(!reply.value.trim())return say('请填写回复内容。',true);
            change(u,'reply',{id:t.id,text:reply.value.trim(),answered:t.answered||0},'回复「'+t.title+'」\n'+reply.value.trim());
        },'cm-primary');
    }
}
function editAnnouncement(){
    body.textContent='';
    const saved=data.announcement||{};
    const box=make(body,'div','','cm-box');
    make(box,'h3','客户版公告');
    make(box,'small','发布后显示在所有已登录客户的顶栏，可随时撤下。');
    const kind=make(box,'select');
    for(const k of ['新功能','优惠','通知'])make(kind,'option',k).value=k;
    kind.value=saved.kind||'通知';
    const message=make(box,'textarea');message.rows=3;message.maxLength=180;
    message.value=saved.text||'';message.placeholder='输入公告正文，最多 180 字';
    const preview=make(box,'p','','cm-preview');
    function showPreview(){preview.textContent=kind.value+'  ·  '+(message.value.trim()||'公告预览');}
    kind.onchange=message.oninput=showPreview;showPreview();
    const row=make(box,'div','','cm-line');
    function submit(remove){
        const text=remove?'':message.value.trim();
        if(!remove&&!text)return say('请填写正文。',true);
        if(!confirm(remove?'确定撤下当前公告？':'确定向全部客户发布此公告？\n\n'+preview.textContent))return;
        task(async()=>{await request('announcement',{kind:kind.value,text,revision:saved.revision||''});await refresh(remove?'已撤下公告':'已发布公告');});
    }
    button(row,'返回',view);
    if(saved.text)button(row,'撤下',()=>submit(true),'cm-warn');
    button(row,'发布公告',()=>submit(false),'cm-primary');
    if(!data.canPublish){
        row.querySelector('.cm-primary').disabled=true;
        make(box,'small','官网公告接口尚未启用，可在此预览。');
    }
    root.scrollTop=0;
}
function view(){
    nav.textContent='';body.textContent='';
    make(nav,'b','客户管理');if(!token)return login();
    button(nav,'公告',editAnnouncement);
    button(nav,'刷新',()=>task(()=>refresh()));
    button(nav,'退出',()=>{request('logout').catch(()=>{});clear();say('已退出管理台');});
    const user=data.users.find(u=>u.id===selected);
    if(user)edit(user);else list();
    root.scrollTop=0;
}
document.getElementById('cmSwitch').onclick=function(){
    legacy.hidden=!legacy.hidden;root.hidden=!legacy.hidden;
    this.textContent=legacy.hidden?'旧版后台与申请 ›':'‹ 返回客户管理';
    if(!legacy.hidden)window.__adminPanelOnShow();
};
view();
})();
