'use strict';
const fs=require('fs'),path=require('path'),assert=require('assert'),http=require('http');
const {scan,clipAt,downmix}=require('../js/listen-match');
const {save}=require('../js/listen-file');
async function signals(){
    for(const [len,yes] of [[23984,true],[23000,false],[24000,true]]){
        assert.strictEqual(!!clipAt(new Float32Array(len).fill(.1),0),yes);
    }
    const raw=Buffer.alloc(9*48000*4);
    const silence=downmix(raw,48000,2);
    await assert.rejects(scan(silence,async()=>assert.fail(),()=>{}),/声音/);
    for(let i=0;i<raw.length/4;i++)raw.writeInt16LE(Math.round(3500*Math.sin(i*.14)),i*4+2);
    const right=downmix(raw,48000,2);
    assert(right.mid.some(x=>x>.025));
    let calls=0;
    const hit={song:{id:22,name:'模拟曲',artists:[{name:'歌手'}]}};
    const r=await scan(right,async clip=>{
        assert.strictEqual(clip.length,24000);calls++;return [hit,hit];
    },()=>{});
    assert.strictEqual(calls,2);assert.strictEqual(r.songs[0].count,2);
    for(let i=0;i<raw.length/4;i++){
        const voice=Math.round(9000*Math.sin(i*.05));
        const music=Math.round(900*Math.sin(i*.18));
        raw.writeInt16LE(voice+music,i*4);raw.writeInt16LE(voice-music,i*4+2);
    }
    const mixed=downmix(raw,48000,2);
    let phase='';
    const alt=await scan(mixed,async()=>phase==='弱化对白'?[hit]:[],s=>phase=s.stage);
    assert.strictEqual(alt.attempts,5);assert.strictEqual(alt.songs[0].count,2);
    await assert.rejects(scan(mixed,async()=>{throw Error('offline')},()=>{}),/请求失败/);
    const mono=downmix(raw.subarray(0,44100*2*9),44100,1);
    assert.strictEqual(mono.mid.length,72000);
    const none=await scan(mono,async()=>[],s=>{assert.notStrictEqual(s.stage,'弱化对白')});
    assert.strictEqual(none.attempts,5);assert.strictEqual(none.errors,0);
    console.log('[OK] 采样边界、静音拒绝、右声道、原声多次命中、立体声差分、网络故障和单声道重试');
}
async function downloads(){
    const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'vh-listen-test-'));
    const server=http.createServer((req,res)=>{
        if(req.url==='/go'){res.writeHead(302,{location:'/ok'});res.end();return;}
        if(req.url==='/bad'){res.end('<html>'.repeat(50));return;}
        if(req.url==='/break'){res.writeHead(200,{'Content-Length':600});res.write(Buffer.alloc(300));setImmediate(()=>res.destroy());return;}
        res.end(Buffer.concat([Buffer.from('ID3'),Buffer.alloc(200)]));
    });
    try{
        await new Promise(r=>server.listen(0,'127.0.0.1',r));
        const url='http://127.0.0.1:'+server.address().port;
        const song={name:'测试/歌',artist:'示例'};
        const file=path.join(dir,'示例 - 测试_歌.mp3');
        fs.writeFileSync(file,'untouched');
        const out=await save(url+'/go',song,dir,()=>{});
        assert.notStrictEqual(out,file);assert.strictEqual(fs.readFileSync(file,'utf8'),'untouched');
        assert.strictEqual(fs.statSync(out).size,203);
        for(const target of ['/bad','/break'])await assert.rejects(save(url+target,song,dir,()=>{}));
        assert.strictEqual(fs.readdirSync(dir).length,2);
        console.log('[OK] 下载重定向、中文文件名保护、断流与无效音频清理');
    }finally{
        server.close();
        for(const name of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,name));
        fs.rmdirSync(dir);
    }
}
signals().then(downloads).catch(e=>{console.error(e);process.exitCode=1;});
