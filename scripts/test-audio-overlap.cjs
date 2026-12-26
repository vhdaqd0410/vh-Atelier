// 模拟在快搜打开后变化的工程与轨道，所有插入都走实际 JSX。
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path'),assert=require('node:assert/strict');
const root=process.argv[2]||path.resolve(__dirname,'..');
const ctx={File:function(n){this.fsName=n;this.exists=true;},app:{}};
vm.runInNewContext(fs.readFileSync(path.join(root,'jsx/host.jsx'),'utf8'),ctx);
let edits=0,imports=0,cuts=0,locked=false,head=10,found=true,duration=1.75;
const clip=(start,end)=>({start:{seconds:start},end:{seconds:end}});
function track(clips,lock=false){
 clips.numItems=clips.length;
 return {clips,isLocked:()=>lock||locked,insertClip(){edits++;},overwriteClip(){throw Error('不允许覆盖已有片段');}};
}
const tracks=[track([clip(0,10),clip(11,16)]),track([clip(9,11)]),track([]),track([],true)];
tracks.numTracks=tracks.length;
const seq={name:'EP01',sequenceID:'one',audioTracks:tracks,getPlayerPosition:()=>({seconds:head})};
const src={name:'声音',createSubClip:()=>{cuts++;return {name:'选段'}},getInPoint:()=>({seconds:0}),getOutPoint:()=>({seconds:duration})};
const pr=ctx.app.project={activeSequence:seq,documentID:'p1',path:'Z:/甲.prproj',rootItem:{findItemsMatchingMediaPath:()=>found?[src]:[]},
 importFiles(){imports++;found=true;return true;}};
const play=(trackIndex,extra)=>JSON.parse(ctx.sfxInsertToTimelineStr({path:'f.wav',sequenceID:'one',trackIndex,...extra}));
const part={inSec:2.3,outSec:3.3};
found=false;
const hit=play(1);
assert.match(hit.error||'',/占用/,'播放头已有对白');
assert.deepEqual(hit.choices,[2],'无法确认完整时长时只提示后面完全空的音轨');
assert.equal(hit.owner,'p1');assert.equal(hit.sec,10);assert.equal(hit.sequenceID,'one');
assert.deepEqual(play(3).choices,[2]);
assert.match(play(2,{owner:'p2'}).error||'',/工程/);
assert.match(play(2,{expectSec:11}).error||'',/播放头/);
assert.equal(imports,0,'占用时不导入新文件');
assert.match(play(3).error||'',/锁定/);
assert.match(play(0,{...part,outSec:3.5}).error||'',/占用/);
assert.equal(cuts,0,'冲突时不创建子剪辑');
assert.equal(imports,0);
assert.match(play(0).error||'',/A3/,'提示区间内可用的空轨');
assert.equal(edits,0);assert.equal(imports,1);
assert.equal(play(0,part).ok,true,'前一段的尾帧、下一段的起点可以相接');
assert.equal(play(2).ok,true);
assert.equal(edits,2);
duration=NaN;
assert.match(play(0).error||'',/时长/,'区间不确定时不得碰后面的片段');
assert.equal(play(2).ok,true,'末端空轨可以正常使用');
assert.equal(edits,3);
found=false;pr.importFiles=()=>{found=true;pr.documentID='p2';return true;};
assert.match(play(2).error||'',/工程/,'导入时切换到同序列号的其他工程必须中止');
assert.equal(edits,3);
found=false;pr.importFiles=()=>{found=true;locked=true;return true;};
assert.match(play(2).error||'',/锁定/);
assert.equal(edits,3);
console.log('PASS 播放头占用、整段碰撞、精确边界、可用音轨、导入期间换工程和锁轨');
