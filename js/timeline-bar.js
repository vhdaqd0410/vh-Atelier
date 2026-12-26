// vh-Atelier 时间线工具条：把常用的 PR 时间线动作做成一排常驻按钮
// 依赖：host.jsx 里的 tl* 函数（tlWorkspaces / tlSetWorkspace / tlDeleteKeyframes /
//       tlDeleteEffects / tlUnnest / tlSwapClips / tlSetIn / tlSetOut /
//       tlInOutFromSelection / tlClearInOut / tlStatus）
(function () {
    'use strict';
    if (window.__vhTimelineBar) return;

    var cs = null;
    try { cs = new CSInterface(); } catch (e) {}

    function call(code, cb) {
        if (!cs) { if (cb) cb('ERR:CSInterface 不可用'); return; }
        try { cs.evalScript(code, function (r) { if (cb) cb(String(r == null ? '' : r)); }); }
        catch (e) { if (cb) cb('ERR:' + e.message); }
    }

    function toast(msg, isErr) {
        try {
            if (window.__copyFlash) { window.__copyFlash(msg); return; }
        } catch (e) {}
        try { console.log('[timeline]', msg); } catch (e2) {}
    }

    // 解析 host 返回
    function run(code, okMsg, cb) {
        call(code, function (r) {
            var ok = r && r.indexOf('OK:') === 0;
            if (!ok) {
                var m = String(r || '').replace(/^ERR:/, '') || '未知错误';
                toast('✗ ' + m, true);
                try {
                    if (window.__vhLog && window.__vhLog.err) window.__vhLog.err('[timeline] 失败：' + m + ' ｜ 原始返回：' + String(r));
                } catch (e2) {}
                if (cb) cb(null, m);
                return;
            }
            var data = null;
            try { data = JSON.parse(r.slice(3)); } catch (e) { data = {}; }
            if (okMsg) toast('✓ ' + okMsg);
            // 关键：把 host 返回的完整数据写进运行日志，便于排查「点了没效果」
            try {
                if (window.__vhLog && window.__vhLog.info) {
                    window.__vhLog.info('[timeline] ' + okMsg + ' → ' + JSON.stringify(data));
                }
            } catch (e2) {}
            if (cb) cb(data, null);
            refresh();
        });
    }

    var defaultsKey = 'vh.timeline.defaults.v1';
    var factory = {episodes:'1-5', autoOpen:true, width:1080, height:1920, fps:25};
    var rates = [23.976,24,25,29.97,30,50,59.94,60];
    function validateDefaults(d) {
        if (![d.width,d.height].every(function(n){return Number.isInteger(n)&&n>=16&&n<=16384&&n%2===0;}))
            throw Error('宽和高需要是 16 到 16384 的偶数');
        if (rates.indexOf(d.fps)<0) throw Error('请选择帧率');
        var eps = parseEpInput(d.episodes);
        if (!eps.length || eps.length>60) throw Error('请填有效集数，最多 60 集，如 1-3,5');
        return d;
    }
    function defaults() {
        try {return validateDefaults(JSON.parse(localStorage.getItem(defaultsKey)));} catch(e){return factory;}
    }
    function caption(d) { return d.width+'×'+d.height+'·'+d.fps; }
    function updateTitles(){
        var d=defaults(), fmt=document.getElementById('tlSeqFmt'), ep=document.getElementById('tlSaveEp');
        if(fmt){
            fmt.textContent=caption(d);
            fmt.title='改为 '+caption(d)+' fps，点两次确认。右键修改默认值';
        }
        if(ep)ep.title='默认 '+d.episodes+' 集'+(d.autoOpen?'，创建后自动打开':'，仅创建')+'。右键修改默认值';
    }
    function saveDefaults(value) {
        localStorage.setItem(defaultsKey,JSON.stringify(validateDefaults(value)));
        updateTitles();
    }
    function editDefaults(ev) {
        ev.preventDefault();
        if(window.__vhToolbarSettings)window.__vhToolbarSettings(ev.currentTarget.id==='tlSeqFmt'?'width':'episodes');
    }

    // 点击两次确认，改完回读校验。
    function applySeqFormat() {
        toast('正在修改序列格式…');
        var dflt=defaults();
        var payload='tlSeqFmtPayload = '+JSON.stringify({width:dflt.width,height:dflt.height,fps:dflt.fps})+'; ';
        call(payload+'tlSetSeqFormatStr()', function (r) {
            if (!r || r.indexOf('OK:') !== 0) {
                var m = String(r || '').replace(/^ERR:/, '') || '未知错误';
                toast('✗ 改格式失败：' + m, true);
                try { if (window.__vhLog && window.__vhLog.err) window.__vhLog.err('[序列格式] 失败：' + m + ' ｜ ' + String(r)); } catch (e) {}
                return;
            }
            var d = null;
            try { d = JSON.parse(r.slice(3)); } catch (e) { d = null; }
            if (!d) { toast('✗ 改格式返回无法解析', true); return; }
            var b = d.before || {}, a = d.after || {};
            var line = (b.width || '?') + '×' + (b.height || '?') + ' ' + (b.fps || '?') + 'fps › ' +
                       (a.width || '?') + '×' + (a.height || '?') + ' ' + (a.fps || '?') + 'fps';
            var detail = '';
            try {
                detail = (d.attempts || []).map(function (x) {
                    return x.name + ':' + (x.sizeOk ? '尺寸OK' : '尺寸NO') + '/' + (x.rateOk ? '帧率OK' : '帧率NO') +
                           (x.err ? '（' + x.err + '）' : '');
                }).join('；');
            } catch (e2) {}
            if (d.matched) {
                toast('✓ 已生效：' + line);
                try { if (window.__vhLog && window.__vhLog.info) window.__vhLog.info('[序列格式] 已生效：' + line + '｜' + detail); } catch (e3) {}
            } else {
                // 直接改被 PR 拒绝 → 走备用方案：新建目标格式序列 + 把当前序列嵌进去
                toast('PR 拒绝直接改格式，正在用备用方案（新建序列并嵌套，原序列不动）…');
                call(payload+'tlRebuildToFormatStr()', function (r2) {
                    if (!r2 || r2.indexOf('OK:') !== 0) {
                        var m2 = String(r2 || '').replace(/^ERR:/, '') || '未知错误';
                        toast('✗ 备用方案也失败：' + m2, true);
                        try { if (window.__vhLog && window.__vhLog.err) window.__vhLog.err('[序列格式] 备用方案失败：' + m2); } catch (e5) {}
                        return;
                    }
                    var d2 = null;
                    try { d2 = JSON.parse(r2.slice(3)); } catch (e6) { d2 = null; }
                    if (!d2) { toast('备用方案返回无法解析', true); return; }
                    var f2 = d2.fmt || {};
                    var ok2 = Number(f2.width) === dflt.width && Number(f2.height) === dflt.height &&
                              Math.abs(Number(f2.fps) - dflt.fps) < 0.02;
                    var l2 = '已新建「' + d2.name + '」' + (f2.width || '?') + '×' + (f2.height || '?') + ' ' + (f2.fps || '?') + 'fps';
                    if (ok2) {
                        toast('✓ ' + l2 + '，原序列已作为嵌套放入；原序列本身没改动');
                        try {
                            if (window.__vhLog && window.__vhLog.info) {
                                window.__vhLog.info('[序列格式] 备用方案成功：' + JSON.stringify(d2));
                            }
                        } catch (e7) {}
                    } else {
                        toast('⚠ 新序列建出来了但格式不对：' + l2 + '｜请看运行日志', true);
                        try { if (window.__vhLog && window.__vhLog.warn) window.__vhLog.warn('[序列格式] 备用方案格式不符 ' + JSON.stringify(d2)); } catch (e8) {}
                    }
                    refresh();
                });
                var why = '直接改被拒绝，已走备用方案';
                if (d.sizeOk && !d.rateOk) why = '尺寸已改好，帧率没变（PR 不允许改时基）';
                else if (!d.sizeOk && d.rateOk) why = '帧率已改，尺寸没变';
                toast('⚠ ' + why + '：' + line, true);
                try {
                    if (window.__vhLog && window.__vhLog.warn) {
                        window.__vhLog.warn('[序列格式] 未生效 ' + why + '｜' + line + '｜' + detail + '｜原始：' + JSON.stringify(d.attempts || []));
                    }
                } catch (e4) {}
            }
            refresh();
        });
    }



    function deskTranslate(payload) {
        var pathMod = require('path'), fileSystem = require('fs');
        var baseDir = new CSInterface().getSystemPath(SystemPath.EXTENSION);
        var pyCandidates = [pathMod.join(baseDir,'runtime','python','python.exe'),
            pathMod.join(baseDir,'runtime','python.exe'),
            pathMod.join(require('os').homedir(),'AppData','Local','Programs','Python','Python310','python.exe')];
        var interpreter = pyCandidates.find(function (p) { return fileSystem.existsSync(p); }) || 'python';
        return new Promise(function (resolve,reject) {
            var child = require('child_process').execFile(interpreter,['-B','-I','-X','utf8',pathMod.join(baseDir,'py','desk_translate.py')],
                {encoding:'utf8',windowsHide:true,timeout:payload.install?1200000:180000,maxBuffer:2097152},function (err,stdout) {
                    if (err) return reject(Error('本地翻译未启动，请确认 Python 运行环境已安装，或缩短文本后重试。'));
                    try { resolve(JSON.parse(stdout)); } catch (e) { reject(Error('翻译组件未返回有效结果')); }
                });
            child.stdin.on('error',function(){reject(Error('无法连接本地翻译组件'));});
            child.stdin.end(JSON.stringify(payload),'utf8');
        });
    }
    function openTranslator() {
        var languages = {zh:'简体中文',en:'英文',zt:'繁体中文',ja:'日文',ko:'韩文',es:'西班牙语',fr:'法语',de:'德语',ru:'俄语',ar:'阿拉伯语',pt:'葡萄牙语',it:'意大利语',th:'泰语',vi:'越南语'};
        var ov = document.createElement('div');
        ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:12050;display:flex;align-items:flex-start;justify-content:center;padding-top:8vh;';

        var box = document.createElement('div');
        box.style.cssText = 'background:#161616;border:1px solid #3a3a3a;border-radius:8px;padding:14px 16px;width:min(92vw,620px);box-sizing:border-box;color:#ddd;font-size:12.5px;';

        var hd = document.createElement('div');
        hd.style.cssText = 'display:flex;align-items:center;gap:10px;margin-bottom:10px;';
        var ti = document.createElement('div');
        ti.textContent = '离线翻译';
        hd.style.flexWrap = 'wrap';
        ti.style.cssText = 'font-size:13px;color:#fff;flex:1;';
        hd.appendChild(ti);

        var sel = document.createElement('select');
        sel.style.cssText = 'width:120px;';
        Object.keys(languages).forEach(function (n) {
            var o = document.createElement('option');
            o.value = n;
            o.textContent = languages[n];
            sel.appendChild(o);
        });
        var source = sel.cloneNode(true);
        source.insertBefore(new Option('自动识别','auto'),source.firstChild);
        source.value='auto';source.title='原文语言';sel.title='目标语言';
        sel.insertBefore(new Option('中英互译','auto'),sel.firstChild);
        sel.value='auto';source.style.width=sel.style.width='94px';
        hd.appendChild(source);hd.appendChild(document.createTextNode('→'));
        hd.appendChild(sel);

        box.appendChild(hd);

        var ta = document.createElement('textarea');
        ta.placeholder = '粘贴或输入要翻译的内容（若时间轴/阅读器里有选中文字，会自动带过来）';
        ta.style.cssText = 'width:100%;height:110px;resize:vertical;background:#0f0f0f;color:#ddd;border:1px solid #333;border-radius:5px;padding:8px;font-size:12.5px;line-height:1.6;box-sizing:border-box;';
        try {
            var s = window.getSelection && window.getSelection().toString();
            if (s && s.trim()) ta.value = s.trim();
        } catch (e) {}
        box.appendChild(ta);

        var row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:8px;margin-top:10px;';
        var go = document.createElement('button');
        go.textContent = '翻译';
        go.style.cssText = 'flex:1;background:#1e3a2a;color:#7fd68b;border:1px solid #2a5a3a;border-radius:5px;padding:6px 0;cursor:pointer;font-size:12.5px;';
        var cp = document.createElement('button');
        cp.textContent = '复制结果';
        cp.style.cssText = 'background:#2a2a2a;color:#ccc;border:1px solid #444;border-radius:5px;padding:6px 14px;cursor:pointer;font-size:12.5px;';
        var cl = document.createElement('button');
        cl.textContent = '关闭';
        cl.style.cssText = 'background:#3a3a3a;color:#ddd;border:1px solid #4a4a4a;border-radius:5px;padding:6px 14px;cursor:pointer;font-size:12.5px;';
        row.appendChild(go); row.appendChild(cp); row.appendChild(cl);
        box.appendChild(row);

        var out = document.createElement('div');
        out.style.cssText = 'margin-top:10px;min-height:54px;max-height:34vh;overflow:auto;background:#101010;border:1px solid #2a2a2a;border-radius:5px;padding:8px;white-space:pre-wrap;line-height:1.7;color:#cfe8d8;';
        out.textContent = '（结果会显示在这里）';
        box.appendChild(out);

        var tip = document.createElement('div');
        tip.style.cssText = 'margin-top:6px;color:#7a7a7a;font-size:11px;';
        tip.textContent = '原文仅在本机处理。首次使用其他语种需下载语言包，非中英互译经英文中转。';
        tip.style.color='#afbdce';ta.maxLength=6000;
        var installBtn=document.createElement('button');
        installBtn.textContent='下载所需语言包'; installBtn.hidden=true;
        box.appendChild(installBtn);
        box.appendChild(tip);

        function close() { if (ov.parentNode) ov.parentNode.removeChild(ov); }
        cl.addEventListener('click', close);
        ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
        cp.addEventListener('click', function () {
            try { window.__copyText && window.__copyText(out.textContent || ''); } catch (e) {}
        });

        var needed=null;
        function resetPackage(){needed=null;installBtn.hidden=true;}
        ta.oninput=sel.onchange=source.onchange=resetPackage;
        async function runLocal(installing){
            var text = String(ta.value || '').trim();
            if (!text) { out.textContent = '先输入或选中要翻译的内容'; return; }
            var payload=installing?needed:{text:text,from:source.value,to:sel.value};
            if(!payload)return;
            resetPackage();
            ta.disabled=source.disabled=sel.disabled=go.disabled=cp.disabled=true;
            out.textContent=installing?'正在下载语言包，请稍候…':'正在本机翻译…';
            try {
                var result=await deskTranslate(payload);
                if(result.error) throw Error(result.error);
                if(result.missing){
                    var pairs=result.missing.map(function(p){return p.split('-').map(function(k){return languages[k];}).join(' → ');});
                    needed={install:true,from:result.missing[0].split('-')[0],to:result.missing[result.missing.length-1].split('-')[1]};
                    out.textContent='需下载 '+pairs.join('、')+' 语言包。来源 Argos Translate，下载后可以离线使用。';
                    installBtn.hidden=false;
                }else out.textContent=result.installed?'语言包已安装，点击翻译即可使用。':result.out;
            }catch(e){out.textContent=e.message||'本地翻译失败，请重试';}
            finally{ta.disabled=source.disabled=sel.disabled=go.disabled=cp.disabled=false;}
        }
        go.onclick=function(){runLocal(false);};
        installBtn.onclick=function(){runLocal(true);};

        ov.appendChild(box);
        document.body.appendChild(ov);
    }

    // 状态显示
    var statusPending = false;
    function refresh() {
        var st = document.getElementById('tlStatusText');
        if (!st || statusPending || document.hidden) return;
        statusPending = true;
        var watchdog = setTimeout(function () { statusPending = false; }, 8000);
        call('tlStatus()', function (r) {
            clearTimeout(watchdog);
            statusPending = false;
            if (!r || r.indexOf('OK:') !== 0) {
                st.textContent = '未读取到序列，点击重试';
                st.title = st.textContent;
                return;
            }
            var d = null;
            try { d = JSON.parse(r.slice(3)); } catch (e) { d = null; }
            if (!d) { st.textContent = ''; return; }
            var parts = [];
            if (window.VHEpisode) window.VHEpisode.follow(d);
            if (d.seq) parts.push(d.seq);
            else parts.push('无激活序列');
            parts.push('选中 ' + (d.selCount || 0));
            if (d.inSec >= 0 || d.outSec >= 0) {
                parts.push('I/O ' + (d.inSec >= 0 ? d.inSec.toFixed(2) : '—') + ' ~ '
                    + (d.outSec >= 0 ? d.outSec.toFixed(2) : '—'));
            }
            if (d.fmt && d.fmt.width) {
                parts.push(d.fmt.width + '×' + d.fmt.height + ' ' + (d.fmt.fps || '?') + 'fps');
            }
            if (d.qe === false) parts.push('QE 不可用');
            var text = parts.join(' · ');
            if (st.textContent !== text) st.textContent = text;
            st.title = text + '　点击刷新';
        });
    }

    function loadWorkspaces() {
        var sel = document.getElementById('tlWsSel');
        if (!sel) return;
        call('tlWorkspaces()', function (r) {
            if (!r || r.indexOf('OK:') !== 0) return;
            var d = null;
            try { d = JSON.parse(r.slice(3)); } catch (e) { return; }
            if (!d || !d.list || !d.list.length) return;
            sel.innerHTML = '<option value="">工作区…</option>';
            d.list.forEach(function (n) {
                var o = document.createElement('option');
                o.value = n; o.textContent = n;
                sel.appendChild(o);
            });
        });
    }


    // ---------- 另存分集工程 ----------
    // 输入格式：1-5 或 1,3,5 或 1-3,7
    function parseEpInput(str) {
        var s = String(str || '').replace(/[，、；;]/g, ',')
            .replace(/[－—–]/g, '-').replace(/\s+/g, '');
        if (!/^\d{1,6}(-\d{1,6})?(,\d{1,6}(-\d{1,6})?)*$/.test(s) || s.split(/[,-]/).some(function(n){return !Number(n);})) return [];
        var out = [], seen = {};
        var parts = s.split(',');
        for (var i = 0; i < parts.length; i++) {
            var p = parts[i];
            if (!p) continue;
            var m = p.match(/^(\d+)-(\d+)$/);
            if (m) {
                var a = parseInt(m[1], 10), b = parseInt(m[2], 10);
                if (a > b) { var t = a; a = b; b = t; }
                if (b - a > 200) b = a + 200;      // 防手滑
                for (var n = a; n <= b; n++) {
                    if (!seen[n]) { seen[n] = 1; out.push(n); }
                }
            } else {
                var v = parseInt(p, 10);
                if (isFinite(v) && v > 0 && !seen[v]) { seen[v] = 1; out.push(v); }
            }
        }
        out.sort(function (x, y) { return x - y; });
        return out;
    }

    function saveEpisodeProjects() {
        var opts = defaults();
        var raw = window.prompt(
            '要生成的集数（右键工具栏按钮可改默认值）\n\n写法示例：\n  1-5      第1到5集\n  1,3,5    指定几集\n  1-3,7    混合',
            opts.episodes
        );
        if (raw === null) return;           // 用户取消
        var eps = parseEpInput(raw);
        if (!eps.length) {
            toast('✗ 集数格式不正确，示例：1-5 或 1,3,5', true);
            return;
        }
        if (eps.length > 60) {
            toast('✗ 一次最多 60 集', true);
            return;
        }

        toast('正在复制工程（' + eps.length + ' 个）…');
        call('tlSaveEpisodeCopies(' + JSON.stringify(JSON.stringify(eps)) + ')', function (r) {
            if (!r || r.indexOf('OK:') !== 0) {
                var msg = String(r || '').replace(/^ERR:/, '') || '未知错误';
                toast('✗ ' + msg, true);
                try {
                    if (window.__vhLog && window.__vhLog.err) window.__vhLog.err('[另存工程] ' + msg);
                } catch (e) {}
                return;
            }
            var d = null;
            try { d = JSON.parse(r.slice(3)); } catch (e) { d = null; }
            if (!d) { toast('✗ 返回解析失败', true); return; }

            var made = d.created || [];
            var failed = d.failed || [];
            var fresh = made.filter(function (x) { return !x.skipped; });
            var skipped = made.filter(function (x) { return x.skipped; });

            var summary = '已创建 ' + fresh.length + ' 个工程';
            if (skipped.length) summary += '，已存在跳过 ' + skipped.length + ' 个';
            if (failed.length) summary += '，失败 ' + failed.length + ' 个';
            toast('✓ ' + summary);
            try {
                if (window.__vhLog && window.__vhLog.info) {
                    window.__vhLog.info('[另存工程] 项目ID=' + d.projId + ' 目录=' + d.dir
                        + ' 结果=' + JSON.stringify(made) + ' 失败=' + JSON.stringify(failed));
                }
            } catch (e) {}

            // 依次打开刚创建的工程，并切到对应序列
            if (opts.autoOpen) openSequentially(fresh, 0);
        });
    }

    // 逐个打开（PR 一次只能有一个工程窗口在前，串行更稳）
    function openSequentially(list, idx) {
        if (idx >= list.length) {
            toast('✓ 全部工程已打开');
            return;
        }
        var it = list[idx];
        toast('正在打开 ' + it.name + ' (' + (idx + 1) + '/' + list.length + ')…');
        call('tlOpenProject(' + JSON.stringify(it.path) + ')', function (r2) {
            var okOpen = r2 && r2.indexOf('OK:') === 0;
            if (!okOpen) {
                try {
                    if (window.__vhLog && window.__vhLog.err) {
                        window.__vhLog.err('[另存工程] 打开失败 ' + it.name + ' → ' + r2);
                    }
                } catch (e) {}
                setTimeout(function () { openSequentially(list, idx + 1); }, 600);
                return;
            }
            // 打开后等 PR 完成装载，再切序列
            setTimeout(function () {
                call('tlActivateSequenceByName(' + JSON.stringify(String(it.ep)) + ')', function (r3) {
                    try {
                        if (window.__vhLog && window.__vhLog.info) {
                            window.__vhLog.info('[另存工程] 切序列 第' + it.ep + '集 → ' + r3);
                        }
                    } catch (e) {}
                    setTimeout(function () { openSequentially(list, idx + 1); }, 700);
                });
            }, 1800);
        });
    }

    function build() {
        var host = document.getElementById('tlBar');
        if (!host || host.__built) return;
        host.__built = true;

        var bar = document.createElement('div');
        bar.className = 'tl-bar';

        function btn(id, label, title, fn, cls) {
            var b = document.createElement('button');
            b.type = 'button';
            b.id = id;
            b.className = 'tl-btn' + (cls ? ' ' + cls : '');
            b.textContent = label;
            b.title = title || label;
            b.addEventListener('click', fn);
            bar.appendChild(b);
            return b;
        }

        // 对改变素材或序列的操作给出就地确认，离开按钮自动取消。
        function confirmButton(id, label, title, confirmText, action) {
            var timer = null, notice = null, pending = '';
            function reset() {
                clearTimeout(timer);
                timer = null;
                if (notice) { notice.remove(); notice = null; }
                pending = '';
                control.removeAttribute('aria-describedby');
                control.classList.remove('tl-armed');
                control.textContent = id==='tlSeqFmt'?caption(defaults()):label;
            }
            var control = btn(id, label, title + '（点击两次确认）', function () {
                if (timer && (id !== 'tlSeqFmt' || pending === caption(defaults()))) {
                    reset();
                    action();
                    return;
                }
                if (timer) reset();
                if (id === 'tlSeqFmt') {
                    pending = caption(defaults());
                    notice = document.createElement('div');
                    notice.id = 'tlFormatNotice';
                    notice.setAttribute('role', 'alert');
                    notice.textContent = '将当前序列改为 ' + pending + ' fps · 5 秒内再次点击确认，Esc 取消';
                    host.appendChild(notice);
                    control.setAttribute('aria-describedby', notice.id);
                }
                control.textContent = confirmText;
                control.classList.add('tl-armed');
                timer = setTimeout(reset, 5000);
            });
            control.addEventListener('blur', reset);
            control.addEventListener('contextmenu', reset);
            window.addEventListener('blur', reset);
            control.addEventListener('keydown', function (ev) {
                if (ev.key === 'Escape') reset();
                if (ev.repeat && (ev.key === 'Enter' || ev.key === ' ')) ev.preventDefault();
            });
        }

        // 工作区下拉
        var sel = document.createElement('select');
        sel.id = 'tlWsSel';
        sel.className = 'tl-sel';
        sel.title = '切换工作区';
        sel.innerHTML = '<option value="">工作区…</option>';
        sel.addEventListener('change', function () {
            var v = sel.value;
            if (!v) return;
            run('tlSetWorkspace(' + JSON.stringify(v) + ')', '已切到「' + v + '」');
        });
        bar.appendChild(sel);

        // ---- 保留的功能（均为官方 API 可靠支持）----
        // 删全部关键帧：一次清空 + 关掉秒表开关 + 强制刷新界面
        confirmButton('tlDelKeyAll', '删全部关键帧', '删除选中片段所有关键帧，并关掉秒表开关', '确认删除',
            function () { run('tlDeleteKeyframes()', '已删全部关键帧'); });

        // 另存分集工程：复制当前工程为多份（按集号命名）并逐个打开
        btn('tlSaveEp', '另存分集工程', '按指定集数复制当前工程，命名 <项目ID>-第N集，并自动打开', saveEpisodeProjects);

        // 序列格式支持自定义，保留二次确认。
        confirmButton('tlSeqFmt', '1080×1920·25', '把当前序列改成 1080×1920 / 25fps',
            '再次点击确认', applySeqFormat);

        // 入点 / 出点：按播放头设置
        btn('tlIn', '入点', '把当前播放头位置设为序列入点',
            function () { run('tlSetIn()', '已设入点'); });
        btn('tlOut', '出点', '把当前播放头位置设为序列出点',
            function () { run('tlSetOut()', '已设出点'); });
        // 按选中片段的整体范围设 I/O
        btn('tlInOutSel', '片段→I/O', '按选中片段的整体范围设置入点出点',
            function () { run('tlInOutFromSelection()', '已按片段设 I/O'); });

        // 诊断：只读探测，排查用
        btn('tlTranslate', '翻译', '本机离线翻译，按需安装语言包，不上传文本', openTranslator);

        btn('tlDiag', '诊断', '只读探测：打印序列/QE/组件/关键帧的真实结构，用于排查',
            function () {
                toast('正在诊断…');
                call('tlProbe()', function (r) {
                    try {
                        var d = null;
                        try { d = JSON.parse(String(r || '').slice(3)); } catch (e) {}
                        if (d && d.lines) {
                            d.lines.forEach(function (ln) {
                                if (window.__vhLog && window.__vhLog.info) window.__vhLog.info('[诊断] ' + ln);
                            });
                        } else if (window.__vhLog && window.__vhLog.info) {
                            window.__vhLog.info('[诊断] ' + String(r));
                        }
                    } catch (e2) {}
                    toast('诊断完成，请看运行日志');
                });
            });


        host.appendChild(bar);
        ['tlSeqFmt','tlSaveEp'].forEach(function(id){
            document.getElementById(id).addEventListener('contextmenu',editDefaults);
        });
        updateTitles();

        // 收起按钮区时，序列信息和手动刷新仍保留。
        var st = document.getElementById('tlStatusText');
        if (st) st.addEventListener('click', refresh);
        var toggle = document.getElementById('atTimelineToggle');
        if (toggle) {
            function setCollapsed(collapsed) {
                host.hidden = collapsed;
                toggle.setAttribute('aria-expanded', String(!collapsed));
                toggle.title = collapsed ? '展开时间线工具' : '收起时间线工具';
            }
            try { setCollapsed(localStorage.getItem('vh.atelier.timelineCollapsed') === '1'); }
            catch (e) { setCollapsed(false); }
            toggle.addEventListener('click', function () {
                setCollapsed(!host.hidden);
                try { localStorage.setItem('vh.atelier.timelineCollapsed', host.hidden ? '1' : '0'); } catch (e) {}
            });
        }

        loadWorkspaces();
        refresh();
        // 切回工具台/面板时刷新一次
        setInterval(refresh, 5000);
        document.addEventListener('visibilitychange', refresh);
    }

    // 面板可能后加载；等 DOM 就绪
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', build);
    } else {
        build();
    }

    window.__vhTimelineBar = { refresh: refresh, loadWorkspaces: loadWorkspaces, defaults:defaults, saveDefaults:saveDefaults, validate:validateDefaults, factory:factory, rates:rates };
})();
