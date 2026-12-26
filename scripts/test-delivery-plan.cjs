'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),vm=require('vm'),assert=require('assert/strict');
const root=process.argv[2]||path.resolve(__dirname,'..'),src=path.join(root,'js/delivery-plan.js'),win={};
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'vh-delivery-plan-'));
try {
    const target=path.join(tmp,'字幕');
    fs.mkdirSync(target);
    const versions=[2,1,0,2].map((value,i)=>{
        const outDir=path.join(tmp,'目录'+i),preset=path.join(tmp,i+'.epr');
        fs.mkdirSync(outDir);
        const tags=['<ParamIdentifier>ADBECaptionExportOption</ParamIdentifier>','<ParamValue>'+value+'</ParamValue>'];
        fs.writeFileSync(preset,'<ExporterParam ObjectID="1">'+(i<2?tags.reverse():tags).join('\n')+'</ExporterParam>');
        return {name:'交付'+i,muteMode:i>=2?'mute':'none',keepList:[0,1],outDir,preset};
    });
    const build=seq=>versions.map(v=>({dir:v.outDir,file:seq+'.mp4'}));
    const params={project:'Z:/测试.prproj',names:['1','10'],seqs:[{name:'1',uid:'s1',audioCount:3},{name:'10',uid:'s10',audioCount:2}],versions,subtitle:true,subtitleDir:target,build};
    vm.runInNewContext(fs.existsSync(src)?fs.readFileSync(src,'utf8'):'',{window:win,require,console});
    assert.ok(win.VHDeliveryPlan,'需要可在入队前核对的交付计划');
    const plan=(more={})=>win.VHDeliveryPlan.prepare({...params,...more});
    const first=plan();
    assert.equal(first.tasks.length,8);
    assert.equal(first.tasks.filter(x=>x.out.srt==='required').length,2);
    assert.equal(first.tasks.filter(x=>x.out.srt==='off').length,6);
    assert.equal(first.tasks[5].guard.id,'s10');
    assert.ok(first.tasks[1].guard.sidecars.includes(path.join(target,'1.srt')));
    assert.ok(first.tasks[1].guard.sidecars.includes(path.join(versions[1].outDir,'1.mp4.srt')));
    assert.equal(first.tasks[0].guard.sidecars.length,0);
    assert.equal(first.renamed,0);
    assert.equal(first.tasks[1].out.file,'1.mp4');
    assert.throws(()=>plan({seqs:[...params.seqs,params.seqs[1]]}),/同名/);
    assert.throws(()=>plan({names:['序列3']}),/刷新/);
    assert.throws(()=>plan({seqs:[{...params.seqs[0],audioCount:1},params.seqs[1]]}),/A2/);
    assert.throws(()=>plan({build:seq=>versions.map(v=>({dir:v.outDir,file:'../片名.mp4'}))}),/文件名/);
    const original=path.join(versions[1].outDir,'1.mp4');fs.writeFileSync(original,'已交付');
    fs.writeFileSync(path.join(target,'1.srt'),'人工校对');
    assert.equal(plan().renamed,1);
    assert.equal(plan().tasks[1].out.file,'1_v2.mp4');
    assert.equal(plan({policy:'missing'}).tasks.length,7);
    fs.writeFileSync(path.join(versions[2].outDir,'10.mp4'),'');
    assert.equal(plan({policy:'missing'}).tasks.length,7,'空文件不能当已完成');
    assert.equal(fs.readFileSync(original,'utf8'),'已交付');
    assert.equal(fs.readFileSync(path.join(target,'1.srt'),'utf8'),'人工校对');
    assert.deepEqual(fs.readdirSync(versions[1].outDir),['1.mp4'],'预检不创建文件');
    console.log('PASS 两集四版本计划、真实目录、音轨缺失、重复序列、字幕预设、同名保护与只补缺失');
} finally {
    if(path.dirname(tmp)===os.tmpdir() && path.basename(tmp).startsWith('vh-delivery-plan-'))fs.rmSync(tmp,{recursive:true,force:true});
}
