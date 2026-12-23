// 在隔离的 JS 环境验证主面板、快捷键和 JSX。不会启动 Premiere 或写用户数据。
const fs=require('fs'),vm=require('vm'),path=require('path'),assert=require('assert');
const load=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const hx=load('jsx/host.jsx').split('function sfxInsertToTimelineStr(')[1].split('function sfxImportToBinStr')[0];
const calls=[],sub={name:'片段'},src={name:'原件',createSubClip(...args){calls.push(args);return sub;}};
let found=[],locked=false,imported=0,head=12.5;
const track={isLocked:()=>locked,insertClip(...args){calls.push(args);}};
const seq={getPlayerPosition:()=>({seconds:head}),audioTracks:{0:track,1:track,numTracks:2}};
const project={activeSequence:seq,rootItem:{findItemsMatchingMediaPath:(name,ignore)=>{
    assert.strictEqual(ignore,1);return found;
}},importFiles(){imported++;found=[src];return true;}};
const host={app:{project},File:function(n){this.exists=!!n;this.fsName=n;}};
vm.runInNewContext('function sfxInsertToTimelineStr('+hx,host);
const cs={evalScript:(s,cb)=>cb(vm.runInNewContext(s,host))};
const tools={window:{},require:name=>name==='fs'?{existsSync:()=>false}:require(name),
    SystemPath:{},CSInterface:function(){this.getSystemPath=()=>'';}};
vm.runInNewContext(load('js/audio-actions.js'),tools);
const h=tools.window.VHKeys;
assert.strictEqual(Object.keys(h.actions).length,23);
assert(h.binding('Ctrl+F2')&&!h.binding('Alt+F4')&&!h.binding('Ctrl+S')&&!h.binding('F3'));
const file='D:\\特效\\试音(1)".wav';
function insert(a,b){
    let result;
    h.insert(cs,'sfx',file,a,b,r=>{result=r;});
    return result;
}
project.activeSequence=null;
assert(insert().error);project.activeSequence=seq;
locked=true;assert(insert().error);locked=false;
head=NaN;assert(insert().error);head=12.5;
assert(insert(1,1.01).error);assert(insert(1,null).error);
assert.strictEqual(imported,0);
const result=insert(1,1.05);
assert(result.ok&&result.ranged&&result.trackIndex===1);
assert.deepStrictEqual(calls[0].slice(1),['254016000000','266716800000',1,0,1]);
assert.deepStrictEqual(calls[1],[sub,'3175200000000',-1,1]);
head=0;assert(insert().ok);
assert.deepStrictEqual(calls[2],[src,'0',-1,1]);assert.strictEqual(imported,1);
assert(JSON.parse(host.sfxInsertToTimelineStr({path:file,trackIndex:3})).error);
host.sfxInsertPayload={path:file,positionSec:13};
assert.strictEqual(JSON.parse(host.sfxInsertToTimelineStr()).positionSec,13);
src.createSubClip=()=>null;assert(insert(1,4).error);assert.strictEqual(calls.length,4);
let done;
h.insert({evalScript:(_,cb)=>done=cb},'musiclib',file,null,null,()=>{});
assert(insert().error);done('EvalScript error.');assert(insert().ok);
console.log('[OK] 23 个动作、快捷键过滤、定位与锁轨、子剪辑、原件复用、兼容调用及连续提交');

// 音效库新交互。源监视器不要求打开序列，音轨拖放需锁定序列身份。
let opened;
host.app.sourceMonitor={openProjectItem(x){opened=x;return 0;}};
src.createSubClip=(...args)=>{calls.push(args);return sub;};
function route(target){
    let result;
    h.insert(cs,'sfx',file,0.4,1.2,v=>result=v,target);
    return result;
}
project.activeSequence=null;
assert(route({monitor:true}).opened);assert.strictEqual(opened,sub);
project.activeSequence=seq;seq.sequenceID='first';
const count=calls.length;
assert(route({track:0,sequenceID:'previous'}).error);assert.strictEqual(calls.length,count);
assert(route({track:0,sequenceID:'first'}).ok);
assert.deepStrictEqual(calls[calls.length-1],[sub,'0',-1,0]);
assert.strictEqual(imported,1);
console.log('[OK] 选段打开源监视器、跨序列防误插、指定播放头音轨');

let nCut=0,matched=[src],outMark='4';
src.nodeId='asset';project.documentID='project-a';
project.rootItem.findItemsMatchingMediaPath=(_,ignore)=>ignore?[src]:matched;
src.createSubClip=name=>{
    const item={name,nodeId:'new'+(++nCut),getInPoint:()=>({ticks:'1'}),getOutPoint:()=>({ticks:outMark})};
    matched.push(item);return item;
};
assert(route({monitor:true}).ok);assert(route({track:1,sequenceID:'first'}).ok);
assert.equal(nCut,1);
outMark='changed';assert(route({monitor:true}).ok);assert.equal(nCut,2);
project.documentID='project-b';assert(route({monitor:true}).ok);assert.equal(nCut,3);
console.log('[OK] 连续使用同一区间复用，入出点变化或跨工程重建');
