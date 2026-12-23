// vh-Atelier · 音频片段选区（音效库 / 音乐库共用）
// ==========================================================================
// 做什么：在波形上拖出一段选区，然后把「只这一段」插入 PR 时间轴。
//
// 为什么不用 wavesurfer 的 Regions 插件：本机打包的是 wavesurfer 6.4.0，
// 不含 Regions（也未打包插件机制），所以自带实现选区层，不引入新依赖。
//
// 交互设计（关键：不能破坏原有的「点波形从该处播放」）：
//   区分「单击」与「拖动」——
//     · 按下后位移 < 阈值  → 视为单击，走库原有的播放逻辑
//     · 按下后位移 >= 阈值 → 视为拖选，画选区，并吃掉随后那次 click
//   事件挂点说明：
//     mousedown 挂在 waveEl 的【捕获阶段】——waveEl 在事件传播路径上，
//     且不会像覆盖层那样挡住下层 canvas 的点击。
//     拖选完成后允许从高亮区直接拖出，也可按 Shift 重新划选。
//
// 插入一律走 insertClip（插入语义）：后续片段往后推，不覆盖已有音频。
(function () {
    if (window.__vhClipSel) return;

    var DRAG_PX = 4;   // 位移超过多少像素算「拖动」

    function fmtSec(s) {
        s = Math.max(0, s || 0);
        var m = Math.floor(s / 60);
        var r = s - m * 60;
        return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1);
    }

    // 两个库共用一个编辑条，避免被列表行的 overflow 裁掉。
    // CEP 的 dragstart 只能同步交付文件路径。拖选结束后预解码，真正拖动时才保留项目媒体。
    function dragClip(opts, node) {
        var fs=require('fs'), path=require('path'), cp=require('child_process'), crypto=require('crypto');
        var cs=new CSInterface(), ff=path.join(cs.getSystemPath(SystemPath.EXTENSION),'bin','ffmpeg-win32-x64.exe');
        var dest=localStorage.getItem('vh_clip_out_dir')||path.join(cs.getSystemPath(SystemPath.MY_DOCUMENTS),'vh-Atelier','音频选段');
        var job, part='', ready='', final='', timer, serial=0;
        function label(text,ok){
            node.textContent=text;node.draggable=!!ok;node.classList.toggle('is-ready',!!ok);
            node.title='仅拖出选中部分，引用的 WAV 保存在 '+dest+'，使用中的文件请勿删除';
        }
        function remove(file){if(file)try{fs.unlinkSync(file);}catch(e){}}
        function cancel(){
            serial++;clearTimeout(timer);
            if(job){try{job.kill();}catch(e){}job=null;}
            remove(part);part=ready=final='';
        }
        function prepare(a,b){
            cancel();
            if(a==null){label('请检查起止点');return;}
            label('准备拖放…');
            var seq=serial;
            timer=setTimeout(function(){
                try{
                    var src=opts.source, stat=fs.statSync(src);
                    if(!path.isAbsolute(dest))throw Error('无效选段目录');
                    var sig=crypto.createHash('sha256').update(JSON.stringify([src,stat.size,stat.mtimeMs,a,b])).digest('hex').slice(0,18);
                    var name=path.parse(src).name.slice(0,36).replace(/[. ]+$/,'');
                    final=path.join(dest,name+'_'+a.toFixed(3)+'-'+b.toFixed(3)+'_'+sig+'.wav');
                    if(fs.existsSync(final)&&fs.statSync(final).size>44){ready=final;label('拖动选段 ↗',true);return;}
                    fs.mkdirSync(dest,{recursive:true});
                    var tmp=part=path.join(dest,'.vh-'+crypto.randomBytes(10).toString('hex')+'.part.wav');
                    job=cp.execFile(ff,['-nostdin','-v','error','-n','-ss',String(a),'-i',src,'-t',String(b-a),
                        '-map','0:a:0','-vn','-ar','48000','-c:a','pcm_s24le',tmp],
                        {windowsHide:true,timeout:120000},function(err){
                            if(seq!==serial){remove(tmp);return;}
                            job=null;
                            try{
                                if(err||fs.statSync(tmp).size<=44)throw Error();
                                ready=tmp;label('拖动选段 ↗',true);
                            }catch(e){remove(tmp);label('生成失败，可点插入选段');}
                        });
                }catch(e){label('请检查原文件和选段目录');}
            },150);
        }
        function drag(ev){
            ev.stopPropagation();
            try{
                if(!ready||!fs.existsSync(ready))throw Error();
                if(ready!==final){
                    if(fs.existsSync(final))throw Error();
                    fs.renameSync(ready,final);part='';ready=final;
                }
                ev.dataTransfer.setData('com.adobe.cep.dnd.file.0',final);
                ev.dataTransfer.setData('text/plain',final);
                ev.dataTransfer.effectAllowed='copy';
            }catch(e){
                ev.preventDefault();
                if(ready)label('拖放失败，请重新选段');
            }
        }
        node.ondragstart=drag;
        return {prepare:prepare,drag:drag,cancel:cancel};
    }
    // 音效只把区间交给 Premiere。面板内拖放不交付文件路径，以免宿主导入整条。
    function sourceRange(opts,node){
        node.classList.add('sfx-cut');
        const zone=document.createElement('div');
        zone.className='sfx-drops';
        node.appendChild(zone);
        const hint=document.createElement('span');
        hint.className='sfx-cut-tip';
        node.appendChild(hint);
        const tip='拖高亮至音轨 · 自由落位请用源监视器';
        hint.textContent=tip;
        const monitor=document.createElement('button');
        monitor.textContent='源监视器 ↗';monitor.className='secondary';
        monitor.title='在 PR 源监视器打开选段，再拖到时间线任意位置。只引用原音频。';
        node.insertBefore(monitor,zone);
        let range=null,dragging=false;
        const mime='application/x-vh-sfx-range';
        function send(target){
            if(range)opts.onSend(range[0],range[1],target);
        }
        monitor.onclick=()=>send({monitor:true});
        function prepare(a,b){
            range=a==null?null:[a,b];monitor.disabled=!range;
            zone.querySelectorAll('button').forEach(n=>n.disabled=!range||n.dataset.locked==='true');
        }
        opts.tracks(function(result){
            if(!node.isConnected||!result||!result.tracks||!result.tracks.length)return;
            const caption=document.createElement('span');caption.textContent='播放头';zone.appendChild(caption);
            result.tracks.forEach((t,i)=>{
                const btn=document.createElement('button');
                const target={track:i,sequenceID:result.sequenceID};
                btn.textContent='A'+(i+1)+(t.locked?' 锁':'');
                btn.title=(t.name||btn.textContent)+(t.locked?' · 已锁定':' · 点击或拖入选段');
                btn.dataset.locked=String(t.locked);btn.disabled=!range||t.locked;
                btn.onclick=()=>send(target);
                btn.ondragover=e=>{
                    if(!dragging||btn.disabled)return;
                    e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';
                    btn.classList.add('over');
                };
                btn.ondragleave=()=>btn.classList.remove('over');
                btn.ondrop=e=>{
                    if(!dragging||btn.disabled||e.dataTransfer.getData(mime)!=='range')return;
                    e.stopPropagation();e.preventDefault();dragging=false;
                    btn.classList.remove('over');send(target);
                };
                zone.appendChild(btn);
            });
        });
        function end(){
            if(dragging)hint.textContent='自由落位请点「源监视器」，再从 PR 拖出选段';
            dragging=false;zone.querySelectorAll('.over').forEach(n=>n.classList.remove('over'));
        }
        function drag(e){
            e.stopPropagation();
            if(!range){e.preventDefault();return;}
            e.dataTransfer.setData(mime,'range');e.dataTransfer.effectAllowed='copy';
            dragging=true;hint.textContent='拖到 A1、A2 等音轨，在播放头处插入';
        }
        return {prepare:prepare,drag:drag,end:end,cancel:end};
    }
    var editor;
    function edit(opts, rr, duration, change, clear) {
        if (editor && editor.clear !== clear) editor.clear(true);
        if (!editor) {
            var node = document.createElement('div');
            node.className = 'vh-cut';
            node.innerHTML = '<b></b><span>入</span><input type="number" step="0.01" min="0" aria-label="入点秒数">' +
                '<span>出</span><input type="number" step="0.01" min="0" aria-label="出点秒数">' +
                '<span class="cut-time"></span><div style="flex-basis:100%;height:0"></div>' +
                '<button class="secondary">试听选段</button><button>插入选段</button>' +
                '<button class="secondary" title="清除选段 (Esc)">清除</button>';
            document.body.appendChild(node);
            document.body.classList.add('vh-cut-active');
            editor = {node:node, clear:clear};
            if(opts.sourceRange)editor.dragger=sourceRange(opts,node);
            else if(opts.source){
                var grip=document.createElement('span');grip.className='cut-grip';node.appendChild(grip);
                editor.dragger=dragClip(opts,grip);
            }
            document.addEventListener('vh:panelchange', closeEditor);
        }
        var el = editor.node, inputs = el.querySelectorAll('input'), buttons = el.querySelectorAll('button');
        el.querySelector('b').textContent = opts.title;
        inputs[0].max = inputs[1].max = duration;
        inputs[0].value = rr.a.toFixed(3);
        inputs[1].value = Math.min(Number(rr.b.toFixed(3)), duration);
        function validate() {
            var a = inputs[0].valueAsNumber, b = inputs[1].valueAsNumber;
            var ok = a >= 0 && b <= duration && b - a >= 0.0499999;
            buttons[0].disabled = buttons[1].disabled = !ok;
            el.querySelector('.cut-time').textContent = ok ? (b-a).toFixed(2)+' 秒' : '至少 0.05 秒，不能超出原音频';
            if (ok) change(a, b, true);
            return ok ? [a,b] : null;
        }
        function update(){
            var range=validate();
            if(editor.dragger)editor.dragger.prepare(range&&range[0],range&&range[1]);
        }
        inputs[0].oninput = inputs[1].oninput = update;
        buttons[0].onclick = function () { var range = validate(); if (range) opts.onPreview(range[0], range[1]); };
        buttons[1].onclick = function () { var range = validate(); if (range) opts.onSend(range[0], range[1]); };
        buttons[2].onclick = function () { clear(); };
        el.onkeydown = function (ev) {
            ev.stopPropagation();
            if (ev.isComposing) return;
            if (ev.key === 'Escape') { ev.preventDefault(); clear(); }
            if (ev.key === 'Enter' && ev.target.tagName === 'INPUT') { ev.preventDefault(); buttons[1].click(); }
        };
        update();
    }
    function closeEditor() { if (editor) editor.clear(true); }

    // 在波形元素上安装选区功能
    // opts: {
    //   waveEl,                  // 波形容器
    //   getDuration(),           // 返回音频时长（秒）
    //   onSend(inSec, outSec),   // 点「送入时间轴」时回调
    //   onChange(inSec, outSec), // 选区变化（可选）
    //   onClear()                // 清除选区（可选）
    // }
    function attach(opts) {
        var waveEl = opts.waveEl;
        if (!waveEl) return null;
        if (waveEl.__clipSel) return waveEl.__clipSel;

        if (!waveEl.style.position) waveEl.style.position = 'relative';

        // ---- 视觉层（不接收事件） ----
        var layer = document.createElement('div');
        layer.className = 'vcs-layer';
        waveEl.appendChild(layer);

        var bar = document.createElement('div');
        bar.className = 'vcs-bar';
        bar.style.display = 'none';
        layer.appendChild(bar);
        if(opts.source){
            bar.draggable=true;
            bar.title=opts.sourceRange?'拖到下方音轨 · Shift 横拖重选 · 双击清除':'拖到时间线仅使用选段 · 按住 Shift 重新选区';
            bar.style.pointerEvents='auto';
            bar.style.cursor='grab';
            bar.ondragstart=function(ev){api.drag(ev);};
            if(opts.sourceRange)bar.ondragend=function(){
                if(editor&&editor.clear===clear)editor.dragger.end();
            };
        }

        var actBar = document.createElement('div');
        actBar.className = 'vcs-actions';
        actBar.style.display = 'none';
        layer.appendChild(actBar);

        var lab = document.createElement('span');
        lab.className = 'vcs-lab';
        actBar.appendChild(lab);

        var btnSend = document.createElement('button');
        btnSend.className = 'vcs-btn';
        btnSend.textContent = '↧ 送入时间轴';
        btnSend.title = '只把选中的这一段插入到播放头位置（插入语义，不覆盖已有音频）';
        actBar.appendChild(btnSend);

        var btnClr = document.createElement('button');
        btnClr.className = 'vcs-btn vcs-btn-x';
        btnClr.textContent = '✕';
        btnClr.title = '清除选区（也可按 Esc）';
        actBar.appendChild(btnClr);

        // ---- 状态 ----
        var st = {
            inSec: null, outSec: null,
            down: false, moved: false,
            x0: 0, y0: 0, r0: 0,
            justDragged: false
        };

        function dur() {
            try { var d = opts.getDuration(); return (isFinite(d) && d > 0) ? d : 0; } catch (e) { return 0; }
        }
        function ratioOf(clientX) {
            var rect = waveEl.getBoundingClientRect();
            if (!rect.width) return 0;
            var r = (clientX - rect.left) / rect.width;
            return r < 0 ? 0 : (r > 1 ? 1 : r);
        }
        function normRange() {
            if (st.inSec === null || st.outSec === null) return null;
            var a = Math.min(st.inSec, st.outSec), b = Math.max(st.inSec, st.outSec);
            return { a: a, b: b };
        }

        function paint() {
            var d = dur();
            var rr = normRange();
            if (!d || !rr) {
                bar.style.display = 'none';
                actBar.style.display = 'none';
                return;
            }
            var pa = rr.a / d, pb = rr.b / d;
            bar.style.display = '';
            bar.style.left = (pa * 100) + '%';
            bar.style.width = Math.max(0.4, (pb - pa) * 100) + '%';

            actBar.style.display = opts.onPreview ? 'none' : '';
            lab.textContent = fmtSec(rr.a) + '→' + fmtSec(rr.b) + ' (' + (rr.b - rr.a).toFixed(2) + 's)';
            // 操作条贴选区左边缘；太靠右就左移，避免出界
            actBar.style.left = Math.min(pa * 100, 62) + '%';
        }

        function setRange(a, b, silent) {
            st.inSec = a;
            st.outSec = b;
            paint();
            if (!silent && opts.onChange) { try { opts.onChange(a, b); } catch (e) {} }
        }
        function clear(silent) {
            if (editor && editor.clear === clear) {
                if(editor.dragger)editor.dragger.cancel();
                editor.node.remove();
                document.body.classList.remove('vh-cut-active');
                document.removeEventListener('vh:panelchange', closeEditor);
                editor = null;
            }
            st.inSec = null;
            st.outSec = null;
            paint();
            if (!silent && opts.onClear) { try { opts.onClear(); } catch (e) {} }
        }

        // ---- 按下（捕获阶段，挂在 waveEl 上）----
        waveEl.addEventListener('mousedown', function (ev) {
            if (ev.button !== 0) return;
            // 点在选区操作条上：交给按钮自己处理
            if (ev.target && ev.target.closest && ev.target.closest('.vcs-actions')) return;
            if (!dur()) return;
            if(opts.sourceRange){
                if(!ev.shiftKey&&!opts.armed())return;
                ev.preventDefault();
                waveEl.draggable=false;
                st.previous=normRange();
            }else if(opts.source&&ev.target===bar&&!ev.shiftKey)return;
            if(opts.source)bar.draggable=false;
            st.down = true;
            if(opts.row)opts.row.draggable=false;
            st.moved = false;
            st.x0 = ev.clientX;
            st.y0 = ev.clientY;
            st.r0 = ratioOf(ev.clientX);
        }, true);

        // ---- 拖动 ----
        function onMove(ev) {
            if (!st.down) return;
            var dx = ev.clientX - st.x0, dy = ev.clientY - st.y0;
            if(opts.sourceRange){
                if(ev.buttons===0){abort();return;}
                if(!st.moved&&(Math.abs(dx)<10||Math.abs(dx)<Math.abs(dy)*1.4))return;
            }else if (!st.moved && Math.sqrt(dx * dx + dy * dy) < DRAG_PX) return;
            if (!st.moved && editor && editor.clear !== clear) editor.clear(true);
            st.moved = true;
            var d = dur();
            if (!d) return;
            var r = ratioOf(ev.clientX);
            setRange(st.r0 * d, r * d);
        }

        function release(){
            st.down=false;
            if(opts.sourceRange)waveEl.draggable=true;
            if(opts.row)opts.row.draggable=true;
            if(opts.source)bar.draggable=true;
        }
        function abort(){
            if(!st.down)return;
            release();
            if(st.previous)setRange(st.previous.a,st.previous.b,true);
            else clear(true);
        }
        function onUp() {
            if (!st.down) return;
            release();
            if(opts.sourceRange){
                if(!st.moved)return;
                const rr=normRange();
                if(!rr||rr.b-rr.a<0.0499999){
                    if(st.previous)setRange(st.previous.a,st.previous.b,true);
                    else clear(true);
                    st.justDragged=true;
                    setTimeout(()=>{st.justDragged=false;},0);return;
                }
                opts.disarm();
            }
            if (st.moved) {
                // 拖选完成：吃掉紧随的 click，避免触发「从该处播放」
                st.justDragged = true;
                if (opts.onPreview && normRange()) edit(opts, normRange(), dur(), setRange, clear);
                setTimeout(function () { st.justDragged = false; }, opts.sourceRange?0:280);
            }
        }
        if(opts.sourceRange)window.addEventListener('blur',abort);
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);

        // 拖选后吞掉尾随 click（捕获阶段，赶在库的 handler 之前）
        waveEl.addEventListener('click', function (ev) {
            if (st.justDragged) {
                ev.stopPropagation();
                ev.preventDefault();
            }
        }, true);

        // ---- 按钮 ----
        actBar.addEventListener('mousedown', function (ev) { ev.stopPropagation(); }, true);
        btnSend.addEventListener('click', function (ev) {
            ev.stopPropagation();
            ev.preventDefault();
            var rr = normRange();
            if (!rr || (rr.b - rr.a) < 0.05) return;
            if (opts.onSend) opts.onSend(rr.a, rr.b);
        });
        btnClr.addEventListener('click', function (ev) {
            ev.stopPropagation();
            ev.preventDefault();
            clear();
        });

        // 双击波形空白处清除
        waveEl.addEventListener('dblclick', function (ev) {
            if (ev.target && ev.target.closest && ev.target.closest('.vcs-actions')) return;
            if (normRange()) { ev.stopPropagation(); clear(); }
        }, true);

        // 仅清除当前库的选区，避免其他面板或输入法取消候选词时误清。
        function onEscape(ev) {
            if (ev.key !== 'Escape' || ev.defaultPrevented || ev.isComposing || ev.keyCode === 229) return;
            if (ev.target && (ev.target.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(ev.target.tagName))) return;
            if(st.down&&opts.sourceRange){abort();return;}
            if (normRange() && waveEl.offsetParent !== null) clear();
        }
        document.addEventListener('keydown', onEscape);

        var api = {
            // 虚拟列表滚动、换目录或搜索时，移除 document 对已卸载行的引用。
            dispose: function () {
                if (editor && editor.clear === clear) clear(true);
                if(opts.sourceRange)window.removeEventListener('blur',abort);
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onUp);
                document.removeEventListener('keydown', onEscape);
            },
            setRange: setRange,
            clear: clear,
            drag: function(ev){
                if(opts.sourceRange&&ev.target!==bar)return false;
                if(!normRange()&&!st.down)return false;
                if(st.down||!editor||editor.clear!==clear||!editor.dragger)ev.preventDefault();
                else editor.dragger.drag(ev);
                return true;
            },
            getRange: normRange,
            paint: paint
        };
        waveEl.__clipSel = api;
        return api;
    }

    if(window.addEventListener)window.addEventListener('unload',closeEditor);
    window.__vhClipSel = { attach: attach, fmtSec: fmtSec };
})();
