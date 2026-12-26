// vh-Atelier 板块：换音色（Seed-VC 语音转换）
// 布局参考「语音克隆 / Breeze 朗读」；源音频可直接取时间轴选中片段，结果一键插回时间轴。
// 引擎走外部便携包「音色转换_便携版」：<pkg>\runtime\python\python.exe <pkg>\app\pipeline.py
(function () {
    'use strict';

    var csInterface = new CSInterface();
    var fs = require('fs');
    var path = require('path');
    var child_process = require('child_process');

    var extRoot = csInterface.getSystemPath(SystemPath.EXTENSION);
    var PKG_KEY = 'vh_vc_pkg_v1';
    var SRC_KEY = 'vh_vc_src_v1';

    var el = {
        dot: document.getElementById('vcvDot'),
        text: document.getElementById('vcvText'),
        recheck: document.getElementById('vcvRecheck'),
        setup: document.getElementById('vcvSetup'),
        cfg: document.getElementById('vcvCfg'),
        pkgInput: document.getElementById('vcvPkgInput'),
        pkgBrowse: document.getElementById('vcvPkgBrowse'),
        pkgSave: document.getElementById('vcvPkgSave'),

        srcRow: document.getElementById('vcvSrcRow'),
        srcInfo: document.getElementById('vcvSrcInfo'),
        grabClip: document.getElementById('vcvGrabClip'),
        pickFile: document.getElementById('vcvPickFile'),
        srcWave: document.getElementById('vcvSrcWave'),

        refSel: document.getElementById('vcvRefSel'),
        refBrowse: document.getElementById('vcvRefBrowse'),
        refEdit: document.getElementById('vcvRefEdit'),
        refPlay: document.getElementById('vcvRefPlay'),
        refWave: document.getElementById('vcvRefWave'),

        engine: document.getElementById('vcvEngine'),
        fetchV2: document.getElementById('vcvFetchV2'),
        v1Box: document.getElementById('vcvV1Box'),
        v2Box: document.getElementById('vcvV2Box'),
        steps: document.getElementById('vcvSteps'),
        cfgRate: document.getElementById('vcvCfgRate'),
        cands: document.getElementById('vcvCands'),
        sim: document.getElementById('vcvSim'),
        intel: document.getElementById('vcvIntel'),
        lenAdj: document.getElementById('vcvLenAdj'),
        topP: document.getElementById('vcvTopP'),
        temp: document.getElementById('vcvTemp'),
        repPen: document.getElementById('vcvRepPen'),
        style: document.getElementById('vcvStyle'),

        gen: document.getElementById('vcvGen'),
        stop: document.getElementById('vcvStop'),
        prog: document.getElementById('vcvProg'),
        progText: document.getElementById('vcvProgText'),
        outWave: document.getElementById('vcvOutWave'),
        outInfo: document.getElementById('vcvOutInfo'),
        insTrack: document.getElementById('vcvInsTrack'),
        insPos: document.getElementById('vcvInsPos'),
        insCustom: document.getElementById('vcvInsCustom'),
        insBtn: document.getElementById('vcvInsBtn'),
        binBtn: document.getElementById('vcvBinBtn'),
        logBody: document.getElementById('vcvLogBody'),
        logClear: document.getElementById('vcvLogClear')
    };

    var state = {
        pkg: '',
        py: '',
        app: '',
        pipeline: '',
        refs: [],
        refPath: '',
        srcMode: 'clip',
        srcClip: null,
        srcFile: '',
        srcWav: '',
        preparing: false,
        outWav: '',
        outStart: null,
        child: null,
        fetchChild: null,
        fetching: false,
        startedAt: 0,
        tick: null,
        probed: false
    };

    function log(msg, type) {
        try {
            var t = new Date();
            function p2(n) { return (n < 10 ? '0' : '') + n; }
            var line = document.createElement('div');
            line.textContent = '[' + p2(t.getHours()) + ':' + p2(t.getMinutes()) + ':' + p2(t.getSeconds()) + '] ' + msg;
            line.style.color = type === 'err' ? '#f2879a' : (type === 'ok' ? '#78d98a' : (type === 'warn' ? '#e6c469' : '#8a8a8a'));
            if (el.logBody) {
                el.logBody.appendChild(line);
                el.logBody.scrollTop = el.logBody.scrollHeight;
            }
            try {
                if (window.__vhLog) {
                    if (type === 'err') window.__vhLog.err('[vc] ' + msg);
                    else if (type === 'warn') window.__vhLog.warn('[vc] ' + msg);
                    else window.__vhLog.info('[vc] ' + msg);
                }
            } catch (e) {}
        } catch (e2) {}
    }

    function setStatus(msg, type) {
        if (!el.text) return;
        el.text.textContent = msg;
        if (el.dot) {
            el.dot.style.background = type === 'ok' ? '#78d98a' : (type === 'err' ? '#f2879a' : (type === 'warn' ? '#e6c469' : '#8a8a8a'));
        }
    }

    function clampNum(node, min, max, dflt) {
        var v = parseFloat(node && node.value);
        if (isNaN(v)) v = dflt;
        return Math.min(max, Math.max(min, v));
    }

    function clampInt(node, min, max, dflt) {
        var v = parseInt(node && node.value, 10);
        if (isNaN(v)) v = dflt;
        return Math.min(max, Math.max(min, v));
    }

    // v2 的四份专用权重和底层模型是两组依赖。离线运行时，仓库名必须能从缓存解析。
    function inspectV2(pkg) {
        var appDir = path.join(pkg, 'app'), missing = [];
        function large(file, size) {
            try { return fs.statSync(file).size >= size; } catch (e) { return false; }
        }
        [['Plachta__Seed-VC/v2/cfm_small.pth', 353349694, 'CFM'],
         ['Plachta__Seed-VC/v2/ar_base.pth', 358846893, 'AR'],
         ['Plachta__ASTRAL-quantization/bsq32/bsq32_light.pth', 78156693, 'BSQ32'],
         ['Plachta__ASTRAL-quantization/bsq2048/bsq2048_light.pth', 78181599, 'BSQ2048']].forEach(function (w) {
            if (!large(path.join(appDir, 'local_models', w[0]), w[1] * .98)) missing.push(w[2]);
        });
        var config;
        try { config = fs.readFileSync(path.join(appDir, 'configs/v2/vc_wrapper.yaml'), 'utf8'); }
        catch (e) { return missing.concat('v2 配置'); }
        ['openai/whisper-small','facebook/hubert-large-ll60k','nvidia/bigvgan_v2_22khz_80band_256x'].forEach(function (id) {
            if (config.indexOf(id) === -1) return;
            var local = path.join(appDir, 'local_models', id.replace('/', '__'));
            if (id.indexOf('facebook/') === 0) {
                var hub = path.join(extRoot, 'models', 'seed-v2', id.replace('/', '__'));
                if ([hub,local].some(function (p) {
                    return large(path.join(p,'pytorch_model.bin'),1261920069) &&
                        large(path.join(p,'config.json'),10) && large(path.join(p,'preprocessor_config.json'),10);
                })) return;
            } else if (large(path.join(local,'config.json'),10) &&
                       large(path.join(local,id.indexOf('openai/')===0?'tokenizer.json':'bigvgan_generator.pt'),1024)) return;
            var dir = path.join(appDir, 'cache', 'hub', 'models--' + id.replace('/', '--'));
            try {
                var rev = fs.readFileSync(path.join(dir, 'refs', 'main'), 'utf8').trim();
                var folder = path.join(dir, 'snapshots', rev);
                var weights = id.indexOf('openai/') === 0 ? ['tokenizer.json'] :
                    ['model.safetensors', 'pytorch_model.bin', 'bigvgan_generator.pt'];
                if (large(path.join(folder, 'config.json'), 10) && weights.some(function (name) {
                    return large(path.join(folder, name), 1024);
                })) return;
            } catch (e) {}
            missing.push(id.split('/')[1]);
        });
        return missing;
    }
    window.__vhV2Status = function (pkg) {
        if (!pkg) pkg = pkgCandidates().find(function (p) { return probePkg(p).ok; });
        if (!pkg) return '未找到便携包';
        var miss = inspectV2(pkg);
        return miss.length ? '请检查离线依赖 · ' + miss.join('、') + '。可先用 v1' : '已找到 v2 依赖';
    };
    function engineStatus() {
        if (state.fetching || state.child || state.preparing) return;
        if(el.engine && el.engine.value==='cpp' && window.VHModels){
            var ok=window.VHModels.ready('cosy');
            setStatus(ok?'共用 CosyVoice3 已就绪':'首次使用请下载共用模型 · 2.26 GB',ok?'ok':'warn');
            if(el.cfg)el.cfg.style.display='none';
            return;
        }
        if (!state.pkg) {setStatus('请选择原版便携包目录或切到 audio.cpp','warn');return;}
        if (el.engine && el.engine.value === 'v2') {
            var msg = window.__vhV2Status(state.pkg);
            setStatus(msg, msg.indexOf('请检查') === 0 ? 'warn' : 'ok');
        } else setStatus('已找到换音色 v1 引擎', 'ok');
    }

    function syncEngineUI() {
        engineStatus();
        var eng = (el.engine && el.engine.value) || 'v1';
        if (el.v1Box) el.v1Box.style.display = (eng === 'v1') ? '' : 'none';
        if (el.v2Box) el.v2Box.style.display = (eng === 'v2') ? '' : 'none';
        if (el.fetchV2) {
            el.fetchV2.title=eng==='cpp'?'查看共用的 CosyVoice3 下载状态':'补齐专用权重和 HuBERT，复用本地 Whisper 和 BigVGAN';
            el.fetchV2.hidden = eng === 'v1' && !state.fetching;
            if(!state.fetching)el.fetchV2.textContent=eng==='cpp'?'共用模型':'⬇ v2 权重';
        }
        log('引擎切换：' + eng + (eng === 'v2' ? '（抑制源音色，参数更敏感）' : '（通用，速度快）'));
    }

    function setProg(pct, text) {
        if (el.prog) el.prog.style.width = Math.max(0, Math.min(100, pct)) + '%';
        if (el.progText && text !== undefined) el.progText.textContent = text;
    }

    // ---------- 引擎探测 ----------
    function pkgCandidates() {
        var list = [];
        try {
            var saved = localStorage.getItem(PKG_KEY);
            if (saved) list.push(saved);
        } catch (e) {}
        list.push('F:\\OH-WorkSpace\\音色转换_便携版');
        list.push('D:\\音色转换_便携版');
        list.push('C:\\音色转换_便携版');
        list.push(path.join(extRoot, 'tools', '音色转换_便携版'));
        return list;
    }

    function probePkg(pkg) {
        var py = path.join(pkg, 'runtime', 'python', 'python.exe');
        var appDir = path.join(pkg, 'app');
        var pipeline = path.join(appDir, 'pipeline.py');
        return { ok: fs.existsSync(py) && fs.existsSync(pipeline), py: py, app: appDir, pipeline: pipeline };
    }

    function detectPkg() {
        var cands = pkgCandidates();
        var hit = null;
        for (var i = 0; i < cands.length; i++) {
            try {
                var r = probePkg(cands[i]);
                if (r.ok) { hit = { pkg: cands[i], info: r }; break; }
            } catch (e) {}
        }
        if (!hit) {
            state.pkg = '';
            state.refs = listRefs();
            renderRefs();
            if(el.engine&&el.engine.value==='cpp'&&window.VHModels){engineStatus();return false;}
            setStatus('未找到「音色转换」便携包，点「⚙ 设置」指定目录', 'err');
            if (el.cfg) el.cfg.style.display = '';
            return false;
        }
        state.pkg = hit.pkg;
        state.py = hit.info.py;
        state.app = hit.info.app;
        state.pipeline = hit.info.pipeline;
        state.refs = listRefs();
        renderRefs();
        engineStatus();
        if (el.text) el.text.title = hit.pkg;
        if (el.cfg) el.cfg.style.display = 'none';
        return true;
    }

    function refLibrary() { return path.join(extRoot, 'collect', 'voice_refs'); }

    function listRefs() {
        var out = [];
        try {
            fs.readdirSync(refLibrary()).forEach(function (n) {
                if (/\.wav$/i.test(n)) out.push(path.join(refLibrary(), n));
            });
        } catch (e) {}
        if (!state.pkg) return out;
        try {
            var dir = path.join(state.app, 'refs');
            fs.readdirSync(dir).forEach(function (n) {
                if (/\.(wav|mp3|flac|m4a|ogg)$/i.test(n)) out.push(path.join(dir, n));
            });
        } catch (e) {}
        return out;
    }

    function baseName(p) { return String(p || '').split(/[\\/]/).pop(); }

    function renderRefs() {
        if (!el.refSel) return;
        el.refSel.innerHTML = '';
        if (!state.refs.length) {
            var o = document.createElement('option');
            o.value = '';
            o.textContent = '（便携包 refs 里没有参考音频，请手选）';
            el.refSel.appendChild(o);
            return;
        }
        state.refs.forEach(function (p) {
            var op = document.createElement('option');
            op.value = p;
            op.textContent = baseName(p);
            el.refSel.appendChild(op);
        });
        var saved = '';
        try { saved = localStorage.getItem('vh_vc_ref_v1') || ''; } catch (e) {}
        var pick = state.refs.indexOf(saved) >= 0 ? saved : state.refs[0];
        el.refSel.value = pick;
        state.refPath = pick;
        mountRefWave(pick);
    }

    function mountRefWave(p) {
        if (!el.refWave || !p) return;
        try {
            if (window.__vcvRefWave && window.__vcvRefWave.destroy) window.__vcvRefWave.destroy();
        } catch (e) {}
        el.refWave.innerHTML = '';
        if (!window.vhWave) { el.refWave.style.display = 'none'; return; }
        el.refWave.style.display = '';
        try {
            window.__vcvRefWave = window.vhWave.mount(el.refWave, p, { height: 52 });
        } catch (e) { log('参考音频波形加载失败：' + (e && e.message), 'warn'); }
    }

    // ---------- 源音频 ----------
    function setSrcMode(m) {
        if (m !== 'file') m = 'clip';
        state.srcMode = m;
        el.grabClip.hidden = m === 'file';
        el.pickFile.hidden = m === 'clip';
        mountSrcWave(null);
        if (el.srcRow) {
            Array.prototype.forEach.call(el.srcRow.querySelectorAll('.vc-mode'), function (b) {
                b.classList.toggle('active', b.getAttribute('data-src') === m);
                b.setAttribute('aria-pressed', String(b.getAttribute('data-src') === m));
            });
        }
        try { localStorage.setItem(SRC_KEY, m); } catch (e) {}
        updateSrcInfo();
    }

    function updateSrcInfo() {
        if (!el.srcInfo) return;
        if (state.srcMode === 'clip') {
            if (state.srcClip) {
                var c = state.srcClip;
                var dur = Math.max(0, (c.outPoint - c.inPoint));
                el.srcInfo.innerHTML = '🎬 <b>' + esc(baseName(c.mediaPath)) + '</b>　序列位置 ' + Number(c.seqStart).toFixed(2) +
                    's　时长 ' + dur.toFixed(2) + 's';
            } else {
                el.srcInfo.textContent = '在时间轴选中一个音频块，点「读取选中」';
            }
        } else {
            el.srcInfo.innerHTML = state.srcFile ? ('📄 <b>' + esc(baseName(state.srcFile)) + '</b>') : '选择一个本地音频/视频文件';
        }
    }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
        });
    }

    function saveTargetClip() {
        var button = document.getElementById('vcvRefGrab'), name = document.getElementById('vcvRefName');
        var label = name.value.trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0,42) || '时间轴';
        button.disabled = true;
        function fail(msg) { button.disabled = false; setStatus(msg, 'err'); }
        csInterface.evalScript('vcGetSelectedClipStr()', function (raw) {
            var data;
            try { data = JSON.parse(raw); } catch (e) {}
            var clip = data && data.clip;
            if (!clip || !clip.mediaPath) return fail((data && data.error) || '请选中一段干净的人声');
            var start = Number(clip.inPoint), length = Number(clip.outPoint) - start;
            if (!(start >= 0 && length >= .5 && isFinite(length))) return fail('请选择至少半秒的音频，建议 5 至 20 秒');
            try {
                fs.mkdirSync(refLibrary(), { recursive: true });
                var file = path.join(refLibrary(), label + '_' + Date.now() + '.wav');
                var temp = file + '.part';
                child_process.execFile(path.join(extRoot, 'bin', 'ffmpeg-win32-x64.exe'),
                    ['-nostdin','-n','-v','error','-ss',String(start),'-i',clip.mediaPath,'-t',String(Math.min(30,length)),
                     '-vn','-ac','1','-ar','44100','-c:a','pcm_s16le','-f','wav',temp],
                    { timeout: 60000, windowsHide: true }, function (err) {
                        try {
                            if (err || fs.statSync(temp).size < 1000) throw Error('片段中没有可用的音频');
                            fs.renameSync(temp, file);
                        } catch (e) {
                            try { fs.unlinkSync(temp); } catch (_) {}
                            return fail('保存失败 · ' + e.message);
                        }
                        try { localStorage.setItem('vh_vc_ref_v1', file); } catch (e) {}
                        state.refs = listRefs();
                        renderRefs();
                        el.refSel.value = file;
                        state.refPath = file;
                        button.disabled = false;
                        name.value = '';
                        setStatus('已保存并选中 ' + label + (length > 30 ? ' · 前 30 秒' : ''), 'ok');
                    });
            } catch (e) { fail(e.message); }
        });
    }

    function grabClip() {
        csInterface.evalScript('vcGetSelectedClipStr()', function (r) {
            var d = null;
            try { d = JSON.parse(r); } catch (e) {}
            if (!d || !d.clip) {
                setStatus('读取失败：' + ((d && d.error) || '没拿到片段'), 'err');
                return;
            }
            state.srcClip = d.clip;
            setSrcMode('clip');
            updateSrcInfo();
            setStatus('已读取片段：' + baseName(d.clip.mediaPath), 'ok');
        });
    }

    function pickSrcFile() {
        try {
            var input = document.createElement('input');
            input.type = 'file';
            input.accept = 'audio/*,video/*,.wav,.mp3,.m4a,.aac,.flac,.mp4,.mov,.mkv';
            input.onchange = function () {
                if (!input.files || !input.files[0]) return;
                state.srcFile = input.files[0].path;
                setSrcMode('file');
                updateSrcInfo();
                setStatus('已选择：' + baseName(state.srcFile), 'ok');
            };
            input.click();
        } catch (e) { setStatus('选择文件失败：' + e.message, 'err'); }
    }

    function tmpDir() {
        var d = path.join(extRoot, 'collect', 'vc_tmp');
        try { fs.mkdirSync(d, { recursive: true }); } catch (e) {}
        return d;
    }

    function prepareSource(cb) {
        var ff = path.join(extRoot, 'bin', 'ffmpeg-win32-x64.exe');
        if (!fs.existsSync(ff)) { cb('FFmpeg 缺失：' + ff); return; }
        var out = path.join(tmpDir(), 'src_' + Date.now() + '.wav');
        var args = ['-y', '-hide_banner', '-loglevel', 'error'];
        if (state.srcMode === 'clip') {
            if (!state.srcClip) { cb('还没读取时间轴片段'); return; }
            var c = state.srcClip;
            var dur = Math.max(0.2, (c.outPoint - c.inPoint));
            args.push('-ss', String(c.inPoint), '-t', String(dur), '-i', c.mediaPath);
        } else {
            if (!state.srcFile) { cb('还没选择本地文件'); return; }
            args.push('-i', state.srcFile);
        }
        args.push('-vn', '-ac', '2', '-ar', '44100', '-c:a', 'pcm_s16le', out);
        log('提取源音频 → ' + out);
        child_process.execFile(ff, args, { timeout: 180000, maxBuffer: 8 * 1024 * 1024 }, function (err, so, se) {
            if (err || !fs.existsSync(out)) {
                cb('提取失败：' + String((se || err || '') + '').slice(-300));
                return;
            }
            state.srcWav = out;
            mountSrcWave(out);
            cb(null, out);
        });
    }

    function mountSrcWave(p) {
        if (!el.srcWave) return;
        if (window.__vcvSrcWave && window.__vcvSrcWave.destroy) window.__vcvSrcWave.destroy();
        window.__vcvSrcWave = null;
        el.srcWave.innerHTML = '';
        if (!window.vhWave || !p) return;
        try { window.__vcvSrcWave = window.vhWave.mount(el.srcWave, p, { height: 52 }); } catch (e) {}
    }

    // ---------- 下载 v2 权重（断点续传）----------
    function fetchV2Weights() {
        if (!state.pkg) { setStatus('先设置引擎目录', 'err'); return; }
        if (state.fetching) { setStatus('正在下载权重…', 'warn'); return; }
        if (inspectV2(state.pkg).indexOf('hubert-large-ll60k') >= 0 && window.__vhOpenModels) {
            setStatus('先在模型管理下载 HuBERT，如仍缺专用权重，请再点一次补齐', 'warn');
            window.__vhOpenModels('hubert');
            return;
        }
        state.fetching = true;
        if (el.fetchV2) { el.fetchV2.disabled = true; el.fetchV2.textContent = '下载中…'; }
        setStatus('检查并补齐 V2 专用权重（最多约 870 MB）', '');
        log('下载 v2 权重 → ' + path.join(state.pkg, 'app', 'local_models'));
        var args = [path.join(extRoot, 'py', 'vcv_fetch_v2.py'), '--pkg', state.pkg];
        var child = child_process.spawn(state.py, args, { windowsHide: true });
        state.fetchChild = child;
        var buf = '';
        function onData(c) {
            buf += String(c || '');
            var lines = buf.split(/\r?\n/);
            buf = lines.pop();
            lines.forEach(function (ln) {
                if (!ln.trim()) return;
                if (ln.indexOf('RESULT:') === 0) {
                    try {
                        var rj = JSON.parse(ln.slice(7));
                        if (rj && rj.ok) log('v2 权重已就绪', 'ok');
                        else log('权重下载不完整，可再点一次续传', 'warn');
                    } catch (e) {}
                    return;
                }
                log(ln);
            });
        }
        child.stdout.on('data', onData);
        child.stderr.on('data', onData);
        child.on('close', function (code) {
            state.fetching = false;
            state.fetchChild = null;
            if (el.fetchV2) { el.fetchV2.disabled = false; el.fetchV2.textContent = '⬇ v2 权重'; }
            if (code === 0) { engineStatus(); }
            else { setStatus('权重下载未完成（网络慢可再点一次续传）', 'warn'); }
        });
    }

    // ---------- 生成 ----------
    function run() {
        var engine = (el.engine && el.engine.value) || 'v1';
        var cpp = engine === 'cpp';
        if(cpp && !window.VHModels.require('cosy'))return;
        if (!cpp && !state.pkg) { setStatus('先设置引擎目录', 'err'); return; }
        if (state.child || state.preparing) { setStatus('正在生成，先停止当前任务', 'warn'); return; }
        var ref = state.refPath || (el.refSel && el.refSel.value) || '';
        if (!ref || !fs.existsSync(ref)) { setStatus('参考音频无效', 'err'); return; }

        // 在转码期间就锁定这次请求，防止连点启动多个转换进程。
        var clipStart = state.srcMode === 'clip' && state.srcClip ? Number(state.srcClip.seqStart) || 0 : null;
        state.preparing = true;
        el.gen.disabled = true;
        setProg(0, '正在读取源音频…');
        prepareSource(function (err, srcWav) {
            state.preparing = false;
            if (err) {
                setRunning(false);
                setProg(0, err);
                setStatus(err, 'err');
                log(err, 'err');
                return;
            }

            var location = window.__vhAudioOut.ensure('vc');
            if(!location.ok){setRunning(false);setStatus(location.msg,'err');return;}
            var outDir = location.dir;
            var steps = clampInt(el.steps, 4, 100, 30);
            var args = [path.join(extRoot, 'py', 'vcv_run.py'),
                '--pkg', state.pkg,
                '--engine', engine,
                '--source', srcWav,
                '--ref', ref,
                '--out', outDir,
                '--steps', String(steps)];
            if (engine === 'v2') {
                args.push('--similarity', String(clampNum(el.sim, 0, 1.5, 0.7)));
                args.push('--intelligibility', String(clampNum(el.intel, 0, 1.5, 0.7)));
                args.push('--length-adjust', String(clampNum(el.lenAdj, 0.8, 1.2, 1.0)));
                args.push('--top-p', String(clampNum(el.topP, 0.5, 1, 0.9)));
                args.push('--temperature', String(clampNum(el.temp, 0.7, 1.2, 1.0)));
                args.push('--repetition-penalty', String(clampNum(el.repPen, 1.0, 1.5, 1.0)));
                args.push('--convert-style', (el.style && el.style.checked) ? 'true' : 'false');
            } else {
                args.push('--cfg', String(clampNum(el.cfgRate, 0, 1.5, 0.7)));
                args.push('--candidates', String(clampInt(el.cands, 1, 6, 1)));
            }

            var command;
            if(cpp){
                try{
                    command=window.VHModels.command('vc',{ref:ref,source:srcWav,steps:steps,out:path.join(outDir,'vc_cpp_'+Date.now()+'.wav')});
                }catch(e){setRunning(false);setStatus(e.message,'err');return;}
            }
            var env = Object.assign({}, process.env, {
                HF_HOME: path.join(state.app, 'cache'),
                TRANSFORMERS_OFFLINE: '1',
                HF_HUB_OFFLINE: '1',
                PYTHONIOENCODING: 'utf-8',
                PYTHONUTF8: '1'
            });

            log('启动引擎：' + state.py + '　版本：' + engine);
            log('参数：' + (engine === 'v2'
                ? ('相似度 ' + clampNum(el.sim, 0, 1.5, 0.7) + ' / 可懂度 ' + clampNum(el.intel, 0, 1.5, 0.7) +
                   ' / 时长 ' + clampNum(el.lenAdj, 0.8, 1.2, 1.0) + ' / top-p ' + clampNum(el.topP, 0.5, 1, 0.9) +
                   ' / 温度 ' + clampNum(el.temp, 0.7, 1.2, 1.0) + (el.style && el.style.checked ? ' / 口音情绪转换' : ''))
                : ('CFG ' + clampNum(el.cfgRate, 0, 1.5, 0.7) + ' / 候选 ' + clampInt(el.cands, 1, 6, 1))) +
                '　步数 ' + steps);
            setStatus('换音色中…（首帧可能要几十秒）', '');
            setProg(2, '启动引擎…');
            setRunning(true);
            state.startedAt = Date.now();
            startTick();

            var child = cpp ? child_process.spawn(command.exe,command.args,{cwd:command.cwd,windowsHide:true}) :
                child_process.spawn(state.py, args, { cwd: state.app, env: env, windowsHide: true });
            state.child = child;
            var buf = '';
            var errBuf = '';
            var resultWav = '';

            function onData(chunk, isErr) {
                var s = String(chunk || '');
                if (isErr) errBuf += s;
                buf += s;
                var lines = buf.split(/\r?\n/);
                buf = lines.pop();
                lines.forEach(function (ln) {
                    if (!ln.trim()) return;
                    if (ln.indexOf('RESULT:') === 0) {
                        try {
                            var rj = JSON.parse(ln.slice(7));
                            if (rj && rj.ok && rj.wav) resultWav = rj.wav;
                        } catch (eR) {}
                        return;
                    }
                    if (isErr) { log(ln, 'warn'); return; }
                    log(ln);
                    var m = ln.match(/inference\s+(\d+)\s*\/\s*(\d+)/i);
                    if (m) {
                        var i = parseInt(m[1], 10), n = Math.max(1, parseInt(m[2], 10));
                        setProg(5 + (i - 1) / n * 85, '推理 ' + i + '/' + n);
                    }
                });
            }

            child.stdout.on('data', function (c) { onData(c, false); });
            child.stderr.on('data', function (c) { onData(c, true); });

            child.on('close', function (code) {
                if (state.child !== child) return;
                stopTick();
                state.child = null;
                setRunning(false);
                setProg(100, code === 0 ? '完成' : '失败');
                if (code !== 0) {
                    var tail = (errBuf || buf || '').split(/\r?\n/).filter(Boolean).slice(-6).join(' / ');
                    var miss = engine === 'v2' ? inspectV2(state.pkg) : [];
                    setStatus(miss.length ? 'v2 生成失败，请检查离线依赖 · ' + miss.join('、') + '。可先用 v1' :
                        '生成失败（退出码 ' + code + '）：' + tail, 'err');
                    log('失败：' + tail, 'err');
                    return;
                }
                var wav = cpp ? command.args[command.args.indexOf('--out')+1] : resultWav || findOutput(outDir, '');
                if (!wav || !fs.existsSync(wav)) {
                    setStatus('引擎结束但没找到输出 wav', 'err');
                    return;
                }
                state.outWav = wav;
                state.outStart = clipStart;
                document.getElementById('vcvResult').hidden = false;
                var clipOption = el.insPos.querySelector('option[value="clip"]');
                if (clipOption) clipOption.disabled = clipStart === null;
                if (clipStart === null && el.insPos.value === 'clip') el.insPos.value = 'playhead';
                setStatus('完成：' + baseName(wav), 'ok');
                mountOutWave(wav);
                if (el.outInfo) el.outInfo.textContent = '结果：' + baseName(wav);
            });

            child.on('error', function (e) {
                if (state.child !== child) return;
                stopTick();
                state.child = null;
                setRunning(false);
                setStatus('启动引擎失败：' + e.message, 'err');
                log('启动失败：' + e.message, 'err');
            });
        });
    }

    function findOutput(dir, tag) {
        var hit = '';
        var best = 0;
        try {
            fs.readdirSync(dir).forEach(function (n) {
                if (!/\.wav$/i.test(n)) return;
                if (n.indexOf(tag) !== 0 && n.indexOf('换音色') < 0) return;
                var p = path.join(dir, n);
                var t = 0;
                try { t = fs.statSync(p).mtimeMs; } catch (e) {}
                if (t > best) { best = t; hit = p; }
            });
        } catch (e) {}
        return hit;
    }

    function mountOutWave(p) {
        if (!el.outWave) return;
        if (window.__vcvOutWave && window.__vcvOutWave.destroy) window.__vcvOutWave.destroy();
        el.outWave.innerHTML = '';
        el.outWave.style.display = '';
        if (!window.vhWave) return;
        try { window.__vcvOutWave = window.vhWave.mount(el.outWave, p, { height: 56 }); } catch (e) {}
    }

    function startTick() {
        stopTick();
        state.tick = setInterval(function () {
            var sec = Math.round((Date.now() - state.startedAt) / 1000);
            if (el.progText) {
                var base = el.progText.textContent.replace(/\s*·\s*已用 \d+ 秒$/, '');
                el.progText.textContent = base + ' · 已用 ' + sec + ' 秒';
            }
        }, 1000);
    }

    function stopTick() {
        if (state.tick) { clearInterval(state.tick); state.tick = null; }
    }

    function setRunning(on) {
        if (el.gen) el.gen.disabled = !!on;
        if (el.stop) el.stop.disabled = !on;
    }

    function stop() {
        if (state.fetchChild) {
            try { child_process.execFile('taskkill', ['/PID', String(state.fetchChild.pid), '/T', '/F'], function () {}); } catch (e0) {}
            state.fetchChild = null;
            state.fetching = false;
            if (el.fetchV2) { el.fetchV2.disabled = false; el.fetchV2.textContent = '⬇ v2 权重'; }
            setStatus('已停止下载', 'warn');
            return;
        }
        if (!state.child) { setStatus('当前没有在跑的任务', 'warn'); return; }
        var pid = state.child.pid;
        log('用户停止：PID ' + pid, 'warn');
        try {
            child_process.execFile('taskkill', ['/PID', String(pid), '/T', '/F'], function () {});
        } catch (e) {}
        setStatus('已停止', 'warn');
        stopTick();
        state.child = null;
        setRunning(false);
    }

    // ---------- 插入时间轴 / 素材箱 ----------
    function insertPos() {
        var mode = el.insPos ? el.insPos.value : 'clip';
        if (mode === 'clip') return state.outStart;
        if (mode === 'custom' && el.insCustom) {
            var v = parseFloat(el.insCustom.value);
            return v;
        }
        return null;
    }

    function insertToTimeline() {
        if (!state.outWav || !fs.existsSync(state.outWav)) { setStatus('还没有可插入的结果', 'err'); return; }
        var trackIndex = parseInt((el.insTrack && el.insTrack.value) || '0', 10);
        if (isNaN(trackIndex)) trackIndex = 0;
        var pos = insertPos();
        if (pos !== null && (!isFinite(pos) || pos < 0)) {
            setStatus('请填入有效的插入秒数。', 'err');
            el.insCustom.focus();
            return;
        }
        if (pos === null) {
            csInterface.evalScript('vcGetPlayerPosition()', function (r) {
                var sec = 0;
                try { var d = JSON.parse(r); if (d && typeof d.positionSec === 'number') sec = d.positionSec; } catch (e) {}
                doInsert(trackIndex, sec);
            });
            return;
        }
        doInsert(trackIndex, pos);
    }

    function doInsert(trackIndex, positionSec) {
        var payload = { wavPath: state.outWav, trackIndex: trackIndex, positionSec: positionSec, colorLabel: 3 };
        setStatus('插入时间轴中…', '');
        csInterface.evalScript('vcInsertPayload = ' + JSON.stringify(payload) + ';', function () {
            csInterface.evalScript('vcInsertToTimelineStr()', function (r) {
                var d = null;
                try { d = JSON.parse(r); } catch (e) {}
                if (d && d.ok) {
                    setStatus('已插入 A' + ((d.trackIndex || 0) + 1) + ' 轨 @ ' + Number(d.positionSec).toFixed(2) + 's', 'ok');
                    log('已插入时间轴：A' + ((d.trackIndex || 0) + 1) + ' @ ' + Number(d.positionSec).toFixed(2) + 's', 'ok');
                } else {
                    setStatus('插入失败：' + ((d && d.error) || r), 'err');
                    log('插入失败：' + ((d && d.error) || r), 'err');
                }
            });
        });
    }

    function importToBin() {
        if (!state.outWav || !fs.existsSync(state.outWav)) { setStatus('还没有可导入的结果', 'err'); return; }
        csInterface.evalScript('vcImportToBinPayload = ' + JSON.stringify([state.outWav]) + ';', function () {
            csInterface.evalScript('vcImportToBinStr("换音色")', function (r) {
                var d = null;
                try { d = JSON.parse(r); } catch (e) {}
                if (d && d.ok) {
                    setStatus('已导入素材箱「换音色」：' + (d.imported || []).join('、'), 'ok');
                } else {
                    setStatus('导入失败：' + ((d && d.error) || r), 'err');
                }
            });
        });
    }

    function refreshTracks() {
        if (!el.insTrack) return;
        csInterface.evalScript('vcGetAudioTracks()', function (r) {
            var d = null;
            try { d = JSON.parse(r); } catch (e) {}
            var tracks = (d && d.tracks) || [];
            el.insTrack.innerHTML = '';
            if (!tracks.length) {
                var o0 = document.createElement('option');
                o0.value = '0';
                o0.textContent = 'A1';
                el.insTrack.appendChild(o0);
                return;
            }
            tracks.forEach(function (t) {
                var o = document.createElement('option');
                o.value = String(t.index);
                o.textContent = t.name || ('A' + (t.index + 1));
                el.insTrack.appendChild(o);
            });
            el.insTrack.value = String(Math.min(1, tracks.length - 1));
        });
    }

    // ---------- 事件 ----------
    function bind() {
        if (!el.text) return;

        if (el.srcRow) {
            Array.prototype.forEach.call(el.srcRow.querySelectorAll('.vc-mode'), function (b) {
                b.addEventListener('click', function () { setSrcMode(b.getAttribute('data-src')); });
            });
        }
        var refGrab = document.getElementById('vcvRefGrab');
        if (refGrab) refGrab.addEventListener('click', saveTargetClip);
        if (el.grabClip) el.grabClip.addEventListener('click', grabClip);
        if (el.pickFile) el.pickFile.addEventListener('click', pickSrcFile);
        if (el.fetchV2) el.fetchV2.addEventListener('click', function(){
            if(el.engine.value==='cpp')window.__vhOpenModels('cosy');else fetchV2Weights();
        });
        if (el.engine) el.engine.addEventListener('change', function () {
            try { localStorage.setItem('vh_vc_engine_v1', el.engine.value); } catch (e) {}
            syncEngineUI();
        });
        if (el.gen) el.gen.addEventListener('click', run);
        if (el.stop) el.stop.addEventListener('click', stop);
        if (el.insBtn) el.insBtn.addEventListener('click', insertToTimeline);
        if (el.binBtn) el.binBtn.addEventListener('click', importToBin);

        if (el.refSel) el.refSel.addEventListener('change', function () {
            state.refPath = el.refSel.value;
            try { localStorage.setItem('vh_vc_ref_v1', state.refPath); } catch (e) {}
            mountRefWave(state.refPath);
        });
        if (el.refBrowse) el.refBrowse.addEventListener('click', function () {
            try {
                var input = document.createElement('input');
                input.type = 'file';
                input.accept = 'audio/*,.wav,.mp3,.m4a,.flac,.ogg';
                input.onchange = function () {
                    if (!input.files || !input.files[0]) return;
                    state.refPath = input.files[0].path;
                    var o = document.createElement('option');
                    o.value = state.refPath;
                    o.textContent = baseName(state.refPath);
                    el.refSel.appendChild(o);
                    el.refSel.value = state.refPath;
                    try { localStorage.setItem('vh_vc_ref_v1', state.refPath); } catch (e) {}
                    mountRefWave(state.refPath);
                };
                input.click();
            } catch (e) {}
        });
        if (el.refEdit) el.refEdit.addEventListener('click', function () {
            if (state.refPath) child_process.spawn('explorer.exe', ['/select,"' + path.win32.normalize(state.refPath) + '"'], {windowsVerbatimArguments:true,stdio:'ignore'}).on('error',function(){setStatus('无法定位 · '+state.refPath,'err');});
        });
        if (el.refPlay) el.refPlay.addEventListener('click', function () {
            if (!state.refPath || !fs.existsSync(state.refPath)) return;
            try {
                var a = new Audio(encodeURI('file:///' + state.refPath.replace(/\\/g, '/')));
                a.play();
            } catch (e) {}
        });

        if (el.insPos) el.insPos.addEventListener('change', function () {
            if (el.insCustom) el.insCustom.style.display = (el.insPos.value === 'custom') ? '' : 'none';
        });
        if (el.logClear) el.logClear.addEventListener('click', function () { if (el.logBody) el.logBody.innerHTML = ''; });

        if (el.recheck) el.recheck.addEventListener('click', function () { detectPkg(); refreshTracks(); });
        if (el.setup) el.setup.addEventListener('click', function () {
            if (el.cfg) el.cfg.style.display = (el.cfg.style.display === 'none') ? '' : 'none';
            if (el.pkgInput) el.pkgInput.value = state.pkg || '';
        });
        if (el.pkgSave) el.pkgSave.addEventListener('click', function () {
            var v = (el.pkgInput && el.pkgInput.value || '').trim();
            if (!v) { setStatus('目录为空', 'err'); return; }
            try { localStorage.setItem(PKG_KEY, v); } catch (e) {}
            if (detectPkg()) log('已保存：' + v, 'ok');
        });
        if (el.pkgBrowse) el.pkgBrowse.addEventListener('click', function () {
            try {
                var input = document.createElement('input');
                input.type = 'file';
                input.webkitdirectory = true;
                input.onchange = function () {
                    if (!input.files || !input.files.length) return;
                    var cur = input.files[0].path;
                    for (var i = 0; i < 5; i++) {
                        if (fs.existsSync(path.join(cur, 'runtime', 'python', 'python.exe'))) break;
                        cur = path.dirname(cur);
                    }
                    if (el.pkgInput) el.pkgInput.value = cur;
                };
                input.click();
            } catch (e) {}
        });

        var tabBtn = document.querySelector('[data-tab="voiceconv"]');
        if (tabBtn) {
            tabBtn.addEventListener('click', function () {
                if (!state.probed) { state.probed = true; detectPkg(); refreshTracks(); }
            });
        }
    }

    function init() {
        if (!el.text) return;
        try { state.srcMode = localStorage.getItem(SRC_KEY) || 'clip'; } catch (e) {}
        bind();
        setSrcMode(state.srcMode);
        updateSrcInfo();
        detectPkg();
        refreshTracks();
        try {
            var savedEng = localStorage.getItem('vh_vc_engine_v1');
            if (savedEng === 'v1' || savedEng === 'v2') el.engine.value = savedEng;
            else if(window.VHModels && (savedEng==='cpp'||!state.pkg))el.engine.value='cpp';
        } catch (e) {}
        syncEngineUI();
        document.addEventListener('vh:model',function(e){if((e.detail==='cosy'&&el.engine.value==='cpp')||(e.detail==='hubert'&&el.engine.value==='v2'))engineStatus();});
        if (el.insPos && el.insCustom) el.insCustom.style.display = 'none';
        setProg(0, '待命');
    }

    init();

    window.__vcvOnShow = function () {
        if (!state.probed) { state.probed = true; detectPkg(); refreshTracks(); }
    };
})();
