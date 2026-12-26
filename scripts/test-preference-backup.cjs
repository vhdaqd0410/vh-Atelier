// 只在临时目录加载主面板设置。不要读取用户的 CEP 目录。
'use strict';
const fs=require('fs'), path=require('path'), os=require('os'), vm=require('vm'), assert=require('assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'vh-settings-qa-'));
const file=path.join(root,'collect','PPRO-25','panel-preferences.v1.json');
const source=process.argv[2]||path.resolve(__dirname,'../js/preference-backup.js');
const code=fs.existsSync(source)?fs.readFileSync(source,'utf8'):'';
function boot(values={},version='25.5.0',id='com.vh.atelier.panel',blocked=false) {
    const listeners={};
    const ctx={console,require,CSInterface:function(){return {getExtensionID:()=>id,getSystemPath:()=>root,getHostEnvironment:()=>({appVersion:version})}},
        SystemPath:{EXTENSION:'extension'},setInterval:f=>{listeners.tick=f},addEventListener:(n,f)=>{listeners[n]=f}};
    ctx.window=ctx;
    if(blocked)Object.defineProperty(ctx,'localStorage',{configurable:true,get(){throw Error('storage denied')}});
    else ctx.localStorage={getItem:k=>Object.hasOwn(values,k)?values[k]:null,setItem:(k,v)=>{values[k]=v},removeItem:k=>{delete values[k]}};
    vm.runInNewContext(code,ctx);
    return {ls:ctx.localStorage,flush:()=>listeners.pagehide?.(),tick:()=>listeners.tick?.()};
}
try {
    const values={pr_me_versions_v1:'[{"name":"净版"}]',pr_me_manifest:'1',pr_me_subtitle_cfg:'{"enabled":true}',sfxDir:'D:/effects',mllibDir:'D:/music',vh_script_recent:JSON.stringify([{path:'episode.docx'}]),vh_media_roots:'["D:/"]',vh_script_reading:'{"path":"episode.docx","ep":2}',vh_script_marks:'{"A":["episode.docx"]}'};
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,JSON.stringify({product:'com.vh.atelier',schema:1,values:{...values,unrelated:'NEVER',session:'NEVER'}}));
    const a=boot();
    for(const [k,v] of Object.entries(values))assert.equal(a.ls.getItem(k),v,k+' should be recovered on empty CEP storage');
    assert.equal(a.ls.getItem('session'),null);assert.equal(a.ls.getItem('unrelated'),null);
    a.ls.setItem('mllibDir','E:/切换音乐');a.ls.removeItem('vh_script_reading');
    a.ls.setItem('api_key','NEVER');a.tick();a.flush();
    assert(!fs.readFileSync(file,'utf8').includes('NEVER'));
    const next=boot({sfxDir:'E:/新音效',vh_media_roots:'[]'});
    assert.equal(next.ls.getItem('sfxDir'),'E:/新音效');
    assert.equal(next.ls.getItem('vh_media_roots'),'[]');
    assert.equal(next.ls.getItem('mllibDir'),'E:/切换音乐');
    assert.equal(next.ls.getItem('vh_script_reading'),null);
    next.flush();
    assert.equal(boot({},'26.0.0').ls.getItem('sfxDir'),null);
    assert.equal(boot({},'25.5','com.vh.atelier.pro.panel').ls.getItem('sfxDir'),null);
    const blocked=boot({},'25.5','com.vh.atelier.panel',true);
    assert.equal(blocked.ls.getItem('sfxDir'),'E:/新音效');
    const before=fs.readFileSync(file);
    fs.writeFileSync(file,'{unreadable');
    const bad=boot({mllibDir:'ok'});bad.flush();
    assert.equal(bad.ls.getItem('mllibDir'),'ok');assert.equal(fs.readFileSync(file,'utf8'),'{unreadable');
    fs.writeFileSync(file,before);
    console.log('PASS preference recovery, newer values, edits, intentional removal, profile + product isolation, blocked storage and damaged backup');
}finally{
    if(path.dirname(root)===os.tmpdir()&&path.basename(root).startsWith('vh-settings-qa-'))fs.rmSync(root,{recursive:true,force:true});
}