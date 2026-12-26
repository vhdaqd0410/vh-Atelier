// 仅记录本机工程对应的手动关联和批注。字幕、选中的台词和剧本内容只保留在当前页面。
(function () {
    'use strict';
    function normalize(text) {
        return String(text || '').normalize('NFKC').toLowerCase()
            .replace(/<[^>]*>|\{\\[^}]*\}/g,'')
            .replace(/[\s!"#$%&'()*+,\-./:;<=>?@[\\\]^_‘’“”〜·、。…《》【】〈〉「」『』—～！？，：；（）]/g,'');
    }
    function index(cues,duration) {
        const rows=[];
        for (const cue of cues || []) {
            if (!cue || !Number.isFinite(cue.start) || !Number.isFinite(cue.end) || cue.start<0 || cue.end<=cue.start) continue;
            const text=String(cue.text||'').trim();
            if (!text) continue;
            rows.push({text,start:cue.start,end:cue.end,value:normalize(text),warning:''});
        }
        rows.sort((a,b)=>a.start-b.start);
        let until=0;
        rows.forEach((row,i)=>{
            row.i=i;
            const issues=[];
            if (row.start+0.002<until) issues.push('时间重叠');
            if (duration>0 && row.end>duration+0.04) issues.push('超出片尾');
            until=Math.max(until,row.end);
            row.warning=issues.join(' · ');
        });
        return rows;
    }
    function pairs(text) {
        const parts=new Set();
        for(let i=1;i<text.length;i++) parts.add(text.slice(i-1,i+1));
        return parts;
    }
    function search(rows,input) {
        const original=String(input||'').trim();
        const query=normalize(original.replace(/^[^\n:：]{1,14}[:：]\s*(?=\S)/,''));
        if (!query) return original ? [] : rows;
        const hits=[], near=[];
        const grams=query.length>=5 ? pairs(query) : null;
        for(let i=0;i<rows.length;i++) {
            const row=rows[i];
            let text=row.value, last=i;
            if(!text) continue;
            // 只把相邻且短暂停顿的字幕拼接起来，命中起点必须落在本行。
            let pos=text.indexOf(query);
            while(pos<0 && last+1<rows.length && last<i+3 && rows[last+1].start-rows[last].end<=1.5) {
                text+=rows[++last].value;
                pos=text.indexOf(query);
            }
            if(pos>=0 && pos<row.value.length) {
                hits.push(Object.assign({},row,{exact:true,last}));
            } else if (grams && row.value.length>=query.length*0.5 && row.value.length<=query.length*1.8) {
                const check=pairs(row.value);
                let common=0;
                for (const g of check) if(grams.has(g)) common++;
                const score=2*common/(grams.size+check.size);
                if(score>=0.58) near.push(Object.assign({},row,{score,exact:false,last:i}));
            }
        }
        return hits.length ? hits : near.sort((a,b)=>b.score-a.score||a.start-b.start).slice(0,12);
    }
    function store(dir) {
        const fs=require('fs'),path=require('path'),crypto=require('crypto');
        function key(ctx) {
            if(!ctx||!ctx.project||!ctx.id) throw Error('请先保存工程并打开序列');
            return crypto.createHash('sha256').update(JSON.stringify([ctx.project.replace(/\\/g,'/').toLowerCase(),String(ctx.id)])).digest('hex');
        }
        function read(ctx) {
            const id=key(ctx), file=path.join(dir,id+'.json');
            if (!fs.existsSync(file)) return {id,schema:1,rev:0,notes:[],script:null,srt:'',media:'',resume:null};
            try {
                const stat=fs.lstatSync(file);
                if (!stat.isFile()||stat.isSymbolicLink()||stat.size>2097152) throw Error();
                const doc=JSON.parse(fs.readFileSync(file,'utf8'));
                if (doc.schema!==1 || doc.id!==id || !Number.isInteger(doc.rev) || !Array.isArray(doc.notes) ||
                    !doc.notes.every(n=>n && Number.isFinite(n.sec) && n.sec>=0 && typeof n.text==='string' && ['open','review','done'].includes(n.status)) ||
                    (doc.script && typeof doc.script.path!=='string') || typeof doc.srt!=='string' ||
                    (doc.media!=null && typeof doc.media!=='string') ||
                    (doc.resume!=null && (!Number.isFinite(doc.resume)||doc.resume<0))) throw Error();
                return doc;
            } catch (_) { throw Error('本集记录无法读取，已保护原文件。请检查插件数据目录。'); }
        }
        function save(ctx,record) {
            const id=key(ctx),file=path.join(dir,id+'.json');
            fs.mkdirSync(dir,{recursive:true});
            if (fs.lstatSync(dir).isSymbolicLink()) throw Error('记录目录不可用');
            const lock=file+'.lock';
            let owner;
            try {
                owner=fs.openSync(lock,'wx');
            } catch (err) {
                // 普通文件锁仅在上次操作异常退出时残留。禁止两个面板互相覆盖。
                if (err.code==='EEXIST') {
                    const stat=fs.lstatSync(lock);
                    if (stat.isFile()&&!stat.isSymbolicLink()&&stat.size===0&&Date.now()-stat.mtimeMs>90000) fs.unlinkSync(lock);
                    throw Error('本集记录正被占用，请刷新后重试');
                }
                throw err;
            }
            try {
                const current=read(ctx);
                if (record.id!==id || current.rev!==record.rev) throw Error('记录已变化，请刷新后重试');
                const data={schema:1,id,rev:record.rev+1,updated:Date.now(),sequence:ctx.name,notes:record.notes,script:record.script,srt:record.srt,
                    media:record.media||'',resume:record.resume??null};
                const body=JSON.stringify(data);
                if (body.length>650000) throw Error('本集记录已满，请先导出批注');
                const tmp=file+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';
                try {
                    fs.writeFileSync(tmp,body,{encoding:'utf8',flag:'wx'});
                    fs.renameSync(tmp,file);
                    record.rev=data.rev;
                } finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); }
            } finally {
                fs.closeSync(owner);
                fs.unlinkSync(lock);
            }
        }
        return {read,save};
    }
    window.VHEpisodeKit={index,search,store};
})();
