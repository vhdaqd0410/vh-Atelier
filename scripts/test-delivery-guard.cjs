// 宿主接口在隔离的 Premiere 对象上执行。不打开或修改真实工程。
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('node:assert/strict');
const root=process.argv[2]||path.resolve(__dirname,'..');
const tracks=[true,false,false].map((mute,i)=>({isMuted:()=>mute,setMute(x){mute=!!x;},name:'A'+(i+1)}));
tracks.numTracks=tracks.length;
const history=[];
const shot=()=>tracks.map(t=>t.isMuted());
const seq={name:'EP01',sequenceID:'sid1',audioTracks:tracks,exportAsMediaDirect(){history.push(shot());return true;}};
const project={path:'Z:/剧甲.prproj',activeSequence:seq,sequences:[seq]};project.sequences.numSequences=1;
const app={project,encoder:{encodeSequence(){history.push(shot());return 'task9';}}};
const ctx={app,File:function(f){this.fsName=f;this.exists=f.endsWith('.epr')||f.endsWith('已校对.srt');},console};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root,'jsx/host.jsx'),'utf8'),ctx);
const target={project:project.path,id:'sid1',seq:'EP01',keep:[0,1]};
const render=(fn,params=target)=>ctx[fn]('Z:/out/EP01.mp4','Z:/p.epr',0,JSON.stringify(params));
assert.match(render('meEnqueueAME'),/^OK:task9/);
assert.deepEqual(history[0],[false,false,true],'仅入队瞬间启用保留音轨');
assert.deepEqual(shot(),[true,false,false],'入队后还原原有静音');
assert.match(render('meExport'),/^OK:/);
assert.deepEqual(history[1],[false,false,true]);
assert.deepEqual(shot(),[true,false,false]);
assert.match(render('meExport',{...target,keep:null}),/^OK:/);
assert.deepEqual(history[2],[true,false,false],'原声版本保留用户当前混音');
for(const delta of [{project:'Z:/剧乙.prproj'},{id:'stale'},{seq:'EP02'},{keep:[0,4]},{keep:[]}]){
    assert.match(render('meEnqueueAME',{...target,...delta}),/^ERR:/);
    assert.equal(history.length,3);
}
for(const channel of ['meExport','meEnqueueAME']){
    assert.match(render(channel,{...target,sidecars:['Z:/已校对.srt']}),/^ERR:.*字幕/,'检查与提交之间新出现的字幕也要保留');
    assert.deepEqual(shot(),[true,false,false]);
    assert.equal(history.length,3);
}
seq.exportAsMediaDirect=()=>{throw Error('渲染失败');};
assert.match(render('meExport'),/^ERR:/);
assert.deepEqual(shot(),[true,false,false],'异常仍要还原');
const save=tracks[2].setMute;
tracks[2].setMute=x=>{if(x)throw Error('锁定');save(x);};
assert.match(render('meEnqueueAME'),/^ERR:/);
assert.deepEqual(shot(),[true,false,false],'部分静音失败也回滚');
assert.equal(history.length,3);
// 用户继续剪另一集，不激活待导出序列，也不动另一集的轨道。
tracks[2].setMute=save;
const other=project.activeSequence={name:'EP02',sequenceID:'sid2',audioTracks:[],end:'130000'};
seq.exportAsMediaDirect=()=>{history.push(shot());return true;};
seq.end=String(254016000000*110);seq.zeroPoint=String(254016000000*3600);
const opened=history.length;
assert.match(render('meExport'),/^OK:/);
assert.equal(history.length,opened+1);assert.equal(project.activeSequence,other);
assert.equal(JSON.parse(ctx.meSeqInfo(JSON.stringify(target)).slice(3)).durationSec,110);
assert.equal(project.activeSequence,other);
const items=list=>Object.assign(list,{numItems:list.length});
const row=(name,offline,disabled=false)=>({name,disabled,projectItem:{nodeId:name,name,isOffline:()=>offline}});
seq.videoTracks=Object.assign([{clips:items([row('正常',false),row('镜头',true),row('镜头',true),row('废片',true,true)])}],{numTracks:1});
tracks[0].clips=items([row('对白',true)]);tracks[1].clips=items([row('音效',false)]);tracks[2].clips=items([row('配乐',true)]);
const review=params=>JSON.parse(ctx.meReviewMedia(JSON.stringify(params)));
const result=review(target);
assert.equal(result.offline,2);assert.deepEqual(result.names,['V1 · 镜头','A1 · 对白']);
assert.equal(review({...target,keep:[1]}).offline,1,'排除未使用音轨');
assert.equal(review({...target,keep:null}).offline,2,'保留用户当前混音');
assert.ok(review({...target,project:'已切工程'}).error);
assert.equal(project.activeSequence,other);
assert.deepEqual(shot(),[true,false,false]);
console.log('PASS PR/AME 单次调用隔离音轨、过期序列拒绝、原混音恢复、失败回退');
