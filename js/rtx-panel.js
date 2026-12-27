'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 if(!$('atLocal'))return;
 let local=true;
 function tab(next){
  local=next;
  $('atTabLocal').setAttribute('aria-pressed',String(local));
  $('atTabCloud').setAttribute('aria-pressed',String(!local));
  $('atLocal').hidden=!local;
  $('atCloud').hidden=local;
  if(local){
   if(window.AtelierRTXSource && window.__vhClip && typeof require==='function')updateEngine();
  }
  else{
   window.__upscaleAutoLoad?.();
   window.__enhanceOnShow?.();
  }
 }
 $('atTabLocal').onclick=()=>{if(!local)tab(true);};
 $('atTabCloud').onclick=()=>{if(local)tab(false);};
 if(!window.AtelierRTXSource||!window.__vhClip||typeof require!=='function'){
  $('atGo').disabled=true;
  $('atStatus').hidden=false;
  $('atStatus').textContent='请在 Premiere Pro 中打开插件。';
  return;
 }
 const fs=require('fs'),path=require('path'),crypto=require('crypto');
 const root=new CSInterface().getSystemPath('extension'),bridge=window.AtelierRTXSource;
 let engine,job=null,files=[],folder='',completed=[],origin='',current=0,rendering=false;
 const source=$('atSource'),preset=$('atPreset'),target=$('atTarget');
 const message=(text,bad=false)=>{
  const bar=$('atStatus');bar.hidden=!text;bar.textContent=text;bar.classList.toggle('at-error',!!bad);
 };
 const clip=window.__vhClip.mount({seqListId:'atSeqs',refreshBtnId:'atRefresh',grabBtnId:'atGrab',clipInfoId:'atClip',
  srcSelectId:'atSource',onLog:(text,kind)=>message(kind==='ok'?'开始时会重新读取当前区间。':text,kind==='err')});
 const label=(id,text)=>{const node=$(id);node.textContent=text;node.title=text;};
 const guard=fn=>async()=>{try{await fn();}catch(e){message(e.message||String(e),true);}};
 function choose(title,dir=false,many=false,filters=[]){
  const api=window.cep.fs;
  const picked=api.showOpenDialogEx?api.showOpenDialogEx(many,dir,title,'',filters,'','选择'):api.showOpenDialog(many,dir,title,'',filters);
  if(!picked||picked.err||!Array.isArray(picked.data))return [];
  return picked.data.filter(item=>item&&path.isAbsolute(item));
 }
 function updateEngine(){
  if(!engine){
   try{
    const modulePath=path.join(root,'js','rtx-engine.js');
    engine=require(modulePath).createRTX({ffmpeg:path.join(root,'bin','ffmpeg-win32-x64.exe')});
   }catch(e){message('无法加载 RTX 组件，请检查安装文件。'+e.message,true);$('atGo').disabled=true;return;}
  }
  const ready=engine.installed();
  $('atEngine').hidden=ready;$('atGo').disabled=!ready;
 }
 function toggle(running){
  $('atInputs').disabled=running;
  for(const id of ['atInstall','atSide','atImport'])$(id).disabled=running;
  $('atStop').hidden=!running;$('atGo').hidden=running;
  $('atProgress').hidden=!running;$('atProgress').value=0;
  $('atStop').disabled=false;$('atStop').textContent='停止';
 }
 function interrupt(){
  if(!job)return;
  engine.interrupt(job);
  $('atStop').disabled=true;
  message(rendering?'正等待当前序列导出完成，之后停止。':'正在停止…');
 }
 $('atStop').onclick=interrupt;
 window.addEventListener('unload',()=>{if(job)engine.interrupt(job);},{once:true});
 const run=work=>guard(async()=>{
  if(job||!engine)return;
  const task=job={};toggle(true);message('');
  try{await work(task);}
  catch(e){message(task.stop?'已停止，保留已完成的文件。':e.message,!task.stop);}
  finally{job=null;toggle(false);updateEngine();}
 });
 function progress(text,n){
  if(!job||job.stop)return;
  message((current?current+' · ':'')+text);
  $('atProgress').value=n;
 }
 const install=localPackage=>run(async task=>{
  const archive=localPackage?choose('选择 NVEncC_9.45_x64.7z',false,false,['7z'])[0]:'';
  if(localPackage&&!archive)return;
  const gpu=await engine.install({task,archive,onProgress:progress});
  message(gpu.name+' · 已就绪');
 });
 $('atInstall').onclick=install(false);
 $('atSide').onclick=install(true);
 $('atPick').onclick=guard(()=>{
  const picked=choose('选择要提升清晰度的视频',false,true,['mp4','mov','mkv','avi','m4v','webm','ts','mxf']);
  if(picked.length){files=Array.from(new Set(picked));label('atFile',files.length>1?'已选择 '+files.length+' 个视频':path.basename(files[0]));$('atFile').title=files.join('\n');}
 });
 $('atFolder').onclick=guard(()=>{
  const dir=choose('选择超分结果目录',true)[0];
  if(dir){folder=dir;label('atDir',dir);$('atDefault').hidden=false;}
 });
 $('atDefault').onclick=()=>{folder='';label('atDir','工程目录 / 超分结果');$('atDefault').hidden=true;};
 source.onchange=guard(async()=>{
  const full=source.value==='timeline',file=source.value==='file';
  $('atPickLine').hidden=!file;$('atFull').hidden=!full;$('atPart').hidden=full||file;
  $('atPresetLine').hidden=file;clip.clearClip();
  message('');
  if(!file&&!full)label('atClip',source.value==='inout'?'按 I / O 设置序列入出点':'在时间轴选中片段');
  if(file)return;
  const prev=preset.value;
  preset.replaceChildren();
  const list=bridge.presets();
  for(const item of list)preset.add(new Option(item.name,item.full));
  if(!list.length)preset.add(new Option('选择本机的 .epr 预设…',''));
  if(prev&&list.some(v=>v.full===prev))preset.value=prev;
  preset.add(new Option('从文件选择预设…','custom'));
  if(full)await clip.refreshSeqs(true);
 });
 function choosePreset(){
  const picked=choose('选择无字幕 H.264 导出预设',false,false,['epr'])[0];
  if(!picked){preset.selectedIndex=0;return false;}
  preset.add(new Option(path.basename(picked),picked),0);preset.selectedIndex=0;return true;
 }
 preset.onchange=guard(()=>{if(preset.value==='custom')choosePreset();});
 async function inputs(){
  if(source.value==='file'){
   if(!files.length)throw Error('请先选择视频。');
   return files.map(input=>({input,name:path.parse(input).name}));
  }
  if((!preset.value||preset.value==='custom')&&!choosePreset())throw Error('请选择导出预设。');
  if(source.value==='timeline'){
   const names=clip.getCheckedSeqs();
   if(!names.length)throw Error('请勾选要处理的序列。');
   if(new Set(names).size!==names.length)throw Error('所选序列有重名，请先在 PR 中区分序列名称。');
   return names.map(name=>({name}));
  }
  const info=await clip.grab(true),range=clip.normalized();
  if(!info||!range?.seqName)throw Error('未能读取区间，请确认当前选区或入出点。');
  if(source.value==='inout'){range.startSec=info.inSec;range.endSec=info.outSec;}
  if(!Number.isFinite(range.startSec)||!Number.isFinite(range.endSec)||range.startSec<0||range.endSec<=range.startSec)throw Error('区间无效，请重新选择。');
  return [{name:range.seqName,range}];
 }
 function outputName(dir,name){
  const stem=name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/[. ]+$/,'').slice(0,85)||'视频';
  let n=1,out;
  do{out=path.join(dir,stem+'_RTX'+(n===1?'':'_'+n)+'.mp4');n++;}while(fs.existsSync(out));
  return out;
 }
 $('atGo').onclick=run(async task=>{
  const project=await bridge.project().catch(()=>'');
  const list=await inputs();
  const dir=folder||await bridge.folder();
  if(!dir||!path.isAbsolute(dir))throw Error('请选择输出目录。');
  await fs.promises.mkdir(dir,{recursive:true});
  origin=project;
  completed=[];$('atResult').hidden=true;$('atReady').replaceChildren();
  try{
   for(let i=0;i<list.length;i++){
    if(task.stop)throw Error('已停止');
    const item=list[i];let input=item.input,tmp='';
    const output=outputName(dir,item.name);current=(i+1)+' / '+list.length;
    try{
     if(!input){
      if(origin&&!await bridge.same(origin))throw Error('工程已切换，停止后续导出。');
      progress('正在导出 '+item.name,0);
      tmp=await fs.promises.mkdtemp(path.join(dir,'.atelier-src-'));
      input=path.join(tmp,'source-'+crypto.randomBytes(5).toString('hex')+'.mp4');
      rendering=true;
      try{await bridge.exportVideo(item.name,preset.value,input,item.range,origin);}finally{rendering=false;}
     }
     await engine.run({task,input,output,target:target.value,onProgress:progress});
     completed.push(output);
     const row=document.createElement('div');
     row.textContent=path.basename(output);row.title=output;$('atReady').appendChild(row);
     $('atResult').hidden=false;
    }finally{
     if(tmp){
      if(input)await fs.promises.unlink(input).catch(()=>{});
      await fs.promises.rmdir(tmp).catch(()=>{});
     }
    }
   }
   message('已完成 '+completed.length+' 个视频，可导入 PR 素材箱。');
  }finally{current=0;}
 });
 $('atReveal').onclick=guard(()=>{
  if(!completed.length)return;
  const child=require('child_process').spawn('explorer.exe',['/select,'+completed[0]],{windowsHide:true});
  child.on('error',()=>message('无法打开目录，请检查输出位置。',true));
 });
 $('atImport').onclick=guard(async()=>{
  if(!completed.length||job)return;
  if(completed.some(file=>!fs.existsSync(file)))throw Error('结果文件已移动，请检查输出目录。');
  if(origin&&!await bridge.same(origin))throw Error('工程已切换，请先回到原工程。');
  $('atImport').disabled=true;
  try{
   const result=await bridge.importFiles(completed.slice());
   if(!result?.ok)throw Error(result?.error||'请先打开 PR 工程。');
   const failed=(result.imported||[]).filter(name=>/\((失败|不存在)\)$/.test(name));
   if(failed.length)throw Error('有 '+failed.length+' 个视频未导入，请检查文件和素材箱。');
   message('已导入「本地超分」素材箱。');
  }finally{$('atImport').disabled=false;}
 });
 window.addEventListener('focus',()=>{if(local&&!job)updateEngine();});
 updateEngine();
})();
