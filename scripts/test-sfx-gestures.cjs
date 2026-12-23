// 独立浏览器、合成波形和模拟宿主。无需真实音效库。
const fs=require('fs'),path=require('path'),assert=require('assert');
const {chromium}=require(process.env.VH_PLAYWRIGHT||'playwright');
const root=process.env.VH_PANEL||path.dirname(__dirname);
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.VH_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
 const p=await browser.newPage({viewport:{width:Number(process.env.VH_WIDTH||385),height:610}});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(3000);
 const html=read('index.html'),toolbar=html.slice(html.indexOf('<div class="sfx-toolbar">',html.indexOf('id="panel-sfx"')),html.indexOf('<!-- 从时间轴采集音效'));
 await p.setContent('<body style="padding:10px;background:#191f27"><div id="panel-sfx">'+toolbar+'<div class="sfx-list" id="sfxList" style="height:200px"></div><div id="sfxStatus"></div></div>');
 for(const f of ['css/atelier.css','css/preferences.css'])await p.addStyleTag({content:read(f)});
 for(const f of ['js/wavesurfer.js','js/clip-select.js'])await p.addScriptTag({content:read(f)});
 const s=read('js/sfx.js');
 await p.addScriptTag({content:[
 'var played=[],sent=[],dragged=[],imported=0,playingPath=null,pendingPlay=null,fileByPath={},busy=false;',
 'function setStatus(msg){sfxStatus.textContent=msg;}function isFav(){return false;}function stopPlayback(){}function formatDur(x){return x.toFixed(2)}function playFrom(...args){played.push(args)}function importToPR(){imported++}',
 'var csInterface={evalScript(n,cb){cb(JSON.stringify({sequenceID:"s",tracks:[{},{},{locked:true}]}))}};',
 'function insertToTimeline(f,a,b,target){sent.push({f,a,b,target})}',
 'function readAsBlob(file,cb){const a=new ArrayBuffer(160044),v=new DataView(a);const str=(off,s)=>[...s].forEach((c,i)=>v.setUint8(off+i,c.charCodeAt(0)));str(0,"RIFF");v.setUint32(4,a.byteLength-8,true);str(8,"WAVEfmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,"data");v.setUint32(40,160000,true);for(let i=0;i<80000;i++)v.setInt16(44+2*i,Math.sin(i*.1)*21000*Math.sin(i*.00032),true);cb(null,new Blob([a],{type:"audio/wav"}));}',
 s.slice(s.indexOf('var rangeButton='),s.indexOf('var SFX_MEM_KEY')),
 s.slice(s.indexOf('function buildItem('),s.indexOf('function readAsBlob(')),
 'var src={name:"脚步 · 急停",ext:"wav",fullPath:"C:/fixtures/脚步.wav"};fileByPath[src.fullPath]=src;var row=buildItem(src);row.style.position="relative";sfxList.appendChild(row);ensureWave(row);',
 'document.addEventListener("dragstart",e=>{dragged.push({types:[...e.dataTransfer.types],path:e.dataTransfer.getData("com.adobe.cep.dnd.file.0")});},true);',
 'row.addEventListener("dragstart",e=>{dragged[dragged.length-1].path=e.dataTransfer.getData("com.adobe.cep.dnd.file.0");});'
 ].join('\n')});
 const ev=fn=>p.evaluate(fn);
 await p.waitForFunction(()=>window.row&&row.__wsReady);
 const box=async s=>p.locator(s).boundingBox();
 const pos=(b,t=.5)=>[b.x+b.width*t,b.y+b.height/2];
 const drag=async(a,b,shift=false)=>{
    if(shift)await p.keyboard.down('Shift');
    await p.mouse.move(...a);await p.mouse.down();await p.mouse.move(...b,{steps:12});await p.mouse.move(...b);await p.mouse.up();
    if(shift)await p.keyboard.up('Shift');
 };
 const wave=await box('.wave'),name=await box('.nm');
 assert(wave.width>40);
 await p.mouse.click(...pos(wave,.25));assert.equal(await ev(()=>played.length),1);
 await drag(pos(wave,.1),pos(wave,.9));assert.equal(await ev(()=>row.__selection.getRange()),null);
 assert.equal(await ev(()=>dragged.at(-1).path),'C:/fixtures/脚步.wav');
 await drag(pos(wave,.1),[pos(wave,.1)[0]+7,wave.y+48],true);assert.equal(await ev(()=>row.__selection.getRange()),null);
 await drag(pos(wave,.8),pos(wave,.2),true);
 const range=await ev(()=>row.__selection.getRange());assert(range&&Math.abs(range.a-2)<.2&&Math.abs(range.b-8)<.2,JSON.stringify(range));
 await drag(pos(name),[220,330]);assert.equal(await ev(()=>dragged.at(-1).path),'C:/fixtures/脚步.wav');assert.equal(await ev(()=>imported),0);
 assert.deepEqual(await ev(()=>row.__selection.getRange()),range);
 await p.keyboard.down('Shift');await p.mouse.move(...pos(wave,.1));await p.mouse.down();await p.mouse.move(...pos(wave,.55),{steps:8});
 await ev(()=>window.dispatchEvent(new Event('blur')));await p.mouse.up();await p.keyboard.up('Shift');
 assert.deepEqual(await ev(()=>row.__selection.getRange()),range);
 assert(await ev(()=>row.querySelector('.wave').draggable));
 assert(await p.getByRole('button',{name:'A3 锁'}).isDisabled());
 const dest=await p.getByRole('button',{name:'A2',exact:true}).boundingBox();
 await drag(pos(await box('.vcs-bar')),pos(dest));
 assert.equal(await ev(()=>sent.length),1);assert.equal(await ev(()=>sent[0].target.track),1);
 assert.equal(await ev(()=>dragged.at(-1).path),'');
 await p.getByText('源监视器 ↗',{exact:true}).click();assert(await ev(()=>sent.at(-1).target.monitor));
 await p.keyboard.press('Escape');assert.equal(await ev(()=>row.__selection.getRange()),null);
 await p.click('#btnSfxRange');await drag(pos(wave,.15),pos(wave,.75));
 assert.equal(await p.getAttribute('#btnSfxRange','aria-pressed'),'false');
 assert(await ev(()=>!!row.__selection.getRange()));
 assert(await ev(()=>document.querySelector('.vh-cut').scrollWidth<=document.querySelector('.vh-cut').clientWidth));
 assert(await ev(()=>document.querySelector('.sfx-toolbar').scrollWidth<=document.querySelector('.sfx-toolbar').clientWidth));
 if(process.env.VH_SHOT)await p.screenshot({path:process.env.VH_SHOT});
 await p.locator('.vh-cut input').first().fill('20');assert(await p.getByText('插入选段',{exact:true}).isDisabled());
 assert(await p.getByText('源监视器 ↗',{exact:true}).isDisabled());
 await ev(()=>row.__selection.dispose());assert.equal(await p.locator('.vh-cut').count(),0);
 assert.deepEqual(errors,[]);console.log('audio gestures passed',root);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
