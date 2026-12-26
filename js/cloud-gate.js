// 第三方视频服务。打开插件、切换面板、读取本机账户均不触发联网。
(function () {
    'use strict';
    const $=id=>document.getElementById(id);
    const box=$('enService');
    if(!box)return;
    const host='subtitle.zztianqiao.com';
    const connect=$('enConnect'), note=$('enNetworkNote');
    const pro=box.hasAttribute('data-customer');
    let mode='', checking=false, retired=false, owner='', probe;
    function profile(){
        if(!pro)return 'personal';
        try{
            const user=window.ProClient?.account?.userId;
            return user ? require('crypto').createHash('sha256').update('atelier/cloud/'+String(user)).digest('hex').slice(0,32) : '';
        }catch(e){return '';}
    }
    function connected(){
        return !retired && !!mode && !!owner && owner===profile() && !document.documentElement.hasAttribute('data-locked');
    }
    function ensure(){
        if(connected())return true;
        box.scrollIntoView({block:'nearest'});
        connect.focus({preventScroll:true});
        note.textContent='请先点击「连接超分站」。';
        return false;
    }
    function options(extra){
        const env=Object.assign({},process.env,{VH_EN_PROFILE:profile(),VH_EN_NETWORK:connected()?mode:'',
            PYTHONIOENCODING:'utf-8',PYTHONDONTWRITEBYTECODE:'1'});
        return Object.assign({windowsHide:true,env:env},extra);
    }
    function activate(choice){
        if(retired || mode || !profile() || document.documentElement.hasAttribute('data-locked'))return;
        owner=profile();mode=choice;
        box.dataset.connection=choice;
        connect.hidden=true;
        note.textContent=choice==='verified'?'本次连接已启用':'本次使用 HTTP · 请勿上传保密素材';
        window.dispatchEvent(new CustomEvent('vh:cloudConnected'));
    }
    function tryTLS(){
        if(checking||mode||retired)return;
        if(!profile()){note.textContent='账号信息未就绪，请稍后再试。';return;}
        checking=true;connect.disabled=true;
        note.textContent='正在检查站点 HTTPS 连接，未发送账号和素材…';
        let ended=false;
        const timer=setTimeout(()=>finish(false),8000);
        function finish(ok){
            if(ended)return;
            ended=true;checking=false;clearTimeout(timer);
            if(probe)probe.destroy();
            if(retired)return;
            connect.disabled=false;
            if(ok)activate('verified');
            else note.textContent='未建立 HTTPS 连接，未发送账号或素材。请稍后重试或向服务方确认。';
        }
        try{
            probe=require('https').request({protocol:'https:',hostname:host,path:'/',method:'HEAD',rejectUnauthorized:true},res=>{
                res.resume();
                finish(res.statusCode>=200&&res.statusCode<300);
            });
            probe.once('error',()=>finish(false));probe.end();
        }catch(e){finish(false);}
    }
    function confirmUpload(detail){
        if(!ensure())return false;
        const risk=mode==='legacy-once'?'\n当前为 HTTP 旧站，登录信息和任务数据存在被读取、篡改的风险。':'';
        return window.confirm('确认发送给第三方处理？\n\n'+detail+'\n接收方 '+host+'。提交后会上传导出的视频，可能扣除第三方余额。请确认已获得素材授权。'+risk);
    }
    function confirmLegacy(){
        if(checking||mode||retired)return;
        if(!profile()){note.textContent='账号信息未就绪，请稍后再试。';return;}
        const accepted=window.confirm('本次连接超分站？\n\n'+host+' 使用 HTTP。账号和任务信息在传输中可能被读取或篡改。请使用独立密码，勿上传保密素材。\n\n确认后查询余额和任务，暂不上传视频。');
        if(accepted)activate('legacy-once');
    }
    // 明确选择旧站才调用兼容入口。安全站点验证失败时不自动切换协议。
    connect.onclick=box.dataset.service==='legacy'?confirmLegacy:tryTLS;
    window.addEventListener('unload',function(){retired=true;mode='';if(probe)probe.destroy();},{once:true});
    window.VHCloudGate={ensure,connected,options,profile,confirmUpload,
        url:()=> (connected()&&mode==='legacy-once'?'http':'https')+'://'+host};
})();
