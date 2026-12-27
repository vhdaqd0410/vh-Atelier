'use strict';
// One immutable, per-user Windows engine shared by Premiere CEP and Resolve.
const fs=require('fs'),path=require('path'),https=require('https');
const crypto=require('crypto'),{spawn}=require('child_process');
const fsp=fs.promises;
const archiveInfo={file:'NVEncC_9.45_x64.7z',size:289371316,sha:'f4eb5f73492685a628219e90ef01e58154319203ca338d191534b865512ea2a7',url:'https://github.com/rigaya/NVEnc/releases/download/9.45/NVEncC_9.45_x64.7z'};
const unzipInfo={file:'7zr.exe',size:600064,sha:'e80db2dad715a6c5adabe292d31ed54e11f4e9b99ca349827b50573b175891bc',url:'https://github.com/ip7z/7zip/releases/download/26.06/7zr.exe'};
const components={
 "NVEncNVOFFRUC.dll": [
  109568,
  "5b19083bc1d3b6f84b680c94d9e9f90c2178fc833c53e4592c484c97e3827dd1"
 ],
 "cudart64_12.dll": [
  584304,
  "f5fb39dab8d8c5e7cf7e6e9b12ec1d27e4a6505a6bce28dd34aa1e9a26b4d9e3"
 ],
 "NVEncNVSDKNGX.dll": [
  378880,
  "39fb1a1692c7670866ec0363421bc54b65bca22e92a93bb8b95cbe2f826bf6f9"
 ],
 "vcruntime140_1.dll": [
  49776,
  "e4e85eea1106d361923995e53a0b961a28d4fb58555f40945003f35e5bf2c273"
 ],
 "swresample-7.dll": [
  492544,
  "3771b896864b7f33cbbb19d981751456bcc7d5296ae362bc34467994cfdd10f6"
 ],
 "avcodec-63.dll": [
  44486144,
  "4ee57ff15e8cbb1317c5c6d9bba6565e85bd6bc4fe2238283090fff8812a8218"
 ],
 "NvOFFRUC.dll": [
  783416,
  "5a0b6701d30709e25e7e5b92ca46b18aab1459160cecd4f629872369d85c8b0a"
 ],
 "avutil-61.dll": [
  2691072,
  "735fcb01b51d52535a170e6db599cc15b1159e6fb319b0b7aef84c8783710217"
 ],
 "avformat-63.dll": [
  5769216,
  "ef188a428e5372d8a96c2736c2130a7c76f66f570f9e9b7b2769584075c6101f"
 ],
 "HWEncVppPreview.exe": [
  149041611,
  "011de9e127582373fc15427c5b26095035bd2953d6d63914fd6f9f8304ef0fc4"
 ],
 "libplacebo-387.dll": [
  17015808,
  "7f0bc1f3bb1c0ac2cb61ae7b8216915808bd24d551f471d6ad48078537236af1"
 ],
 "libvship.dll": [
  29031936,
  "8b2ca846ada197d5dde59f8936601ebee469bebc84880732af11e2742d93ceb5"
 ],
 "vcruntime140.dll": [
  119376,
  "f843cd00d9aff9a902dd7c98d6137639a10bd84904d81a085c28a3b29f8223c1"
 ],
 "nvrtc-builtins64_118.dll": [
  7909888,
  "8642cd940445f0eb79ae73c04b3dfb8c8e61fc3aca191dc2239b28a9cb6964d8"
 ],
 "nnedi3_weights.bin": [
  13574928,
  "27f382430435bb7613deb1c52f3c79c300c9869812cfe29079432a9c82251d42"
 ],
 "avfilter-12.dll": [
  10666496,
  "89bc0942590e879277d7034b941afdab5dcbedfc48d3450fa108cbf06083f2c7"
 ],
 "msvcp140.dll": [
  573008,
  "a030dc2dfd2eca28a9375c92989adf4daf161f988db5e16b9e10678eb0dff4c7"
 ],
 "NVVideoEffects.dll": [
  104560,
  "2fab7e1c13ef28c2ab8f14d9dfacb5062b7b74374035af7466c58458922ec1be"
 ],
 "libvmaf.dll": [
  7537841,
  "11363a0d3062926ba11e0f4b86daf53950d47b3c12283ec777b2f5b2822588c6"
 ],
 "nvVFXVideoFrameGeneration.dll": [
  207321712,
  "f803e891e75b1a1d9d4a42c0fffc208fa48953e6e135ce9493e935bc0044fc97"
 ],
 "NVCVImage.dll": [
  2694256,
  "afd9b7ad335d78663126b315c50c2a8820c474ce6debeda414dd633acead949d"
 ],
 "nvngx_vsr.dll": [
  59120752,
  "3ed97a8f5dd0afd5ceb9e98b3fa9a868a134f74103b3747e9765595606c3f509"
 ],
 "avdevice-63.dll": [
  123392,
  "2e1c8cc6c59e5b90fbb2a2f1cb1cc1d110e1c6fa0c20248c7c7a6a038b828e2a"
 ],
 "nvrtc64_112_0.dll": [
  40629248,
  "7a1d6c894d9db5f043e7cca5ea328bc4f29c45aa7af3f0dd1bde1f31f02b41bd"
 ],
 "libass-9.dll": [
  6567441,
  "e2cb9a03a34a94b8c52be771d633bd94deaeadb291ee90d2153bfcfbe66a83e2"
 ],
 "nvngx_truehdr.dll": [
  3955752,
  "9a80575f247190c05fe80eac0c4baa1d0d4d932348f26808310b5ec4bf9eeb4b"
 ],
 "cudart64_110.dll": [
  466488,
  "edc35e7d0fa3f257bbedfa7888911080c5696acdd40b6187b6dd0173f20759ad"
 ],
 "NVEncC64.exe": [
  234393088,
  "214098c3bc65194ecf69bd81b43b4092aa447716ca4d7c4583338db3a6d35518"
 ]
};
const safeHosts=new Set(['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com']);
const token=()=>crypto.randomBytes(10).toString('hex');
const noProgress=()=>{};
const stopped=()=>Error('已停止');
function check(task){if(task.stop)throw stopped();}
function display(text,percent,job,notify){
 check(job);job.text=text;job.percent=percent;notify(text,percent);
}
function interrupt(job){
 job.stop=true;
 if(job.child)try{job.child.kill();}catch{}
 if(job.requests)for(const req of job.requests)req.destroy(stopped());
}
async function verified(file,size,sha,job){
 check(job);
 const stat=await fsp.lstat(file);
 if(!stat.isFile()||stat.size!==size||stat.isSymbolicLink())throw Error('组件大小不符，请重新安装。');
 const digest=crypto.createHash('sha256');
 for await(const chunk of fs.createReadStream(file)){check(job);digest.update(chunk);}
 if(digest.digest('hex')!==sha)throw Error('组件校验失败，已阻止运行。请重新安装。');
}
function execute(program,args,job,onLine=noProgress,timeout=0){
 check(job);
 return new Promise((resolve,reject)=>{
  let out='',err='',expired=false;
  const child=spawn(program,args,{windowsHide:true,shell:false,cwd:path.dirname(program),stdio:['ignore','pipe','pipe']});
  job.child=child;
  const timer=timeout?setTimeout(()=>{expired=true;child.kill();},timeout):null;
  function done(){
   if(timer)clearTimeout(timer);
   if(job.child===child)job.child=null;
  }
  child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  child.stdout.on('data',v=>{out=(out+v).slice(-64000);if(!job.stop)onLine(v);});
  child.stderr.on('data',v=>{err=(err+v).slice(-96000);if(!job.stop)onLine(v);});
  child.once('error',()=>{done();reject(Error('无法启动 '+path.basename(program)+'，请检查安装和系统权限。'));});
  child.once('close',code=>{
   done();
   if(job.stop)return reject(stopped());
   if(expired)return reject(Error('组件响应超时，请检查驱动后重试。'));
   resolve({code,out,err});
  });
 });
}
function response(url,start,end,job,left=5){
 check(job);
 const target=new URL(url);
 if(left<0||target.protocol!=='https:'||target.port||target.username||target.password||!safeHosts.has(target.hostname))throw Error('组件下载地址无效。');
 return new Promise((resolve,reject)=>{
  const req=https.get(target,{rejectUnauthorized:true,headers:{'User-Agent':'Atelier-RTX/1.0','Accept-Encoding':'identity',Range:'bytes='+start+'-'+end}},res=>{
   if([301,302,303,307,308].includes(res.statusCode)&&res.headers.location){
    res.resume();
    try{resolve(response(new URL(res.headers.location,target).href,start,end,job,left-1));}catch(e){reject(e);}
   }else resolve(res);
  });
  const deadline=setTimeout(()=>req.destroy(Error('下载超时')),120000);
  if(!job.requests)job.requests=new Set();job.requests.add(req);
  req.once('close',()=>{clearTimeout(deadline);job.requests.delete(req);});
  req.setTimeout(30000,()=>req.destroy(Error('连接超时')));
  req.once('error',reject);
 });
}
async function acquire(spec,folder,job,notify){
 const dest=path.join(folder,spec.file);
 if(fs.existsSync(dest)){
  try{await verified(dest,spec.size,spec.sha,job);return dest;}
  catch(e){check(job);await fsp.unlink(dest);}
 }
 const step=8*1024*1024,parts=Math.ceil(spec.size/step),fileAt=i=>dest+'.'+i+'.part';
 let done=0,next=0,failed=false;
 const changed=()=>display('下载 '+spec.file+' · '+Math.floor(done/1048576)+' / '+Math.ceil(spec.size/1048576)+' MB',spec===archiveInfo?Math.floor(80*done/spec.size):81,job,notify);
 async function worker(){
  while(!failed&&next<parts){
   const i=next++,from=i*step,to=Math.min(from+step,spec.size)-1,size=to-from+1;
   const local=fileAt(i);
   check(job);
   const existing=await fsp.lstat(local).catch(()=>null);
   if(existing&&existing.isFile()&&existing.size===size){done+=size;changed();continue;}
   if(existing)await fsp.unlink(local);
   for(let round=0;round<4;round++){
    check(job);if(failed)return;
    const tmp=local+'.'+token();
    try{
     const res=await response(spec.url+(round?'?download=1&part='+i+'&try='+round:''),from,to,job);
     const valid=res.statusCode===206&&res.headers['content-range']==='bytes '+from+'-'+to+'/'+spec.size;
     if(!valid&&!(parts===1&&res.statusCode===200)){res.destroy();throw Error('下载服务未返回正确的片段');}
     const handle=await fsp.open(tmp,'wx');
     let total=0;
     try{
      for await(const chunk of res){
       check(job);if(failed)throw stopped();
       total+=chunk.length;if(total>size)throw Error('下载超出预期大小');
       await handle.writeFile(chunk);
      }
     }finally{await handle.close();}
     if(total!==size)throw Error('文件传输中断');
     await fsp.rename(tmp,local);
     done+=size;changed();break;
    }catch(e){
     await fsp.unlink(tmp).catch(()=>{});check(job);
     if(round===3){failed=true;throw Error('下载未完成，已保留进度。请重试或导入官方组件包。');}
     await new Promise(resolve=>setTimeout(resolve,600*(round+1)));
    }
   }
  }
 }
 const runs=await Promise.allSettled(Array.from({length:Math.min(parts,3)},worker));
 const error=runs.find(s=>s.status==='rejected');if(error)throw error.reason;
 const temp=dest+'.'+token();
 try{
  const output=await fsp.open(temp,'wx');
  try{
   for(let i=0;i<parts;i++){check(job);await output.writeFile(await fsp.readFile(fileAt(i)));}
  }finally{await output.close();}
  try{await verified(temp,spec.size,spec.sha,job);}
  catch(e){if(!job.stop)for(let k=0;k<parts;k++)await fsp.unlink(fileAt(k)).catch(()=>{});throw e;}
  await fsp.rename(temp,dest);
  for(let k=0;k<parts;k++)await fsp.unlink(fileAt(k)).catch(()=>{});
  return dest;
 }finally{await fsp.unlink(temp).catch(()=>{});}
}
async function probe(ffmpeg,file,job){
 const result=await execute(ffmpeg,['-nostdin','-hide_banner','-nostats','-loglevel','info','-progress','pipe:1','-noautorotate','-i',file,'-map','0:v:0','-an','-dn','-c','copy','-f','null','-'],job);
 const input=result.err.split(/Stream mapping:|Output #0/)[0];
 const line=input.split('\n').find(v=>/Video:/.test(v)&&!v.includes('attached pic'))||'';
 const dim=line.match(/\b(\d{2,5})x(\d{2,5})\b/);
 const fps=Number((line.match(/([\d.]+) fps/)||[])[1]);
 const nums=Array.from(result.out.matchAll(/^frame=\s*(\d+)/gm));
 const count=nums.length?Number(nums[nums.length-1][1]):0;
 if(result.code||!dim||!fps||count<2)throw Error('RTX Ultra 仅支持视频，请检查文件或改用其他模型。');
 if(/(?:smpte2084|arib-std-b67)/i.test(line))throw Error('当前 RTX 模式支持 SDR 视频，请先转换 HDR 素材。');
 const audio=Array.from(input.matchAll(/Stream #[^\n]+Audio:\s*([\w-]+)/g),m=>m[1]);
 return {width:Number(dim[1]),height:Number(dim[2]),fps,count,audio,line};
}
function dimensions(w,h,target){
 const edge=Math.min(w,h),sizes=[720,1080,1440,2160];
 const short=target==='auto'?sizes.find(v=>v>edge):target==='2x'?edge*2:Number(target);
 if(!short||(target!=='2x'&&!sizes.includes(short))||short<=edge)throw Error('目标短边需大于原片 '+edge+' 像素，请提高分辨率。');
 const long=Math.round(Math.max(w,h)*short/edge/2)*2;
 if(long>4096||short>2160||short>edge*4)throw Error('超出 RTX 输出范围，请降低目标分辨率。');
 return w<=h?[short,long]:[long,short];
}
function createRTX({home,ffmpeg}={}){
 const local=home||process.env.LOCALAPPDATA;
 if(!local||!path.isAbsolute(local)||!path.isAbsolute(ffmpeg||''))throw Error('未找到本机 RTX 工作目录。');
 const base=path.join(local,'vh-Atelier','RTX-Video'),directory=path.join(base,'NVEnc-9.45-x64');
 const program=path.join(directory,'NVEncC64.exe');
 const known=new Map();
 function installed(){
  try{return Object.keys(components).every(n=>{const stat=fs.lstatSync(path.join(directory,n));return stat.isFile()&&stat.size===components[n][0];});}
  catch{return false;}
 }
 async function inspect(folder,job){
  const files=await fsp.readdir(folder);
  if(files.length!==Object.keys(components).length||files.some(n=>!Object.prototype.hasOwnProperty.call(components,n)))throw Error('RTX 引擎文件不完整，请重新安装。');
  for(const name of files){
   const file=path.join(folder,name),s=await fsp.lstat(file),rev=[s.ino,s.size,s.ctimeMs,s.mtimeMs].join('/');
   if(known.get(file)===rev)continue;
   await verified(file,components[name][0],components[name][1],job);
   known.set(file,rev);
  }
 }
 async function device(task){
  const item=await execute(program,['--check-device'],task,noProgress,20000);
  const match=(item.out+'\n'+item.err).match(/DeviceId #(\d+):\s*([^\r\n]*\bRTX\b[^\r\n(]*)/i);
  if(item.code||!match)throw Error('未检测到可用的 NVIDIA RTX 显卡，请检查显卡和驱动。');
  return {id:match[1],name:match[2].trim()};
 }
 async function install({archive='',extractor='',task={},onProgress=noProgress}={}){
  check(task);
  await fsp.mkdir(base,{recursive:true});
  const lock=path.join(base,'install.lock');
  if(fs.existsSync(lock)){
   let stale=false;
   try{const data=JSON.parse(fs.readFileSync(lock,'utf8'));if(Number.isInteger(data.pid)&&data.pid>0)try{process.kill(data.pid,0);}catch(e){stale=e.code==='ESRCH';}}
   catch{stale=Date.now()-fs.statSync(lock).mtimeMs>60000;}
   if(stale)await fsp.unlink(lock).catch(()=>{});
  }
  try{await fsp.writeFile(lock,JSON.stringify({pid:process.pid}),{flag:'wx'});}
  catch{throw Error('另一个窗口正在安装 RTX 组件，或目录不可写。');}
  const stage=path.join(base,'prepare-'+token());
  const cache=path.join(base,'download-9.45');
  try{
   if(installed()){
    try{await inspect(directory,task);return await device(task);}
    catch(e){if(!/校验|不完整|大小/.test(e.message))throw e;}
   }
   await fsp.mkdir(cache,{recursive:true});
   if(!archive)archive=await acquire(archiveInfo,cache,task,onProgress);
   await verified(archive,archiveInfo.size,archiveInfo.sha,task);
   if(!extractor){
    const nextTo=path.join(path.dirname(archive),unzipInfo.file);
    extractor=fs.existsSync(nextTo)?nextTo:await acquire(unzipInfo,cache,task,onProgress);
   }
   await verified(extractor,unzipInfo.size,unzipInfo.sha,task);
   display('正在安装 RTX 组件',83,task,onProgress);
   await fsp.mkdir(stage);
   const safeTool=path.join(cache,'extract-'+token()+'.exe');
   try{
    await fsp.copyFile(extractor,safeTool,fs.constants.COPYFILE_EXCL);
    await verified(safeTool,unzipInfo.size,unzipInfo.sha,task);
    const result=await execute(safeTool,['x','-y','-bd','-o'+stage,archive],task,noProgress,240000);
    if(result.code!==0)throw Error('解压失败，请确认本机可用空间大于 2 GB。');
   }finally{await fsp.unlink(safeTool).catch(()=>{});}
   display('正在校验 RTX 引擎',94,task,onProgress);await inspect(stage,task);check(task);
   const backup=directory+'.previous-'+token();
   if(fs.existsSync(directory))await fsp.rename(directory,backup);
   try{await fsp.rename(stage,directory);}
   catch(e){if(fs.existsSync(backup))await fsp.rename(backup,directory);throw e;}
   for(const spec of [archiveInfo,unzipInfo])await fsp.unlink(path.join(cache,spec.file)).catch(()=>{});
   const gpu=await device(task);display(gpu.name+' · 已就绪',100,task,onProgress);return gpu;
  }finally{
   await fsp.rm(stage,{recursive:true,force:true}).catch(()=>{});
   await fsp.unlink(lock).catch(()=>{});
  }
 }
 async function run({input,output,target='auto',task={},onProgress=noProgress}){
  check(task);
  if(!path.isAbsolute(input)||!path.isAbsolute(output)||path.extname(output).toLowerCase()!=='.mp4')throw Error('请选择本地视频及 MP4 输出位置。');
  if(fs.existsSync(output))throw Error('输出文件已存在，已保留原文件。');
  if(!installed())throw Error('请先安装 RTX Ultra 组件。');
  if(!fs.existsSync(input)||!(await fsp.stat(input)).isFile())throw Error('源视频不存在，已停止。');
  display('检查 RTX 显卡和视频',1,task,onProgress);await inspect(directory,task);
  const gpu=await device(task),data=await probe(ffmpeg,input,task);
  const [w,h]=dimensions(data.width,data.height,target);
  const folder=path.dirname(output);
  await fsp.mkdir(folder,{recursive:true});
  const temp=await fsp.mkdtemp(path.join(folder,'.atelier-rtx-'));
  const encoded=path.join(temp,'encoded.mp4'),ready=path.join(temp,'ready.mp4');
  const report='RTX VSR Ultra · '+w+' × '+h;
  try{
   const line=v=>{
    const found=v.match(/([\d.]+)%/);
    if(found)display(report,Math.max(3,Math.min(94,Math.round(+found[1]*.91+3))),task,onProgress);
   };
   display(report,3,task,onProgress);
   const args=['-d',gpu.id,'--avhw','-i',input,'--codec','h264','--output-res',w+'x'+h,'--sar','1:1','--vpp-resize','algo=ngx-vsr,vsr-quality=23','--cqp','11','--preset','P5','--output-format','mp4','-o',encoded];
   let result=await execute(program,args,task,line);
   if(result.code!==0&&/decode|codec.*not supported|failed to open.*reader|cuvidCreate|no.*decoder/i.test(result.err)){
    display('切换软件解码 · '+report,3,task,onProgress);
    await fsp.unlink(encoded).catch(()=>{});
    args[2]='--avsw';result=await execute(program,args,task,line);
   }
   const log=result.out+'\n'+result.err;
   if(result.code!==0||!/nvsdk-ngx vsr:\s*quality:\s*23\b/i.test(log)){
    if(/not enough|out of memory|insufficient memory/i.test(log))throw Error('显存或磁盘空间不足，请减小目标尺寸后重试。');
    throw Error('未能启用 RTX VSR Ultra，请检查 NVIDIA 驱动和视频格式。未使用普通缩放替代。');
   }
   const count=log.match(/encoded\s+(\d+) frames/i);
   if(!count||Number(count[1])!==data.count)throw Error('输出帧数与原片不符，未生成成片。');
   display('保留原声并验证成片',96,task,onProgress);
   const remux=['-hide_banner','-v','error','-nostdin','-n','-i',encoded,'-i',input,'-map','0:v:0','-map','1:a?','-c:v','copy'];
   if(data.audio.every(v=>['aac','mp3','alac','ac3','eac3'].includes(v)))remux.push('-c:a','copy');
   else remux.push('-c:a','aac','-b:a','256k');
   remux.push('-movflags','+faststart',ready);
   const merged=await execute(ffmpeg,remux,task);
   if(merged.code!==0)throw Error('音视频合成失败，请检查音轨格式和剩余空间。');
   const actual=await probe(ffmpeg,ready,task);
   if(actual.width!==w||actual.height!==h||actual.count!==data.count||actual.audio.length!==data.audio.length||Math.abs(actual.fps-data.fps)>.05)
    throw Error('成片的尺寸、帧率、帧数或声轨校验失败，未写入目标文件。');
   check(task);
   try{await fsp.link(ready,output);}
   catch(e){if(e.code==='EEXIST')throw Error('输出文件已存在。');await fsp.copyFile(ready,output,fs.constants.COPYFILE_EXCL);}
   if(task.stop){await fsp.unlink(output).catch(()=>{});throw stopped();}
   display('已完成 · '+data.count+' 帧 · '+w+' × '+h,100,task,onProgress);
   return {output,frames:data.count,width:w,height:h,device:gpu.name};
  }finally{await fsp.rm(temp,{recursive:true,force:true}).catch(()=>{});}
 }
 return {installed,install,run,interrupt,archiveURL:archiveInfo.url};
}
module.exports={createRTX};
