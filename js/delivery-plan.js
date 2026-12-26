// 一次构建整个批次。预检不切序列、不写文件，提交前由宿主再核对序列和目标文件。
(function () {
    'use strict';
    if (typeof require !== 'function') return;
    const fs=require('fs'), path=require('path');
    const key=file=>path.resolve(file).toLowerCase();
    function presetMode(file) {
        try {
            if (fs.statSync(file).size > 8*1024*1024) return 'auto';
            const xml=fs.readFileSync(file,'utf8');
            const params=xml.match(/<ExporterParam\b[^>]*>[\s\S]*?<\/ExporterParam>/gi)||[];
            function field(name) {
                const found=params.find(block=>block.indexOf('>'+name+'<')>=0);
                const value=found && found.match(/<ParamValue>\s*(\d+)\s*<\/ParamValue>/i);
                return value ? value[1] : '';
            }
            // 两种本机 EPR 的字段顺序不同。未知格式继续检测文件，避免猜测预设名称。
            const opt=field('ADBECaptionExportOption');
            if (opt==='0' || opt==='2') return 'off';
            if (opt==='1') {
                const format=field('ADBECaptionFormat');
                return !format || format==='4' ? 'required' : 'auto';
            }
        } catch (_) {}
        return 'auto';
    }
    function ready(file) {
        try { const s=fs.statSync(file); return s.isFile() && s.size>0; } catch (_) { return false; }
    }
    function checkDir(dir) {
        try {
            if (!path.isAbsolute(dir)||!fs.statSync(dir).isDirectory()) throw Error();
            fs.accessSync(dir,fs.constants.W_OK);
        } catch (_) { throw Error('交付目录不可写，请检查 '+(dir||'未选目录')); }
    }
    function prepare(input) {
        const {names,project,seqs,subtitle,subtitleDir,build,policy}=input;
        const versions=JSON.parse(JSON.stringify(input.versions));
        if (!project || !names.length || !versions.length) throw Error('请选择工程、序列和交付版本');
        const outputs=new Set(), chosen=new Set(), reserved=new Set(), tasks=[], skipped=[];
        const modes=versions.map(v=>{
            if (!v.name || !v.name.trim()) throw Error('交付版本需要名称');
            if (!v.preset || !ready(v.preset)) throw Error('请检查「'+v.name+'」导出预设');
            if (v.muteMode==='mute' && (!Array.isArray(v.keepList)||!v.keepList.length)) throw Error('「'+v.name+'」还没选保留轨');
            checkDir(v.outDir);
            return presetMode(v.preset);
        });
        if (subtitle && subtitleDir && modes.some(mode=>mode!=='off')) checkDir(subtitleDir);
        let renamed=0;
        for (const name of names) {
            const matches=seqs.filter(seq=>seq.name===name);
            if (matches.length>1 || chosen.has(name)) throw Error('存在同名序列「'+name+'」，请区分名称后刷新');
            chosen.add(name);
            const seq=matches[0];
            if (!seq || !seq.uid || seq.uid==='undefined') throw Error('序列「'+name+'」已变化，请刷新');
            const files=build(name,versions);
            versions.forEach((v,i)=>{
                const keep=v.muteMode==='mute' ? v.keepList : null;
                if (keep) for (const index of keep) {
                    if (!Number.isInteger(index)||index<0||index>=seq.audioCount) throw Error('「'+name+'」没有 A'+(index+1)+'，请核对「'+v.name+'」保留轨');
                }
                const out=files[i];
                if (!out||!out.file||/[\\/:*?"<>|\x00-\x1f]/.test(out.file)||/^(con|prn|aux|nul|com\d|lpt\d)[. ]/i.test(out.file))
                    throw Error('请检查「'+name+'」与版本生成的文件名');
                const original=path.join(out.dir,out.file);
                if (outputs.has(key(original))) throw Error('两个版本会写入同一文件，请区分版本名或目录。'+original);
                outputs.add(key(original));
                const ext=path.extname(out.file),base=path.basename(out.file,ext);
                const mode=modes[i];
                out.srt=subtitle ? mode : 'off';
                out.original=out.file;
                const dest=out.srt==='off'?out.dir:(subtitleDir||out.dir);
                if (policy==='missing' && ready(original) && (out.srt!=='required'||ready(path.join(dest,base+'.srt')))) {
                    skipped.push({seq:name,version:v.name,file:original});
                    return;
                }
                // 每个同名视频和外挂字幕作为一组保留，导出期间也不复用前一任务预留的名字。
                let suffix=1,sidecars=[];
                while (true) {
                    const stem=base+(suffix>1?'_v'+suffix:'');
                    const file=path.join(out.dir,stem+ext);
                    const claims=[file];
                    if (mode!=='off') {
                        claims.push(file+'.srt',path.join(out.dir,stem+'.srt'),path.join(out.dir,stem+'_字幕.srt'));
                        if (subtitle) claims.push(path.join(dest,stem+'.srt'));
                    }
                    if (!claims.some(f=>reserved.has(key(f))||fs.existsSync(f))) {
                        claims.forEach(f=>reserved.add(key(f)));
                        sidecars=Array.from(new Set(claims.slice(1)));
                        out.file=stem+ext;
                        if (suffix>1) renamed++;
                        break;
                    }
                    if (++suffix>500) throw Error('同名文件过多，请换一个目录');
                }
                tasks.push({seq:name,version:v,out,guard:{project,id:String(seq.uid),seq:name,keep,sidecars}});
            });
        }
        return {tasks,skipped,renamed,subtitle,subtitleDir,channel:input.channel,manifest:input.manifest,
            names:Array.from(new Set(tasks.map(t=>t.seq)))};
    }
    window.VHDeliveryPlan={prepare,presetMode};
})();
