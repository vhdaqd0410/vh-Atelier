// 所有文件只存在于本次测试创建的目录。旧位置与新产物分开，本机原有结果不会参与测试。
'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),vm=require('vm'),assert=require('node:assert/strict');
const root=process.argv[2]||path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'vh-content-'));
const pro=JSON.parse(fs.readFileSync(path.join(root,'version.json'),'utf8')).channel==='pro';
const home=path.join(temp,'home'),cache=path.join(temp,'temp'),ext=path.join(temp,'extension');
const old=path.join(home,'原克隆目录'),newRoot=path.join(home,'配音和字幕');
const cfg=path.join(ext,'collect','audio-out.json');
for(const dir of [home,cache,old,path.dirname(cfg)])fs.mkdirSync(dir,{recursive:true});
const osMock={homedir:()=>home,tmpdir:()=>cache};
const ctx={window:{},require:n=>n==='os'?osMock:require(n),console,
   document:{readyState:'complete',querySelectorAll:()=>[]},CSInterface:function(){this.getSystemPath=()=>ext;}};
try{
 const run=rel=>vm.runInNewContext(fs.readFileSync(path.join(root,rel),'utf8'),ctx);
 run('js/audio-out.js'); const out=ctx.window.__vhAudioOut;
 const tags=['clone','breeze','vc','duo','sep','music','sfx','sub'];
 for (const tag of tags){
   const actual=out.ensure(tag);
   assert.equal(actual.ok,true,tag);
   assert.ok(actual.dir.startsWith(home+path.sep),tag+' 必须保存在用户可长期保留的目录');
 }
 for (const risk of [cache,path.join(cache,'vc_clone'),ext,path.join(ext,'collect')]){
   assert.equal(out.setDir(risk).ok,false,'临时或插件目录不得作为成品目录');
 }
 fs.writeFileSync(cfg,JSON.stringify({dir:old,unknown:42}));
 assert.equal(out.getDir('clone'),pro?path.join(old,'语音克隆'):old,'保持原有克隆设置');
 assert.equal((pro?out.setDir:out.setRoot)(newRoot).ok,true);
 if(!pro)assert.equal(out.getDir('clone'),old);
 assert.equal(out.getDir('sub'),path.join(newRoot,'字幕'));
 assert.equal(JSON.parse(fs.readFileSync(cfg)).unknown,42,'保留其它配置');
 const source=path.join(cache,'clone_1.wav');
 fs.writeFileSync(source,'first');
 const first=out.saveClone(source,out.getDir('clone'));
 fs.writeFileSync(source,'second');
 const second=out.saveClone(source,out.getDir('clone'));
 assert.notEqual(first,second);assert.equal(fs.readFileSync(first,'utf8'),'first');assert.equal(fs.readFileSync(second,'utf8'),'second');
 // 直接执行 ExtendScript 写字幕、导入和建轨，文件 I/O 落在本次临时测试目录。
 const imports=[],tracks=[];
 const seq={name:'第03集',sequenceID:'03',createCaptionTrack:item=>{tracks.push(item);return true;}};
 ctx.app={project:{path:'D:/甲.prproj',activeSequence:seq,sequences:{0:seq,numSequences:1},
   importFiles:paths=>{imports.push(paths[0]);return true;},rootItem:{findItemsMatchingMediaPath:f=>[{path:f}]}}};
 ctx.Folder=function(dir){this.fsName=dir;this.exists=fs.existsSync(dir);this.create=()=>{fs.mkdirSync(dir,{recursive:true});return true;};};
 ctx.File=function(f){this.fsName=f;this.exists=fs.existsSync(f);this.open=()=>true;
   this.write=text=>{fs.writeFileSync(f,text,{flag:'wx'});return true;};this.close=()=>true;};
 ctx.Date=class extends Date{constructor(){super('2026-01-01T00:00:00.000Z');}};
 run('jsx/host.jsx');
 const write=(projectPath,srt)=>{
   ctx.wsWriteBackPayload={srt,outputDir:out.getDir('sub'),seqName:'第03集',projectPath};
   return JSON.parse(ctx.wsWriteBackStr('03'));
 };
 assert.match(write('D:/乙.prproj','不同工程').error,/切换工程/);
 assert.equal(imports.length,0);
 assert.ok(write('D:/甲.prproj','双语字幕').ok);
 assert.ok(write('D:/甲.prproj','第二版').ok);
 assert.equal(tracks.length,2);assert.notEqual(imports[0],imports[1]);
 assert.equal(path.dirname(imports[0]),out.getDir('sub'));
 assert.equal(fs.readFileSync(imports[0],'utf8'),'双语字幕');
 assert.equal(fs.readFileSync(imports[1],'utf8'),'第二版');
 run('js/tmp-clean.js');
 fs.mkdirSync(path.join(cache,'vc_clone'));
 const linked=path.join(cache,'vc_clone','clone_1.wav');fs.writeFileSync(linked,'old');
 ctx.window.__vhTmp.purge();
 assert.equal(fs.readFileSync(linked,'utf8'),'old');
 fs.writeFileSync(cfg,'{bad');
 assert.equal(out.setDir(old).ok,false,'损坏的历史配置不可直接覆盖');
 assert.equal(fs.readFileSync(cfg,'utf8'),'{bad');
 console.log('PASS',pro?'Pro':'主版','模型成品目录、旧配音路径、同名保护、临时文件清理边界与损坏保护');
}finally{
 if(path.dirname(temp)===os.tmpdir()&&path.basename(temp).startsWith('vh-content-'))fs.rmSync(temp,{recursive:true,force:true});
}
