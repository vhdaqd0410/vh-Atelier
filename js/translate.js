// vh-Atelier 共享翻译引擎（英译中，剧情参考用）
// 中英语言包在本机推理，不把台词自动发送给第三方。
// 字幕识别板块与字幕校对板块共用这一份翻译循环，避免双份实现分叉。
// 用法：window.__translateBridge.runTranslate(subs, mode, onProgress, onDone)
//   subs: [{ start, end, text }] 需要翻译的英文字幕
//   mode: 'zh' 只中文 | 'bilingual' 中英双语（同一字幕条，英文在上中文在下）
//   onProgress(done, total): 进度回调（每条翻完触发）
//   onDone(null, { outSubs, failCount }) 成功 | onDone(err)
(function () {
    async function batch(texts) {
        if (!window.__vhLocalTr || !window.__vhLocalTr.translate) throw Error('本机翻译模块未加载');
        var out = await window.__vhLocalTr.translate(texts,'zh');
        if (!Array.isArray(out) || out.length!==texts.length) throw Error('本机译文与字幕行数不匹配');
        return out;
    }
    // 单条英译中
    function translateEnZh(text, cb) {
        batch([text]).then(function(result){cb(null,result[0]);},function(err){cb(err);});
    }

    // 先去重、查缓存，再按批次翻译，保留原始顺序与时间码。
    // opts: { seqName } 可选，用于翻译缓存（同一序列下次直接复用译文）
    function runTranslate(subs, mode, onProgress, onDone, opts) {
        if (!subs || subs.length === 0) { onDone(new Error('没有可翻译的字幕')); return; }
        var outSubs = [],i=0,cancelled=false,cacheHit=0,failCount=0,pending=[];
        var seqName = (opts && opts.seqName) || '';
        var cache = window.__transCache || null;
        var known=new Map();

        function next() {
            if (cancelled) return;
            if (i >= subs.length) {
                if (cache && seqName && pending.length) {
                    try { cache.put(seqName, mode, pending); } catch (ignore) {}
                }
                onDone(null, {outSubs:outSubs, failCount:failCount, cacheHit:cacheHit});
                return;
            }
            var source=subs.slice(i,i+24);
            var todo=new Set();
            var texts=source.map(function(item){
                var text=String(item.text||'').trim();
                if (!text) return '';
                if (known.has(text)) {cacheHit++;return text;}
                var cached;
                if(cache && seqName)try{cached=cache.get(seqName,mode,text);}catch(ignore){}
                if(cached) {cacheHit++;known.set(text,cached);}
                else todo.add(text);
                return text;
            });
            var lines=Array.from(todo);
            var request=lines.length?batch(lines):Promise.resolve([]);
            request.then(function(values){
                if(cancelled)return;
                lines.forEach(function(text,idx){
                    var value=String(values[idx]||'').trim();
                    if(value) {known.set(text,value);pending.push([text,value]);}
                });

                source.forEach(function(item,index){
                    var text=texts[index],zh=known.get(text);
                    if(text&&!zh)failCount++;
                    var line=!zh?text:mode==='bilingual'?text+'\n'+zh:zh;
                    outSubs.push({start:item.start,end:item.end,text:line});
                });
                i+=source.length;
                if(onProgress)onProgress(i,subs.length);
                setTimeout(next,0);
            },function(error){if(!cancelled)onDone(error);});
        }

        next();

        // 允许外部中断（如用户切走板块）
        return {
            cancel: function () { cancelled = true; }
        };
    }

    window.__translateBridge = {
        runTranslate: runTranslate,
        translateEnZh: translateEnZh
    };
})();
