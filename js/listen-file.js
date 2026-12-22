'use strict';
const fs=require('fs'),path=require('path'),{URL}=require('url');
const pipeline=require('util').promisify(require('stream').pipeline);

function request(url,hops=0){
    return new Promise((resolve,reject)=>{
        const u=new URL(url);
        if(!['https:','http:'].includes(u.protocol)||hops>4)return reject(Error('下载地址无效'));
        const req=require(u.protocol.slice(0,-1)).get(u,res=>{
            if(res.statusCode>=300&&res.statusCode<400&&res.headers.location){
                res.resume();
                try{resolve(request(new URL(res.headers.location,u).href,hops+1));}
                catch(e){reject(e);}
                return;
            }
            if(res.statusCode!==200||/^(text\/|application\/json)/i.test(res.headers['content-type']||'')){
                res.resume();reject(Error('没有可下载的音频，请检查歌曲权限'));return;
            }
            resolve(res);
        });
        req.on('error',reject);
        req.setTimeout(25000,()=>req.destroy(Error('下载超时')));
    });
}
function format(head){
    const magic=head.toString('ascii',0,4);
    if(magic==='fLaC')return '.flac';
    if(magic==='OggS')return '.ogg';
    if(magic==='RIFF'&&head.toString('ascii',8,12)==='WAVE')return '.wav';
    if(head.toString('ascii',4,8)==='ftyp')return '.m4a';
    if(magic.slice(0,3)==='ID3'||(head[0]===255&&(head[1]&224)===224))return '.mp3';
    throw Error('下载内容不是可识别的音频');
}
async function save(url,song,dir,progress){
    const safe=[song.artist,song.name].filter(Boolean).join(' - ').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_')
        .slice(0,118).replace(/[. ]+$/,'')||String(song.id);
    const temp=path.join(dir,'.vh_listen_'+require('crypto').randomBytes(10).toString('hex')+'.part');
    const res=await request(url);
    const size=Number(res.headers['content-length'])||0;
    let read=0,last=0,owned=false;
    try{
        const stream=fs.createWriteStream(temp,{flags:'wx'});
        stream.once('open',()=>{owned=true;});
        res.on('data',buf=>{
            read+=buf.length;
            if(Date.now()-last>250){last=Date.now();progress(size?Math.floor(read/size*100)+'%':(read/1048576).toFixed(1)+' MB');}
        });
        await pipeline(res,stream);
        if(read<128||(size&&size!==read))throw Error('下载不完整，请重试');
        const fd=fs.openSync(temp,'r'),head=Buffer.alloc(12);
        try{fs.readSync(fd,head,0,12,0);}finally{fs.closeSync(fd);}
        const ext=format(head);
        for(let i=0;i<500;i++){
            const target=path.join(dir,safe+(i?' ('+i+')':'')+ext);
            try{
                await fs.promises.copyFile(temp,target,fs.constants.COPYFILE_EXCL);
                return target;
            }catch(e){if(e.code!=='EEXIST')throw e;}
        }
        throw Error('同名文件过多，请更换目录');
    }finally{
        if(owned)try{fs.unlinkSync(temp);}catch(e){}
    }
}
module.exports={save};
