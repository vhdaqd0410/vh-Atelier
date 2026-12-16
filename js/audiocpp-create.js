// vh-Atelier 音频工坊 · 创造声音（二维声场 + 分层配方 + 录制）
// 素材：大羽音效库安装包内的 sound-design 资源包（本机读取，不复制、不打包）
(function () {
    'use strict';
    if (window.__acCreate) return;

    var fs = require('fs'), path = require('path'), os = require('os');

    // 与大羽「创造声音」一致的分类与场景
    var CATS = [
        {
            label: '环境音', axis: { fw: '远处 · 微风', fs: '远处 · 强风', nw: '近身 · 微风', ns: '近身 · 强风' }, hint: '拖动改变风力与距离',
            scenes: [
                { name: '风与气流', base: 'wind-soft', detail: 'wind-gust', air: 'wind-storm' },
                { name: '城市环境', base: 'city-air', detail: 'city-people', air: 'city-traffic' },
                { name: '雨天', base: 'rain-1', detail: 'rain-2', air: 'windowrain-1' },
                { name: '林间鸟鸣', base: 'forest-1', detail: 'forest-2', air: 'forest-1' },
                { name: '夜晚虫鸣', base: 'night-1', detail: 'night-2', air: 'night-1' },
                { name: '海边浪潮', base: 'sea-1', detail: 'sea-2', air: 'sea-1' },
                { name: '溪流瀑布', base: 'river-1', detail: 'river-2', air: 'river-1' },
                { name: '篝火燃烧', base: 'fire-1', detail: 'fire-2', air: 'fire-1' }
            ]
        },
        { label: '车辆', axis: { fw: '远处 · 缓行', fs: '远处 · 疾驰', nw: '近身 · 缓行', ns: '近身 · 呼啸' }, hint: '拖动改变车流远近与速度感', scenes: [{ name: '车辆通过', base: 'carpass-1', detail: 'motopass-1', air: 'wetpass-1' }] },
        { label: '脚步', axis: { fw: '远处 · 轻步', fs: '远处 · 重步', nw: '近身 · 轻步', ns: '近身 · 重踏' }, hint: '拖动改变脚步远近与力度', scenes: [{ name: '脚步', base: 'concrete-1', detail: 'gravel-1', air: 'sand15-1' }] },
        { label: '衣物摩擦', axis: { fw: '远处 · 轻擦', fs: '远处 · 用力', nw: '近身 · 轻擦', ns: '近身 · 剧烈' }, hint: '拖动改变摩擦远近与力度', scenes: [{ name: '衣物摩擦', base: 'cotton-1', detail: 'leather-1', air: 'nylon-1' }] },
        { label: '门与开关', axis: { fw: '远处 · 轻掩', fs: '远处 · 摔门', nw: '近身 · 轻掩', ns: '近身 · 摔门' }, hint: '拖动改变开关远近与力度', scenes: [{ name: '门与开关', base: 'door-1', detail: 'knock-1', air: 'keys-1' }] },
        { label: '日常拟音', axis: { fw: '远处 · 轻放', fs: '远处 · 重放', nw: '近身 · 轻放', ns: '近身 · 重放' }, hint: '拖动改变远近与动作幅度',
            scenes: [
            { name: '杯碟碰撞', base: 'glass-1', detail: 'clink-1', air: 'cafe-1' },
            { name: '鼠标键盘', base: 'mouse-1', detail: 'mouse-2', air: 'cafe-2' },
            { name: '相机快门', base: 'camera-1', detail: 'camera-2', air: 'camera-3' },
            { name: '倒水', base: 'waterpour-1', detail: 'glass-2', air: 'cafe-1' },
            { name: '铃声', base: 'bell-1', detail: 'bell-2', air: 'cafe-1' },
            { name: '冰块', base: 'ice-1', detail: 'glass-3', air: 'cafe-2' }
        ] },
        { label: '碰撞与转场', axis: { fw: '远处 · 轻碰', fs: '远处 · 重击', nw: '近身 · 轻碰', ns: '近身 · 重击' }, hint: '拖动改变冲击远近与强度',
            scenes: [
            { name: '呼啸转场', base: 'whoosh-1', detail: 'whoosh-2', air: 'whoosh-3' },
            { name: '木头撞击', base: 'wood15-1', detail: 'wood15-2', air: 'wood15-3' }
        ] }
    ];

    function el(tag, css, text) {
        var n = document.createElement(tag);
        if (css) n.style.cssText = css;
        if (text != null) n.textContent = text;
        return n;
    }

    function findPack() {
        var appData = '', localAppData = '';
        try { appData = (typeof process !== 'undefined' && process.env && process.env.APPDATA) || ''; } catch (e) {}
        try { localAppData = (typeof process !== 'undefined' && process.env && process.env.LOCALAPPDATA) || ''; } catch (e) {}
        if (!appData) { try { appData = path.join(os.homedir(), 'AppData', 'Roaming'); } catch (e) {} }
        if (!localAppData) { try { localAppData = path.join(os.homedir(), 'AppData', 'Local'); } catch (e) {} }
        var roots = [
            path.join(appData, 'DayuSoundLibrary', 'resource-packs'),
            path.join(localAppData, 'DayuSoundLibrary', 'resource-packs')
        ];
        for (var i = 0; i < roots.length; i++) {
            var r = roots[i];
            var names = [];
            try { names = fs.readdirSync(r); } catch (e) { continue; }
            for (var j = 0; j < names.length; j++) {
                if (/^sound-design-/i.test(names[j])) return path.join(r, names[j]);
            }
        }
        return '';
    }

    // 文件名前缀 → 该前缀下所有文件（用于「换」和场景分层）
    function buildLib(packDir) {
        var map = {}, all = [];
        var files = [];
        try { files = fs.readdirSync(packDir); } catch (e) { return { map: map, all: all }; }
        files.forEach(function (n) {
            if (!/\.wav$/i.test(n)) return;
            var base = n.replace(/\.wav$/i, '');
            var m = base.match(/^(.*?)-\d+$/);
            var key = m ? m[1] : base;
            var full = path.join(packDir, n);
            (map[key] = map[key] || []).push(full);
            all.push(full);
        });
        Object.keys(map).forEach(function (k) { map[k].sort(); });
        return { map: map, all: all };
    }

    // x: 0 近 … 1 远；y: 0 弱 … 1 强
    function mapParams(x, y, layer) {
        var dist = Math.max(0, Math.min(1, x));
        var inten = Math.max(0, Math.min(1, y));
        var cutoff = 18000 * Math.pow(2600 / 18000, dist);
        var gain = (0.32 + 0.68 * inten) * (1 - 0.55 * dist);
        var wet = 0.06 + 0.6 * dist;
        if (layer === 'detail') { gain *= (0.15 + 0.85 * inten); }
        if (layer === 'air') { gain *= (0.25 + 0.75 * dist); cutoff *= 0.8; }
        return { cutoff: cutoff, gain: gain, wet: wet };
    }

    function makeIR(ac, seconds, decay) {
        var len = Math.max(1, Math.floor(ac.sampleRate * seconds));
        var buf = ac.createBuffer(2, len, ac.sampleRate);
        for (var ch = 0; ch < 2; ch++) {
            var d = buf.getChannelData(ch);
            for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
        }
        return buf;
    }

    function readArrayBuffer(file, cb) {
        try {
            var x = new XMLHttpRequest();
            x.open('GET', 'file:///' + file.replace(/\\/g, '/'), true);
            x.responseType = 'arraybuffer';
            x.onload = function () {
                if (x.status === 200 || x.status === 0) cb(null, x.response);
                else cb(new Error('读取失败 HTTP ' + x.status));
            };
            x.onerror = function () { cb(new Error('读取失败')); };
            x.send();
        } catch (e) { cb(e); }
    }

    function wavBlob(buf) {
        var ch = buf.numberOfChannels, len = buf.length, sr = buf.sampleRate;
        var bytes = 44 + len * ch * 2, ab = new ArrayBuffer(bytes), v = new DataView(ab);
        function wstr(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
        wstr(0, 'RIFF'); v.setUint32(4, bytes - 8, true); wstr(8, 'WAVE'); wstr(12, 'fmt ');
        v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
        v.setUint32(24, sr, true); v.setUint32(28, sr * ch * 2, true);
        v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
        wstr(36, 'data'); v.setUint32(40, len * ch * 2, true);
        var off = 44, chans = [];
        for (var c = 0; c < ch; c++) chans.push(buf.getChannelData(c));
        for (var i = 0; i < len; i++) {
            for (var c2 = 0; c2 < ch; c2++) {
                var s = Math.max(-1, Math.min(1, chans[c2][i]));
                v.setInt16(off, s * 0x7fff, true); off += 2;
            }
        }
        return new Blob([ab], { type: 'audio/wav' });
    }

    function mount(host, opts) {
        opts = opts || {};
        var outDir = opts.outDir;
        var onInsert = opts.insert || function () {};
        host.innerHTML = '';

        var packDir = findPack();
        if (!packDir) {
            host.appendChild(el('div', 'font-size:10.5px;color:#f2879a;line-height:1.6;',
                '没找到大羽音效包（%APPDATA%\\DayuSoundLibrary\\resource-packs\\sound-design-*）。装一次它的音效库主程序即可，本模块直接读它的素材。'));
            return { destroy: function () {} };
        }
        var lib = buildLib(packDir);
        host.appendChild(el('div', 'font-size:10.5px;color:#8a8a8a;', '素材：大羽 sound-design 包（' + lib.all.length + ' 个 wav）'));

        var state = { cat: CATS[0], scene: null, files: { base: '', detail: '', air: '' }, vol: { base: 0.85, detail: 0.55, air: 0.4 }, x: 0.5, y: 0.5 };

        var chipRow = el('div', 'display:flex;flex-wrap:wrap;gap:4px;margin-top:6px;');
        host.appendChild(chipRow);
        var listBox = el('div', 'width:112px;max-height:150px;overflow:auto;font-size:11px;line-height:1.9;');
        var padWrap = el('div', 'flex:1;position:relative;');
        var mid = el('div', 'display:flex;gap:8px;margin-top:8px;');
        mid.appendChild(listBox); mid.appendChild(padWrap); host.appendChild(mid);

        var pad = el('div', 'position:relative;height:132px;border-radius:7px;overflow:hidden;cursor:crosshair;background:radial-gradient(120% 90% at 50% 100%,#3a2216 0%,#241a14 55%,#151a20 100%);user-select:none;');
        var glow = el('div', 'position:absolute;width:10px;height:10px;border-radius:50%;background:#e08a3a;box-shadow:0 0 10px #e08a3a;transform:translate(-50%,-50%);left:50%;top:50%;pointer-events:none;');
        pad.appendChild(glow);
        var axisLabels = [['left:6px;top:4px;', 'fw'], ['right:6px;top:4px;', 'fs'], ['left:6px;bottom:4px;', 'nw'], ['right:6px;bottom:4px;', 'ns']].map(function (p) {
            var n = el('span', 'position:absolute;' + p[0] + 'font-size:9.5px;color:#8a7a6a;', '');
            pad.appendChild(n);
            return { node: n, key: p[1] };
        });
        var padHint = el('div', 'font-size:9.5px;color:#8a7a6a;margin-top:4px;text-align:center;', '拖动改变环境 · 拖动即实时试听');
        padWrap.appendChild(pad);
        padWrap.appendChild(padHint);
        function applyAxisText() {
            var ax = state.cat.axis || { fw: '远处 · 弱', fs: '远处 · 强', nw: '近身 · 弱', ns: '近身 · 强' };
            axisLabels.forEach(function (it) { it.node.textContent = ax[it.key] || ''; });
            padHint.textContent = (state.cat.hint || '拖动改变环境') + ' · 拖动即实时试听';
        }

        function setXY(ev) {
            var r = pad.getBoundingClientRect();
            state.x = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
            state.y = Math.max(0, Math.min(1, 1 - (ev.clientY - r.top) / r.height));
            glow.style.left = (state.x * 100) + '%';
            glow.style.top = ((1 - state.y) * 100) + '%';
            autoPreview();
            applyLive();
        }
        var dragging = false;
        pad.addEventListener('mousedown', function (e) { dragging = true; setXY(e); });
        window.addEventListener('mousemove', function (e) { if (dragging) setXY(e); });
        window.addEventListener('mouseup', function () { dragging = false; });

        // 关键：库里按前缀分组（rain-1/rain-2 → rain），场景里写的是具体文件名或前缀
        function groupFiles(key) {
            if (!key) return [];
            var arr = lib.map[key];
            if (arr && arr.length) return arr;
            var m = String(key).match(/^(.*?)-\d+$/);
            if (m && lib.map[m[1]]) return lib.map[m[1]];
            if (lib.map[key + '-1']) return lib.map[key + '-1'];
            return [];
        }

        function pickFile(keyKey, idx) {
            var arr = groupFiles(keyKey);
            if (!arr.length) return '';
            return arr[idx % arr.length];
        }

        function applyScene(sc) {
            state.scene = sc;
            state.files.base = pickFile(sc.base, 0);
            state.files.detail = pickFile(sc.detail, 0);
            state.files.air = pickFile(sc.air, 0);
            renderRecipe();
            if (playing) { stopAll(); togglePlay(true); }
            else if (previewOn) { clearTimeout(previewTimer); previewTimer = setTimeout(function () { togglePlay(true); }, 80); }
        }

        function renderCats() {
            chipRow.innerHTML = '';
            CATS.forEach(function (c) {
                var b = el('button', 'font-size:10.5px;padding:3px 8px;border-radius:4px;border:1px solid #2a313d;background:#12161d;color:#9fb0c8;cursor:pointer;', c.label);
                if (c === state.cat) { b.style.background = '#2a2018'; b.style.color = '#e0b070'; }
                b.onclick = function () { state.cat = c; renderCats(); renderList(); applyAxisText(); };
                chipRow.appendChild(b);
            });
        }

        function renderList() {
            listBox.innerHTML = '';
            state.cat.scenes.forEach(function (sc) {
                var row = el('div', 'cursor:pointer;color:#9fb0c8;padding:1px 2px;border-radius:3px;', sc.name);
                if (state.scene === sc) { row.style.color = '#e0b070'; row.style.background = '#2a2018'; }
                row.onclick = function () { applyScene(sc); renderList(); };
                listBox.appendChild(row);
            });
        }

        var recipeBox = el('div', 'margin-top:8px;border-top:1px solid #232a35;padding-top:7px;');
        host.appendChild(recipeBox);
        var rows = {};
        function layerRow(key, label) {
            var r = el('div', 'display:flex;align-items:center;gap:6px;margin-top:4px;');
            r.appendChild(el('span', 'font-size:10.5px;color:#9fb0c8;width:38px;', label));
            var name = el('span', 'flex:1;font-size:10px;color:#6f7d8f;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', '');
            var vol = document.createElement('input');
            vol.type = 'range'; vol.min = '0'; vol.max = '100'; vol.value = String(state.vol[key] * 100);
            vol.style.cssText = 'width:60px;';
            vol.oninput = function () { state.vol[key] = Number(vol.value) / 100; applyLive(); };
            var sw = el('button', 'font-size:9.5px;padding:2px 6px;border-radius:4px;border:1px solid #2a313d;background:#12161d;color:#9fb0c8;cursor:pointer;', '换');
            sw.onclick = function () {
                var arr = groupFiles((state.scene || {})[key]);
                if (!arr.length) return;
                var cur = arr.indexOf(state.files[key]);
                state.files[key] = arr[(cur + 1) % arr.length];
                renderRecipe(); if (state.playing) { stopAll(); togglePlay(); }
            };
            r.appendChild(name); r.appendChild(vol); r.appendChild(sw);
            recipeBox.appendChild(r);
            rows[key] = name;
        }
        layerRow('base', '主体'); layerRow('detail', '细节'); layerRow('air', '氛围');

        function renderRecipe() {
            ['base', 'detail', 'air'].forEach(function (k) {
                rows[k].textContent = state.files[k] ? path.basename(state.files[k]) : '（无）';
            });
            applyLive();
        }

        var btnRow = el('div', 'display:flex;align-items:center;gap:6px;margin-top:8px;');
        var btnPlay = el('button', 'font-size:11px;padding:4px 10px;border-radius:5px;border:1px solid #2a3a5d;background:#1d2733;color:#bcd0e4;cursor:pointer;', '▶ 试听');
        var btnRec = el('button', 'font-size:11px;padding:4px 10px;border-radius:5px;border:1px solid #2a3a5d;background:#1d2733;color:#bcd0e4;cursor:pointer;', '● 录制 60 秒');
        var stat = el('span', 'font-size:10.5px;color:#8a8a8a;flex:1;', '');
        btnRow.appendChild(btnPlay); btnRow.appendChild(btnRec); btnRow.appendChild(stat);
        host.appendChild(btnRow);

        var hist = el('div', 'margin-top:8px;');
        host.appendChild(hist);

        var ac = null, built = false, playing = false, rec = null;
        var nodes = { gain: {}, filt: {}, wet: {}, src: {} };

        function ensureAC() {
            if (!ac) { var AC = window.AudioContext || window.webkitAudioContext; ac = new AC(); }
            return ac;
        }
        function buildLive() {
            if (built) return;
            var a = ensureAC();
            var master = a.createGain(); master.gain.value = 0.9; master.connect(a.destination);
            var conv = a.createConvolver(); conv.buffer = makeIR(a, 1.8, 2.4);
            var wetBus = a.createGain(); wetBus.gain.value = 0.3; conv.connect(wetBus); wetBus.connect(master);
            ['base', 'detail', 'air'].forEach(function (k) {
                var g = a.createGain(); g.gain.value = 0;
                var f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 18000;
                var w = a.createGain(); w.gain.value = 0.2;
                g.connect(f); f.connect(master); f.connect(w); w.connect(conv);
                nodes.gain[k] = g; nodes.filt[k] = f; nodes.wet[k] = w;
            });
            built = true;
        }
        function applyLive() {
            if (!built) return;
            var a = ensureAC();
            var now = a.currentTime;
            ['base', 'detail', 'air'].forEach(function (k) {
                var p = mapParams(state.x, state.y, k);
                if (nodes.gain[k]) nodes.gain[k].gain.setTargetAtTime(Math.max(0.0001, p.gain * state.vol[k]), now, 0.04);
                if (nodes.filt[k]) nodes.filt[k].frequency.setTargetAtTime(p.cutoff, now, 0.04);
                if (nodes.wet[k]) nodes.wet[k].gain.setTargetAtTime(p.wet, now, 0.06);
            });
        }

        // 拖动即听：第一次拖动后自动开始预览，无需先点试听
        var previewOn = false, previewTimer = null;
        function autoPreview() {
            if (previewOn || playing) return;
            previewOn = true;
            clearTimeout(previewTimer);
            previewTimer = setTimeout(function () {
                if (!playing && state.files.base) togglePlay(true);
            }, 120);
        }
        function startSource(k) {
            var f = state.files[k];
            if (!f) return Promise.resolve();
            return new Promise(function (res) {
                readArrayBuffer(f, function (err, ab) {
                    if (err) { res(); return; }
                    ensureAC().decodeAudioData(ab, function (buf) {
                        var s = ac.createBufferSource(); s.buffer = buf; s.loop = true;
                        s.connect(nodes.gain[k]); s.start();
                        nodes.src[k] = s; res();
                    }, function () { res(); });
                });
            });
        }
        function stopAll() {
            ['base', 'detail', 'air'].forEach(function (k) {
                if (nodes.src[k]) { try { nodes.src[k].stop(); } catch (e) {} nodes.src[k] = null; }
            });
            playing = false; btnPlay.textContent = '▶ 试听';
            previewOn = false;
        }
        async function togglePlay(silent) {
            if (playing) { stopAll(); stat.textContent = ''; return; }
            if (!state.files.base) { stat.textContent = '先选一个场景'; return; }
            buildLive();
            await ensureAC().resume();
            await startSource('base'); await startSource('detail'); await startSource('air');
            playing = true; btnPlay.textContent = '■ 停止';
            stat.textContent = silent ? '实时试听中：拖动声场听变化' : '试听中';
            applyLive();
        }

        async function renderTrack(samples, seconds) {
            var sr = 44100;
            var oac = new OfflineAudioContext(2, Math.ceil(sr * seconds), sr);
            var master = oac.createGain(); master.gain.value = 0.9; master.connect(oac.destination);
            var conv = oac.createConvolver(); conv.buffer = makeIR(oac, 1.8, 2.4);
            var wetBus = oac.createGain(); wetBus.gain.value = 0.3; conv.connect(wetBus); wetBus.connect(master);
            for (var i = 0; i < 3; i++) {
                var k = ['base', 'detail', 'air'][i];
                var f = state.files[k];
                if (!f) continue;
                var ab = await new Promise(function (res, rej) { readArrayBuffer(f, function (e, b) { e ? rej(e) : res(b); }); });
                var buf = await new Promise(function (res, rej) { oac.decodeAudioData(ab, res, rej); });
                var s = oac.createBufferSource(); s.buffer = buf; s.loop = true;
                var g = oac.createGain(); g.gain.value = 0;
                var flt = oac.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 18000;
                var w = oac.createGain(); w.gain.value = 0.2;
                s.connect(g); g.connect(flt); flt.connect(master); flt.connect(w); w.connect(conv);
                samples.forEach(function (sm) {
                    var p = mapParams(sm.x, sm.y, k);
                    g.gain.linearRampToValueAtTime(Math.max(0.0001, p.gain * state.vol[k]), sm.t);
                    flt.frequency.linearRampToValueAtTime(p.cutoff, sm.t);
                    w.gain.linearRampToValueAtTime(p.wet, sm.t);
                });
                s.start(0);
            }
            return oac.startRendering();
        }

        function saveWav(buf, cb) {
            var fr = new FileReader();
            fr.onload = function () {
                try {
                    var b = Buffer.from(new Uint8Array(fr.result));
                    fs.mkdirSync(outDir, { recursive: true });
                    var f = path.join(outDir, 'sound_' + Date.now() + '.wav');
                    fs.writeFileSync(f, b);
                    cb(null, f);
                } catch (e) { cb(e); }
            };
            fr.readAsArrayBuffer(wavBlob(buf));
        }

        async function startRec() {
            if (rec) return;
            if (!state.files.base) { stat.textContent = '先选场景'; return; }
            buildLive(); await ensureAC().resume();
            if (!playing) await togglePlay();
            var t0 = performance.now();
            rec = { samples: [], timer: null };
            btnRec.textContent = '■ 停止录制';
            rec.timer = setInterval(function () {
                var t = (performance.now() - t0) / 1000;
                rec.samples.push({ t: t, x: state.x, y: state.y });
                stat.textContent = '录制中 ' + t.toFixed(1) + ' / 60 秒';
                if (t >= 60) stopRec();
            }, 40);
        }
        async function stopRec() {
            if (!rec) return;
            clearInterval(rec.timer);
            var r = rec; rec = null;
            var dur = Math.max(1, r.samples.length ? r.samples[r.samples.length - 1].t : 1);
            btnRec.textContent = '● 录制 60 秒';
            stat.textContent = '渲染中…';
            if (playing) stopAll();
            var buf = await renderTrack(r.samples.concat([{ t: dur, x: state.x, y: state.y }]), dur);
            saveWav(buf, function (err, f) {
                if (err) { stat.textContent = '保存失败：' + err.message; return; }
                stat.textContent = '已保存 ' + dur.toFixed(1) + ' 秒';
                addHistory(f, dur);
            });
        }

        var histList = [];
        function addHistory(f, dur) { histList.unshift({ path: f, dur: dur }); renderHist(); }
        function renderHist() {
            hist.innerHTML = '';
            if (!histList.length) { hist.appendChild(el('div', 'font-size:10px;color:#6f7d8f;', '还没有创作记录')); return; }
            histList.slice(0, 8).forEach(function (it) {
                var r = el('div', 'display:flex;align-items:center;gap:6px;margin-top:4px;border:1px solid #232a35;border-radius:5px;padding:4px 6px;');
                r.appendChild(el('span', 'flex:1;font-size:10px;color:#9aa4b2;', path.basename(it.path) + ' · ' + it.dur.toFixed(1) + 's'));
                var p = el('button', 'font-size:9.5px;padding:2px 6px;border:1px solid #2a313d;border-radius:4px;background:#12161d;color:#9fb0c8;cursor:pointer;', '试听');
                p.onclick = function () { new Audio('file:///' + it.path.replace(/\\/g, '/')).play(); };
                var ins = el('button', 'font-size:9.5px;padding:2px 6px;border:1px solid #2a313d;border-radius:4px;background:#12161d;color:#9fb0c8;cursor:pointer;', '插入');
                ins.onclick = function () { onInsert(it.path); };
                var dl = el('button', 'font-size:9.5px;padding:2px 6px;border:1px solid #2a313d;border-radius:4px;background:#12161d;color:#9fb0c8;cursor:pointer;', '拖');
                dl.setAttribute('draggable', 'true');
                dl.addEventListener('dragstart', function (ev) {
                    try {
                        ev.dataTransfer.setData('com.adobe.cep.dnd.file.0', it.path);
                        ev.dataTransfer.setData('text/plain', it.path);
                        ev.dataTransfer.effectAllowed = 'copy';
                        ev.dataTransfer.dropEffect = 'copy';
                    } catch (e) {}
                });
                r.appendChild(p); r.appendChild(ins); r.appendChild(dl);
                hist.appendChild(r);
            });
        }

        btnPlay.onclick = function () { togglePlay(); };
        btnRec.onclick = function () { rec ? stopRec() : startRec(); };

        renderCats(); renderList(); applyAxisText(); applyScene(CATS[0].scenes[0]); renderHist();

        return {
            destroy: function () {
                stopAll();
                if (rec) clearInterval(rec.timer);
                if (ac) { try { ac.close(); } catch (e) {} }
            }
        };
    }

    window.__acCreate = { mount: mount, mapParams: mapParams, _CATS: CATS, _findPack: findPack };
})();
