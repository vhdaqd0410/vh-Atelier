// vh-Atelier 音频工坊 · 创造声音（分类/场景与素材对照大羽 sound-design 目录）
// 素材：%APPDATA%\DayuSoundLibrary\resource-packs\sound-design-*（本机读取，不复制、不打包）
(function () {
    'use strict';
    if (window.__acCreate) return;

    var fs = require('fs'), path = require('path');

    // 与大羽一致的 7 个分类 / 33 个场景
    // h: 横轴（弱→强）；v: 纵轴（近身→远处）；files: 素材前缀或全名（按前缀组解析）
    var CATS = [
        { key: 'amb', label: '环境音', scenes: [
            { name: '风与气流', key: 'wind', files: ['wind-soft', 'wind-gust', 'wind-storm'], h: ['微风', '强风'], v: ['近身', '远处'] },
            { name: '城市环境', key: 'city', files: ['city-traffic', 'city-people', 'city-air'], h: ['车流稀疏', '车流密集'], v: ['安静', '嘈杂'] },
            { name: '雨天', key: 'rain', files: ['rain-1', 'rain-2', 'rain-3'], h: ['小雨', '暴雨'], v: ['近身', '远处'] },
            { name: '林间鸟鸣', key: 'forest', files: ['forest-1', 'forest-2'], h: ['稀疏', '热闹'], v: ['近身', '远处'] },
            { name: '夜晚虫鸣', key: 'night', files: ['night-1', 'night-2'], h: ['安静', '喧闹'], v: ['近身', '远处'] },
            { name: '海边浪潮', key: 'sea', files: ['sea-1', 'sea-2'], h: ['轻浪', '浪涌'], v: ['近身', '远处'] },
            { name: '溪流瀑布', key: 'river', files: ['river-1', 'river-2'], h: ['溪流', '瀑布'], v: ['近身', '远处'] },
            { name: '篝火燃烧', key: 'fire', files: ['fire-1', 'fire-2'], h: ['小火', '篝火'], v: ['近身', '远处'] },
            { name: '室内人群', key: 'cafe', files: ['cafe-1', 'cafe-2'], h: ['咖啡厅', '人群'], v: ['近身', '远处'] },
            { name: '窗边雨声', key: 'windowrain', files: ['windowrain-1', 'windowrain-2'], h: ['小雨', '大雨'], v: ['近身', '远处'] }
        ] },
        { key: 'veh', label: '车辆', scenes: [
            { name: '汽车经过', key: 'carpass', files: ['carpass-1', 'carpass-2'], h: ['缓行', '疾驰'], v: ['近身', '远处'] },
            { name: '湿路车流', key: 'wetpass', files: ['wetpass-1', 'wetpass-2'], h: ['缓行', '疾驰'], v: ['近身', '远处'] },
            { name: '摩托经过', key: 'motopass', files: ['motopass-1', 'motopass-2'], h: ['缓行', '疾驰'], v: ['近身', '远处'] }
        ] },
        { key: 'step', label: '脚步', scenes: [
            { name: '木地板脚步', key: 'wood15', files: ['wood15-1', 'wood15-2', 'wood15-3'], h: ['轻步', '重步'], v: ['近身', '远处'] },
            { name: '林地脚步', key: 'foreststep', files: ['foreststep-1', 'foreststep-2', 'foreststep-3'], h: ['轻步', '重步'], v: ['近身', '远处'] },
            { name: '沙地脚步', key: 'sand15', files: ['sand15-1', 'sand15-2', 'sand15-3'], h: ['轻步', '重步'], v: ['近身', '远处'] },
            { name: '水泥脚步', key: 'concrete', files: ['concrete-1', 'concrete-2', 'concrete-3'], h: ['轻步', '重步'], v: ['近身', '远处'] },
            { name: '碎石脚步', key: 'gravel', files: ['gravel-1', 'gravel-2', 'gravel-3'], h: ['轻步', '重步'], v: ['近身', '远处'] },
            { name: '冰面脚步', key: 'ice', files: ['ice-1'], h: ['轻步', '重步'], v: ['近身', '远处'] }
        ] },
        { key: 'cloth', label: '衣物摩擦', scenes: [
            { name: '棉布', key: 'cotton', files: ['cotton-1', 'cotton-2', 'cotton-3'], h: ['轻擦', '剧烈'], v: ['近身', '远处'] },
            { name: '尼龙外套', key: 'nylon', files: ['nylon-1', 'nylon-2', 'nylon-3'], h: ['轻擦', '剧烈'], v: ['近身', '远处'] },
            { name: '皮革', key: 'leather', files: ['leather-1', 'leather-2', 'leather-3'], h: ['轻擦', '剧烈'], v: ['近身', '远处'] }
        ] },
        { key: 'door', label: '门与开关', scenes: [
            { name: '敲木头', key: 'knock', files: ['knock-1'], h: ['轻', '重'], v: ['近身', '远处'] },
            { name: '开关门', key: 'door', files: ['door-1', 'door-2'], h: ['轻', '重'], v: ['近身', '远处'] },
            { name: '门铃', key: 'bell', files: ['bell-1', 'bell-2'], h: ['轻', '重'], v: ['近身', '远处'] }
        ] },
        { key: 'daily', label: '日常拟音', scenes: [
            { name: '打字', key: 'keys', files: ['keys-1', 'keys-2', 'keys-3', 'keys-4'], h: ['慢', '快'], v: ['近身', '远处'] },
            { name: '鼠标点击', key: 'mouse', files: ['mouse-1', 'mouse-2'], h: ['轻', '重'], v: ['近身', '远处'] },
            { name: '相机快门', key: 'camera', files: ['camera-1', 'camera-2', 'camera-3', 'camera-4'], h: ['轻', '重'], v: ['近身', '远处'] },
            { name: '倒水', key: 'waterpour', files: ['waterpour-1'], h: ['轻', '重'], v: ['近身', '远处'] }
        ] },
        { key: 'hit', label: '碰撞与转场', scenes: [
            { name: '冰块碎裂', key: 'ice', files: ['ice-1'], h: ['轻', '重'], v: ['近身', '远处'] },
            { name: '玻璃破碎', key: 'glass', files: ['glass-1', 'glass-2', 'glass-3'], h: ['轻', '重'], v: ['近身', '远处'] },
            { name: '杯碟碰撞', key: 'clink', files: ['clink-1', 'clink-2'], h: ['轻', '重'], v: ['近身', '远处'] },
            { name: '呼啸', key: 'whoosh', files: ['whoosh-1', 'whoosh-2', 'whoosh-3'], h: ['轻', '重'], v: ['近身', '远处'] }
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
        if (!appData) { try { appData = path.join(require('os').homedir(), 'AppData', 'Roaming'); } catch (e) {} }
        if (!localAppData) { try { localAppData = path.join(require('os').homedir(), 'AppData', 'Local'); } catch (e) {} }
        var roots = [
            path.join(appData, 'DayuSoundLibrary', 'resource-packs'),
            path.join(localAppData, 'DayuSoundLibrary', 'resource-packs')
        ];
        for (var i = 0; i < roots.length; i++) {
            var names = [];
            try { names = fs.readdirSync(roots[i]); } catch (e) { continue; }
            for (var j = 0; j < names.length; j++) {
                if (/^sound-design-/i.test(names[j])) return path.join(roots[i], names[j]);
            }
        }
        return '';
    }

    function buildLib(packDir) {
        var map = {}, all = [], files = [];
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

    // h0..1 = 横轴强弱；v0..1 = 纵轴（0 近身，1 远处）
    function mapParams(strength, distance, layer) {
        var inten = Math.max(0, Math.min(1, strength));
        var dist = Math.max(0, Math.min(1, distance));
        var cutoff = 18000 * Math.pow(2600 / 18000, dist);
        var gain = (0.30 + 0.70 * inten) * (1 - 0.5 * dist);
        var wet = 0.05 + 0.55 * dist;
        if (layer === 'detail') { gain *= (0.2 + 0.8 * inten); }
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

        var state = { cat: CATS[0], scene: null, files: { base: '', detail: '', air: '' },
            vol: { base: 0.85, detail: 0.55, air: 0.4 }, x: 0.5, y: 0.5 };

        var chipRow = el('div', 'display:flex;flex-wrap:wrap;gap:4px;margin-top:6px;');
        host.appendChild(chipRow);
        var listBox = el('div', 'width:112px;max-height:150px;overflow:auto;font-size:11px;line-height:1.9;');
        var padWrap = el('div', 'flex:1;position:relative;');
        var mid = el('div', 'display:flex;gap:8px;margin-top:8px;');
        mid.appendChild(listBox); mid.appendChild(padWrap); host.appendChild(mid);

        var pad = el('div', 'position:relative;height:132px;border-radius:7px;overflow:hidden;cursor:crosshair;background:radial-gradient(120% 90% at 50% 100%,#3a2216 0%,#241a14 55%,#151a20 100%);user-select:none;');
        var glow = el('div', 'position:absolute;width:10px;height:10px;border-radius:50%;background:#e08a3a;box-shadow:0 0 10px #e08a3a;transform:translate(-50%,-50%);left:50%;top:50%;pointer-events:none;');
        pad.appendChild(glow);
        var axisLabels = [['left:6px;top:4px;', 'tl'], ['right:6px;top:4px;', 'tr'], ['left:6px;bottom:4px;', 'bl'], ['right:6px;bottom:4px;', 'br']].map(function (p) {
            var n = el('span', 'position:absolute;' + p[0] + 'font-size:9.5px;color:#8a7a6a;', '');
            pad.appendChild(n);
            return { node: n, key: p[1] };
        });
        padWrap.appendChild(pad);
        var padHint = el('div', 'font-size:9.5px;color:#8a7a6a;margin-top:4px;text-align:center;', '拖动改变环境 · 拖动即实时试听');
        padWrap.appendChild(padHint);

        function setXY(ev) {
            var r = pad.getBoundingClientRect();
            state.x = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
            state.y = Math.max(0, Math.min(1, 1 - (ev.clientY - r.top) / r.height));
            glow.style.left = (state.x * 100) + '%';
            glow.style.top = ((1 - state.y) * 100) + '%';
            if (rec) { rec.on = true; }
            else { autoPreview(); }
            applyLive();
        }
        var dragging = false;
        pad.addEventListener('mousedown', function (e) { dragging = true; setXY(e); });
        window.addEventListener('mousemove', function (e) { if (dragging) setXY(e); });
        window.addEventListener('mouseup', function () {
            dragging = false;
            if (rec && rec.on) { rec.on = false; applyLive(); }
        });

        function groupFiles(key) {
            if (!key) return [];
            var arr = lib.map[key];
            if (arr && arr.length) return arr;
            var m = String(key).match(/^(.*?)-\d+$/);
            if (m && lib.map[m[1]]) return lib.map[m[1]];
            if (lib.map[key + '-1']) return lib.map[key + '-1'];
            return [];
        }

        function applyAxis() {
            var sc = state.scene || (state.cat.scenes[0]);
            var h = sc.h || ['弱', '强'], v = sc.v || ['近身', '远处'];
            var map = { tl: v[1] + ' · ' + h[0], tr: v[1] + ' · ' + h[1], bl: v[0] + ' · ' + h[0], br: v[0] + ' · ' + h[1] };
            axisLabels.forEach(function (it) { it.node.textContent = map[it.key] || ''; });
            padHint.textContent = sc.name + ' · 拖动即实时试听';
        }

        function applyScene(sc) {
            state.scene = sc;
            var fs2 = (sc.files || []).map(function (k) { return groupFiles(k)[0] || ''; });
            state.files.base = fs2[0] || '';
            state.files.detail = fs2[1] || fs2[0] || '';
            state.files.air = fs2[2] || fs2[1] || fs2[0] || '';
            applyAxis();
            renderRecipe();
            if (playing) { stopAll(); togglePlay(true); }
            else if (previewOn) { clearTimeout(previewTimer); previewTimer = setTimeout(function () { togglePlay(true); }, 80); }
        }

        function renderCats() {
            chipRow.innerHTML = '';
            CATS.forEach(function (c) {
                var b = el('button', 'font-size:10.5px;padding:3px 8px;border-radius:4px;border:1px solid #2a313d;background:#12161d;color:#9fb0c8;cursor:pointer;', c.label);
                if (c === state.cat) { b.style.background = '#2a2018'; b.style.color = '#e0b070'; }
                b.onclick = function () {
                    state.cat = c;
                    renderCats(); renderList();
                    applyScene(c.scenes[0]);
                    renderList();
                };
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
                var sc = state.scene || {};
                var slot = { base: 0, detail: 1, air: 2 }[key];
                var keyName = (sc.files || [])[slot];
                var arr = groupFiles(keyName);
                if (!arr.length) return;
                var cur = arr.indexOf(state.files[key]);
                state.files[key] = arr[(cur + 1) % arr.length];
                renderRecipe();
                if (playing) { stopAll(); togglePlay(true); }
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
            var a = ensureAC(), now = a.currentTime;
            var silent = !!(rec && !rec.on);   // 录制中未拖动 → 不出声
            ['base', 'detail', 'air'].forEach(function (k) {
                var p = mapParams(state.x, state.y, k);
                var g = silent ? 0.0001 : Math.max(0.0001, p.gain * state.vol[k]);
                if (nodes.gain[k]) nodes.gain[k].gain.setTargetAtTime(g, now, 0.03);
                if (nodes.filt[k]) nodes.filt[k].frequency.setTargetAtTime(p.cutoff, now, 0.04);
                if (nodes.wet[k]) nodes.wet[k].gain.setTargetAtTime(p.wet, now, 0.06);
            });
        }

        var previewOn = false, previewTimer = null;
        function autoPreview() {
            if (previewOn || playing) return;
            previewOn = true;
            clearTimeout(previewTimer);
            previewTimer = setTimeout(function () { if (!playing && state.files.base) togglePlay(true); }, 120);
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
            playing = false; btnPlay.textContent = '▶ 试听'; previewOn = false;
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
                    var on = (sm.on === undefined) ? true : !!sm.on;
                    g.gain.linearRampToValueAtTime(on ? Math.max(0.0001, p.gain * state.vol[k]) : 0.0001, sm.t);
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
                    var output=opts.getOutput ? opts.getOutput() : {ok:true,dir:outDir};
                    if(!output.ok) throw Error(output.msg);
                    fs.mkdirSync(output.dir, { recursive: true });
                    var f = path.join(output.dir, 'sound_' + Date.now() + '.wav');
                    fs.writeFileSync(f, b,{flag:'wx'});
                    cb(null, f);
                } catch (e) { cb(e); }
            };
            fr.readAsArrayBuffer(wavBlob(buf));
        }

        async function startRec() {
            if (rec) return;
            if (!state.files.base) { stat.textContent = '先选场景'; return; }
            buildLive(); await ensureAC().resume();
            // 关键：不自动播放。先把三轨以 0 增益起好，等你拖动才有声
            if (!playing) {
                previewOn = false;
                clearTimeout(previewTimer);
                await startSource('base'); await startSource('detail'); await startSource('air');
                playing = true;
                btnPlay.textContent = '■ 停止';
            }
            var t0 = performance.now();
            rec = { samples: [], timer: null, on: false };
            applyLive();
            btnRec.textContent = '■ 停止录制';
            stat.textContent = '录制中：按下声场拖动开始出声，松手静音（按你的节奏）';
            rec.timer = setInterval(function () {
                var t = (performance.now() - t0) / 1000;
                rec.samples.push({ t: t, x: state.x, y: state.y, on: !!rec.on });
                stat.textContent = '录制中 ' + t.toFixed(1) + ' / 60 秒' + (rec.on ? '（发声）' : '（静音）');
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
            var buf = await renderTrack(r.samples.concat([{ t: dur, x: state.x, y: state.y, on: false }]), dur);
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

        renderCats(); renderList(); applyScene(CATS[0].scenes[0]); renderHist();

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
