// 仅用临时目录与进程内响应测试模型下载。没有网络、登录或真实工程。
const fs=require('fs'),path=require('path'),vm=require('vm'),crypto=require('crypto'),assert=require('assert');
const {Readable}=require('stream'),{EventEmitter}=require('events');
const temp=fs.mkdtempSync(path.join(require('os').tmpdir(),'vh_ondemand_'));
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const payload=Buffer.from('GGUF model for isolated test'),requests=[];
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const web={get(url,options,callback){
    const req=new EventEmitter();req.setTimeout=()=>{};req.destroy=err=>req.emit('error',err);
    const offset=Number(options.headers.Range.slice(6,-1));
    requests.push(offset);
    setImmediate(()=>{
        const res=Readable.from([payload.slice(offset)]);
        res.statusCode=206;res.headers={'content-range':'bytes '+offset+'-25/26'};callback(res);
    });
    return req;
}};
const context={window:{__vhAcRoot:()=>temp,__vhAcBackend:()=>'cpu'},SystemPath:{},
 CSInterface:function(){this.getSystemPath=()=>temp;},CustomEvent:function(){},
 document:{addEventListener(){},dispatchEvent(){}},URL,require:n=>n==='https'?web:require(n)};
(async()=>{
    const src=read('bgm/server.js');
    const scan=vm.runInNewContext('('+src.slice(src.indexOf('async function scanWav('),src.indexOf('function justCount('))+')',{
        wavTo8kFloat32:n=>new Float32Array(n).fill(.12),audioMatch:async()=>[]
    });
    for(const [samples,windows] of [[23984,1],[47900,3],[23000,0],[48000,3]]){
        const result=await scan({GenerateFP:async data=>{assert.strictEqual(data.length,24000);return 'fp';}},samples,'',{});
        assert.strictEqual(result.windows,windows);
    }
    console.log('[OK] 短剧识曲 3 秒与 6 秒边界，过短音轨不补齐');
    vm.runInNewContext(read('js/model-catalog.js'),context);
    vm.runInNewContext(read('js/model-store.js'),context);
    const c=context.window.VHModelCatalog,m=context.window.VHModels;
    assert(Object.keys(c).length===11);
    assert(c.hubert.engine==='panel' && c.hubert.files.length===3 && m.path('hubert').endsWith('pytorch_model.bin'));
    for(const model of Object.values(c))for(const f of model.files){
        assert(/^[a-f0-9]{64}$/.test(f.sha)&&f.size>0&&!f.rel.includes('..')&&f.urls.every(u=>u.startsWith('https://')));
    }
    const dst=m.path('cosy');
    assert(!m.ready('cosy')&&!requests.length);
    const f=c.cosy.files[0];f.size=payload.length;f.sha=hash(payload);
    fs.mkdirSync(path.dirname(dst),{recursive:true});
    fs.writeFileSync(path.join(temp,'audiocpp_cli.exe'),'fixture');
    fs.writeFileSync(dst+'.vh-part',payload.slice(0,4));
    await Promise.all([m.start('cosy'),m.start('cosy')]);
    assert.deepStrictEqual(requests,[4]);assert(m.ready('cosy'));
    assert(fs.readFileSync(dst).equals(payload)&&!fs.existsSync(dst+'.vh-part'));
    for(const mode of ['clone','instruct','cross','vc']){
        const cmd=m.command(mode,{ref:'ref.wav',source:'src.wav',out:'out.wav',steps:10,text:'测试',instruction:'温柔',transcript:'参考'});
        assert(cmd.args.includes(dst)&&cmd.args.includes('cpu')&&!cmd.args.includes(undefined));
        assert(cmd.args.includes(mode==='vc'?'vc':mode==='instruct'?'tts':'clon'));
    }
    fs.writeFileSync(dst,'custom');await m.start('cosy');
    assert.strictEqual(fs.readFileSync(dst,'utf8'),'custom');
    fs.unlinkSync(dst);f.sha='0'.repeat(64);await m.start('cosy');
    assert(!fs.existsSync(dst)&&!fs.existsSync(dst+'.vh-part'));
    console.log('[OK] 11 组模型，续传、并发保护、错误校验、保留已有文件、四种共用推理命令');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(temp,{recursive:true,force:true}));
