// Run separately from CEP so cancelling a match also cancels its network requests.
'use strict';
const path=require('path');
const hz=8000, windowSize=3*hz;
function downmix(pcm,rate,channels) {
    const frames=Math.floor(pcm.length/2/channels);
    const length=Math.floor(frames*hz/rate);
    if(!Number.isInteger(rate)||rate<8000||rate>384000||!Number.isInteger(channels)||channels<1||channels>32||
        length<windowSize-160||length>10*hz)throw Error('声音不足 3 秒或设备格式异常');
    const mid=new Float32Array(length),side=new Float32Array(length);
    // Windowed sinc low-pass before decimation. Cache fractional phases for 44.1 kHz sources.
    const scale=rate/hz, radius=Math.ceil(scale*5), phases=new Map();
    for(let i=0;i<length;i++){
        const center=Math.floor(i*rate/hz),phase=i*rate%hz;
        let weights=phases.get(phase);
        if(!weights){
            weights=[];
            let total=0;
            for(let j=-radius;j<=radius;j++){
                const x=(j-phase/hz)*Math.PI*.92/scale;
                const w=(x===0?1:Math.sin(x)/x)*(.5+.5*Math.cos(Math.PI*j/radius));
                weights.push(w);total+=w;
            }
            weights=weights.map(w=>w/(total*65536));phases.set(phase,weights);
        }
        let l=0,r=0;
        for(let j=Math.max(0,center-radius);j<=Math.min(frames-1,center+radius);j++){
            const addr=2*j*channels, w=weights[j-center+radius];
            l+=w*pcm.readInt16LE(addr);r+=w*pcm.readInt16LE(channels===1?addr:addr+2);
        }
        mid[i]=l+r;side[i]=l-r;
    }
    return {mid,side};
}
function clipAt(samples,offset){
    const slice=samples.subarray(offset,offset+windowSize);
    if(slice.length<windowSize-160)return null;
    let power=0,peak=0;
    for(const v of slice){power+=v*v;peak=Math.max(peak,Math.abs(v));}
    const rms=Math.sqrt(power/slice.length);
    if(rms<.00038)return null;
    const out=new Float32Array(windowSize);
    const gain=Math.min(18,.95/peak,.13/rms);
    for(let i=0;i<slice.length;i++)out[i]=slice[i]*gain;
    return out;
}
async function scan(input,match,update){
    const {mid,side}=input;
    const plan=[];
    for(let i=0;i+windowSize<=mid.length+160;i+=windowSize)plan.push([mid,i,'原声']);
    // Side channels can reduce centred dialogue, but also cancel mono music.
    // Keep the original and try overlapping original windows for mono.
    for(let i=12000;i+windowSize<=mid.length+160;i+=windowSize){
        const alt=clipAt(side,i);
        plan.push([alt?side:mid,i,alt?'弱化对白':'错开对白']);
    }
    const hits=new Map();
    let attempts=0,errors=0;
    for(const [track,pos,label] of plan){
        const clip=clipAt(track,pos);
        if(!clip)continue;
        update({stage:label,attempt:++attempts,total:plan.length});
        let list;
        try{list=await match(clip);}
        catch(e){errors++;if(errors===2&&errors===attempts)break;continue;}
        const unique=new Set();
        for(const m of list){
            const song=m&&m.song,id=String(song&&song.id||'');
            if(!/^\d+$/.test(id)||!song.name||unique.has(id))continue;
            unique.add(id);
            const item=hits.get(id)||{id,name:String(song.name),artist:(song.artists||song.ar||[]).map(a=>a.name).join(' / '),count:0};
            item.count++;hits.set(id,item);
        }
        if(attempts>=2&&hits.size===1&&[...hits.values()][0].count>=2)break;
    }
    if(!attempts)throw Error('没有听到足够的声音，请检查所选播放设备和音量');
    if(errors===attempts)throw Error('识曲请求失败，请检查网络或稍后重试');
    return {songs:[...hits.values()].sort((a,b)=>b.count-a.count).slice(0,20),attempts,errors};
}
module.exports={downmix,clipAt,scan};
if(require.main===module){
    const emit=value=>process.stdout.write('VH_LISTEN '+JSON.stringify(value)+'\n');
    async function run(){
        const parts=[];
        for await(const data of process.stdin)parts.push(data);
        const audio=downmix(Buffer.concat(parts),Number(process.argv[2]),Number(process.argv[3]));
        const dir=path.join(__dirname,'..','ncm');
        let fp,api;
        try{
            if(!global.btoa)global.btoa=s=>Buffer.from(s,'binary').toString('base64');
            if(!global.atob)global.atob=s=>Buffer.from(s,'base64').toString('binary');
            global.self=global;global.window=global;
            fp=require(path.join(dir,'afp','afp.js'));
            api=require(path.join(dir,'node_modules','NeteaseCloudMusicApi'));
        }catch(e){throw Error('本地识曲组件缺失，请检查网易云服务安装');}
        const result=await scan(audio,async clip=>{
            const audioFP=await fp.GenerateFP(clip);
            const r=await api.audio_match({audioFP,duration:3});
            const data=r&&r.body&&r.body.data;
            if(!data||!Object.prototype.hasOwnProperty.call(data,'result')||
               (data.result!=null&&!Array.isArray(data.result)))throw Error('识曲服务返回异常');
            return data.result||[];
        },emit);
        emit(result);
    }
    run().catch(e=>emit({error:e.message||'识曲组件异常'}));
}
