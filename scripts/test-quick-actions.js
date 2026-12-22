// 用临时索引、消息管道和假资源管理器验证右键操作。测试不访问真实收藏。
const assert=require('assert'),fs=require('fs'),vm=require('vm'),path=require('path'),{EventEmitter}=require('events');
const root=fs.mkdtempSync(path.join(require('os').tmpdir(),'vh-menu-'));
try{
    const dir=path.join(root,'collect'),fav=path.join(dir,'favs.json'),src=path.join(root,'示例 测试.wav');
    fs.mkdirSync(dir);fs.writeFileSync(src,'fixture');
    fs.writeFileSync(path.join(dir,'index.json'),JSON.stringify({root,files:[{fullPath:src,name:'rain.wav'}]}));
    fs.writeFileSync(fav,JSON.stringify(['earlier.wav']));
    fs.writeFileSync(path.join(dir,'studio-settings.json'),JSON.stringify({keys:{quick:'Ctrl',finder:'Ctrl'},taps:{quick:2,finder:3},tapGap:450}));
    const helper=new EventEmitter(),out=[],events=[],launches=[];
    helper.stdin=new EventEmitter();helper.stdin.writable=true;helper.stdin.write=s=>out.push(JSON.parse(s));
    helper.stdout=new EventEmitter();helper.stdout.setEncoding=()=>{};
    const cp={execFile:(c,a,o,cb)=>cb(),spawn:(cmd,args)=>{if(cmd==='explorer.exe')launches.push(Array.from(args));return helper;}};
    const ctx={window:{addEventListener(){}},process:{env:{SystemRoot:root},pid:1},SystemPath:{},clearTimeout,
        setTimeout:(f,n)=>{if(n<60)f();},
        CSEvent:function(t){this.type=t;},CSInterface:function(){
            this.getExtensionID=()=>'';this.getSystemPath=()=>root;this.addEventListener=()=>{};this.dispatchEvent=e=>events.push(e.type);
        },
        require:n=>n==='child_process'?cp:n==='fs'?{...fs,mkdtempSync:()=>root,
            existsSync:f=>f.endsWith('csc.exe')||fs.existsSync(f)}:require(n)};
    for(const file of ['js/audio-actions.js','bg/search-bridge.js'])vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),ctx);
    const send=(op,rev=1,ok=true)=>helper.stdout.emit('data',JSON.stringify({op,rev,ok,id:0,q:''})+'\n');
    send('ready');const cfg=out.pop();assert.strictEqual(cfg.gap,450);
    assert.deepStrictEqual(cfg.keys.map(k=>[k.vk,k.taps]),[[17,2],[17,3]]);
    send('query');assert(!out.pop().rows[0].favorite);
    send('favorite',0);send('reveal',0);assert.strictEqual(launches.length,0);
    send('favorite');assert(out.pop().ok);assert(events.includes('com.vh.atelier.quickStars'));
    send('query',2);assert(out.pop().rows[0].favorite);send('favorite',2);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(fav)),['earlier.wav',src]);
    send('reveal',2);assert.deepStrictEqual(launches,[['/select,',src]]);
    send('favorite',2,false);assert(!out.pop().ok);assert.deepStrictEqual(JSON.parse(fs.readFileSync(fav)),['earlier.wav']);
    fs.writeFileSync(fav,'incomplete');send('favorite',2);assert.strictEqual(fs.readFileSync(fav,'utf8'),'incomplete');
    assert(out.pop().text.includes('失败'));
    console.log('[OK] 配置、收藏与取消、保留已有收藏、损坏保护、过期请求与定位文件');
}finally{fs.rmSync(root,{recursive:true,force:true});}
