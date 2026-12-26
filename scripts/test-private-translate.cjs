'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),path=require('path');
const base=process.argv[2]||path.resolve(__dirname,'..'),live=process.argv[3];
const code=f=>fs.readFileSync(path.join(base,'js',f+'.js'),'utf8');
const requests=[],known=[['Good morning.','早安。']];
const ctx={console,require,setTimeout,clearTimeout,Promise,Buffer,process,
    XMLHttpRequest:function(){throw Error('不允许使用公网翻译');},
    __transCache:{get:(seq,mode,src)=>known.find(x=>x[0]===src)?.[1],put:(seq,mode,data)=>known.push(...data)},
    __vhLocalTr:{async translate(texts,to){assert.equal(to,'zh');requests.push(...texts);return texts.map(s=>'本机 '+s);}},
    __vhAiName:{configured:()=>true,translate(){throw Error('未授权的远程调用');}},
    localStorage:{getItem(){return null}},addEventListener(){},SystemPath:{EXTENSION:1},
    CSInterface:function(){return {getSystemPath:()=>live}}};
ctx.window=ctx;vm.createContext(ctx);vm.runInContext(code('translate'),ctx);
const rows=Array.from(['Good morning.','Go home.','Go home.','','Are you sure?'],(text,i)=>({text,start:i,end:i+.7}));
function work(input=rows){
    return new Promise((resolve,reject)=>ctx.__translateBridge.runTranslate(input,'bilingual',null,(err,res)=>err?reject(err):resolve(res),{seqName:'demo'}));
}
(async()=>{
    const result=await work();
    assert.equal(result.outSubs.length,rows.length);
    assert.deepEqual(requests,['Go home.','Are you sure?']);
    assert.equal(result.outSubs[0].text,'Good morning.\n早安。');
    assert.equal(result.outSubs[2].text,'Go home.\n本机 Go home.');
    assert.equal(result.outSubs[3].text,'');
    assert.equal(result.outSubs[4].start,4);assert.equal(result.outSubs[4].end,4.7);
    assert.equal(result.failCount,0);
    let done=0;
    const task=ctx.__translateBridge.runTranslate(rows,'zh',null,()=>done++);
    task.cancel();await new Promise(resolve=>setTimeout(resolve,15));
    assert.equal(done,0);
    ctx.__vhLocalTr.translate=async()=>{throw Error('本地未准备好');};
    await assert.rejects(work([{text:'A new line.'}]),/本地|本机/);
    assert.ok(!/myMemoryUrl|mymemory\.translated\.net|XMLHttpRequest/.test(code('translate')));
    assert.ok(!/mymemory\.translated\.net|自动换免费/.test(code('script')));
    console.log('PASS 本地批译、去重、双语、取消、缓存和断网失败不外发');
    if(!live)return;
    const removed=[];
    ctx.addEventListener=(k,fn)=>{if(k==='unload')removed.push(fn)};
    ctx.require=name=>{
        if(name!=='child_process')return require(name);
        const cp=require('child_process');
        return {...cp,spawn(exe,args,opts){
            assert.ok(!args.join(' ').includes('door'),'台词不能出现在命令行');
            return cp.spawn(exe,args.map(arg=>String(arg).endsWith('dialogue_translate.py')?path.join(base,'py/dialogue_translate.py'):arg),opts);
        }};
    };
    vm.runInContext(code('translate-local'),ctx);
    try{
        const when=Date.now();
        const response=await work([{text:'Close the door.',start:0,end:1},{text:'Please wait for me.',start:1,end:3},{text:'Close the door.',start:3,end:4}]);
        assert.match(response.outSubs[0].text,/door\.\n.*[\u4e00-\u9fff]/);
        assert.equal(response.outSubs[0].text,response.outSubs[2].text);
        const en=await ctx.__vhLocalTr.translateOne('你去哪儿？','en');
        assert.match(en,/[a-z]{2}/i);
        const warm=Date.now();
        const another=await ctx.__vhLocalTr.translateOne('It is cold today.','zh');
        assert.match(another,/[\u4e00-\u9fff]/);
        console.log('PASS 实际中英双向',response.outSubs[0].text.replace('\n',' '),en,'冷启和双向',warm-when,'ms 复用',Date.now()-warm,'ms');
    }finally{removed.forEach(fn=>fn());}
})().catch(error=>{console.error(error.stack);process.exitCode=1});
