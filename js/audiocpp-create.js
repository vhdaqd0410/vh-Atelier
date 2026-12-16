// vh-Atelier 音频工坊 · 创造声音（二维声场 + 分层配方 + 录制）
// 依赖：CEP 的 Node（fs/path）+ Web Audio；素材取自插件音效库索引 collect/index.json
(function () {
    'use strict';
    if (window.__acCreate) return;

    var fs = require('fs'), path = require('path');

    var CATS = [
        { key: 'env', label: '环境音', kw: ['wind', 'rain', 'forest', 'city', 'water', 'river', 'sea', 'wave', 'fire', 'night', 'bird', 'cafe', 'crowd', 'amb', 'air', '风', '雨', '林', '城市', '水', '海', '火', '夜', '鸟', '环境'] },
        { key: 'car', label: '车辆', kw: ['car', 'pass', 'traffic', 'engine', 'horn', 'truck', '车', '引擎'] },
        { key: 'step', label: '脚步', kw: ['step', 'foot', 'walk', 'run', '脚步', '走'] },
        { key: 'cloth', label: '衣物摩擦', kw: ['cloth', 'fabric', 'rustle', '衣服', '摩擦'] },
        { key: 'door', label: '门与开关', kw: ['door', 'gate', 'switch', 'click', 'lock', '门', '开关', '锁'] },
        { key: 'daily', label: '日常拟音', kw: ['kitchen', 'phone', 'camera', 'typing', 'paper', 'cup', 'water', 'dish', '键盘', '电话', '纸', '杯'] },
        { key: 'hit', label: '碰撞与转场', kw: ['impact', 'hit', 'crash', 'punch', 'whoosh', 'swoosh', 'riser', 'boom', '冲', '撞', '转场'] }
    ];

    function el(tag, css, text) {
        var n = document.createElement(tag);
        if (css) n.style.cssText = css;
        if (text != null) n.textContent = text;
        return n;
    }

    function loadIndex(collectDir) {
        var f = path.join(collectDir, 'index.json');
        try {
            var j = JSON.parse(fs.readFileSync(f, 'utf8'));
            var list = Array.isArray(j) ? j : (j.items || j.files || []);
            return list.filter(function (x) { return x && (x.fullPath || x.path); }).map(function (x) {
                return { name: x.name || path.basename(x.fullPath || x.path), p: x.fullPath || x.path };
            });
        } catch (e) { return []; }
    }

    function matchCat(item, cat) {
        var s = (item.name + ' ' + item.p).toLowerCase();
        return cat.kw.some(function (k) { return s.indexOf(k.toLowerCase()) >= 0; });
    }

    // x: 0 近 … 1 远；y: 0 弱 … 1 强
    function mapParams(x, y, layer) {
        var dist = Math.max(0, Math.min(1, x));
        var inten = Math.max(0, Math.min(1, y));
        var cutoff = 18000 * Math.pow(2600 / 18000, dist);      // 18k → 2.6k
        var gain = (0.32 + 0.68 * inten) * (1 - 0.55 * dist);   // 强度与距离
        var wet = 0.06 + 0.6 * dist;                            // 越远混响越多
        var pan = 0;
        if (layer === 'detail') { gain *= (0.15 + 0.85 * inten); }
        if (layer === 'air') { gain *= (0.25 + 0.75 * dist); cutoff *= 0.8; }
        return { cutoff: cutoff, gain: gain, wet: wet, pan: pan };
    }

    function makeIR(ac, seconds, decay) {
        var len = Math.max(1, Math.floor(ac.sampleRate * seconds));
        var buf = ac.createBuffer(2, len, ac.sampleRate);
        for (var ch = 0; ch < 2; ch++) {
            var d = buf.getChannelData(ch);
            for (var i = 0; i < len; i++) {
                d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
            }
        }
        return buf;
    }

    function wavBlob(buf) {
        var ch = buf.numberOfChannels, len = buf.length, sr = buf.sampleRate;
        var bytes = 44 + len * ch * 2;
        var ab = new ArrayBuffer(bytes), v = new DataView(ab);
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

    function mount(host, opts) {
        opts = opts || {};
        var collectDir = opts.collectDir;
        var outDir = opts.outDir;
        var onLog = opts.log || function () {};
        var onInsert = opts.insert || function () {};

        host.innerHTML = '';
        var index = loadIndex(collectDir);
        var cats = CATS.map(function (c) {
            return { key: c.key, label: c.label, items: index.filter(function (it) { return matchCat(it, c); }).slice(0, 40) };
        });

        var state = { cat: cats[0], base: null, detail: null, air: null, x: 0.5, y: 0.5, ac: null, nodes: null, playing: false, rec: null };

        host.appendChild(el('div', 'font-size:10.5px;color:#8a8a8a;line-height:1.6;',
            index.length ? ('素材来自你的音效库（索引 ' + index.length + ' 条）') : '音效库还没建立索引：先在「声音 · 音效库」里扫描一次'));

        // 分类
        var chipRow = el('div', 'display:flex;flex-wrap:wrap;gap:4px;margin-top:6px;');
        cats.forEach(function (c) {
            var b = el('button', 'font-size:10.5px;padding:3px 8px;border-radius:4px;border:1px solid #2a313d;background:#12161d;color:#9fb0c8;cursor:pointer;', c.label);
            b.onclick = function () {
                state.cat = c;
                Array.prototype.forEach.call(chipRow.children, function (x) { x.style.background = '#12161d'; x.style.color = '#9fb0c8'; });
                b.style.background = '#2a2018'; b.style.color = '#e0b070';
                renderList();
            };
            if (c === state.cat) { b.style.background = '#2a2018'; b.style.color = '#e0b070'; }
            chipRow.appendChild(b);
        });
        host.appendChild(chipRow);

        // 素材列表 + 声场
        var mid = el('div', 'display:flex;gap:8px;margin-top:8px;');
        var listBox = el('div', 'width:104px;max-height:150px;overflow:auto;font-size:11px;line-height:1.9;');
        var padWrap = el('div', 'flex:1;position:relative;');
        mid.appendChild(listBox);
        mid.appendChild(padWrap);
        host.appendChild(mid);

        var pad = el('div', 'position:relative;height:132px;border-radius:7px;overflow:hidden;cursor:crosshair;background:radial-gradient(120% 90% at 50% 100%,#3a2216 0%,#241a14 55%,#151a20 100%);user-select:none;');
        var glow = el('div', 'position:absolute;width:10px;height:10px;border-radius:50%;background:#e08a3a;box-shadow:0 0 10px #e08a3a;transform:translate(-50%,-50%);left:50%;top:50%;pointer-events:none;');
        pad.appendChild(glow);
        [['left:6px;top:4px;', '远处 · 微风'], ['right:6px;top:4px;', '远处 · 强风'], ['left:6px;bottom:4px;', '近身 · 微风'], ['right:6px;bottom:4px;', '近身 · 强风']].forEach(function (p) {
            pad.appendChild(el('span', 'position:absolute;' + p[0] + 'font-size:9.5px;color:#8a7a6a;', p[1]));
        });
        padWrap.appendChild(pad);

        function setXY(ev) {
            var r = pad.getBoundingClientRect();
            var px = (ev.clientX - r.left) / r.width;
            var py = (ev.clientY - r.top) / r.height;
            state.x = Math.max(0, Math.min(1, px));                    // 左近右远
            state.y = Math.max(0, Math.min(1, 1 - py));                // 下弱上强
            glow.style.left = (state.x * 100) + '%';
            glow.style.top = ((1 - state.y) * 100) + '%';
            applyLive();
        }
        var dragging = false;
        pad.addEventListener('mousedown', function (e) { dragging = true; setXY(e); });
        window.addEventListener('mousemove', function (e) { if (dragging) setXY(e); });
        window.addEventListener('mouseup', function () { dragging = false; });

        var listHint = el('div', 'font-size:9.5px;color:#8a7a6a;margin-top:4px;text-align:center;', '拖动改变环境');
        padWrap.appendChild(listHint);

        function renderList() {
            listBox.innerHTML = '';
            var items = (state.cat && state.cat.items) || [];
            if (!items.length) { listBox.appendChild(el('div', 'color:#6f7d8f;', '这一类没找到素材')); return; }
            items.slice(0, 30).forEach(function (it) {
                var row = el('div', 'cursor:pointer;color:#9fb0c8;padding:0 2px;border-radius:3px;', it.name.replace(/\.[a-z0-9]+$/i, ''));
                row.title = it.p;
                row.onclick = function () {
                    state.base = it;
                    Array.prototype.forEach.call(listBox.children, function (x) { x.style.color = '#9fb0c8'; x.style.background = 'transparent'; });
                    row.style.color = '#e0b070'; row.style.background = '#2a2018';
                    renderRecipe();
                };
                listBox.appendChild(row);
            });
        }

        // 配方
        var recipeBox = el('div', 'margin-top:8px;border-top:1px solid #232a35;padding-top:7px;');
        host.appendChild(recipeBox);
        function layerRow(key, label, desc) {
            var r = el('div', 'display:flex;align-items:center;gap:6px;margin-top:4px;');
            r.appendChild(el('span', 'font-size:10.5px;color:#9fb0c8;width:38px;', label));
            var name = el('span', 'flex:1;font-size:10px;color:#6f7d8f;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', '');
            r.appendChild(name);
            var vol = document.createElement('input');
            vol.type = 'range'; vol.min = '0'; vol.max = '100'; vol.value = key === 'base' ? '85' : key === 'detail' ? '55' : '40';
            vol.style.cssText = 'width:60px;';
            vol.oninput = function () { state[key + 'Vol'] = Number(vol.value) / 100; applyLive(); };
            state[key + 'Vol'] = Number(vol.value) / 100;
            r.appendChild(vol);
            var pick = el('button', 'font-size:9.5px;padding:2px 6px;border-radius:4px;border:1px solid #2a313d;background:#12161d;color:#9fb0c8;cursor:pointer;', '换');
            pick.onclick = function () { state.base = (state.cat.items[Math.floor(Math.random() * state.cat.items.length)] || state.base); renderRecipe(); };
            r.appendChild(pick);
            if (desc) r.title = desc;
            recipeBoxRow(key, r, name);
            return r;
        }
        var rows = {};
        function recipeBoxRow(key, r, name) { rows[key] = { row: r, name: name }; recipeBox.appendChild(r); }

        layerRow('base', '主体', '主音色');
        layerRow('detail', '细节', '随强度渐入');
        layerRow('air', '氛围', '随距离渐入');

        function renderRecipe() {
            if (rows.base) rows.base.name.textContent = state.base ? state.base.name : '未选（点左侧素材）';
            if (rows.detail) rows.detail.name.textContent = state.detail ? state.detail.name : '（默认用主体的另一段，可换）';
            if (rows.air) rows.air.name.textContent = state.air ? state.air.name : '（默认用主体，低通铺底）';
            applyLive();
        }

        // 播放
        var btnRow = el('div', 'display:flex;align-items:center;gap:6px;margin-top:8px;');
        var btnPlay = el('button', 'font-size:11px;padding:4px 10px;border-radius:5px;border:1px solid #2a3a5d;background:#1d2733;color:#bcd0e4;cursor:pointer;', '▶ 试听');
        var btnRec = el('button', 'font-size:11px;padding:4px 10px;border-radius:5px;border:1px solid #2a3a5d;background:#1d2733;color:#bcd0e4;cursor:pointer;', '● 录制 60 秒');
        var stat = el('span', 'font-size:10.5px;color:#8a8a8a;flex:1;', '');
        btnRow.appendChild(btnPlay); btnRow.appendChild(btnRec); btnRow.appendChild(stat);
        host.appendChild(btnRow);

        var hist = el('div', 'margin-top:8px;');
        host.appendChild(hist);

        function ensureAC() {
            if (state.ac) return state.ac;
            var AC = window.AudioContext || window.webkitAudioContext;
            state.ac = new AC();
            return state.ac;
        }

        function loadBuf(file) {
            return new Promise(function (res, rej) {
                readArrayBuffer(file, function (err, ab) {
                    if (err) { rej(err); return; }
                    ensureAC().decodeAudioData(ab, res, rej);
                });
            });
        }

        var live = { src: {}, gain: {}, filt: {}, pan: {}, wet: {} };

        function buildLive() {
            var ac = ensureAC();
            if (state.built) return;
            var master = ac.createGain(); master.gain.value = 0.9; master.connect(ac.destination);
            var conv = ac.createConvolver(); conv.buffer = makeIR(ac, 1.8, 2.4);
            var wet = ac.createGain(); wet.gain.value = 0.2; conv.connect(wet); wet.connect(master);
            ['base', 'detail', 'air'].forEach(function (k) {
                var g = ac.createGain(); g.gain.value = 0;
                var f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 18000;
                var p = ac.createStereoPanner ? ac.createStereoPanner() : null;
                var w = ac.createGain(); w.gain.value = 0.2;
                g.connect(f);
                if (p) { f.connect(p); p.connect(master); p.connect(w); } else { f.connect(master); f.connect(w); }
                w.connect(conv);
                live.gain[k] = g; live.filt[k] = f; live.pan[k] = p; live.wet[k] = w;
            });
            state.master = master; state.built = true;
        }

        function startSource(k, file) {
            var ac = ensureAC();
            return loadBuf(file).then(function (buf) {
                var s = ac.createBufferSource(); s.buffer = buf; s.loop = true;
                s.connect(live.gain[k]); s.start();
                if (live.src[k]) { try { live.src[k].stop(); } catch (e) {} }
                live.src[k] = s;
            });
        }

        function applyLive() {
            if (!state.built) return;
            ['base', 'detail', 'air'].forEach(function (k) {
                var p = mapParams(state.x, state.y, k);
                var vol = state[k + 'Vol'] == null ? 0.6 : state[k + 'Vol'];
                var g = live.gain[k], f = live.filt[k], w = live.wet[k];
                if (g) g.gain.value = p.gain * vol;
                if (f) f.frequency.value = p.cutoff;
                if (w) w.gain.value = p.wet;
            });
        }

        function filesFor(k) {
            if (k === 'base') return state.base ? state.base.p : null;
            if (k === 'detail') return (state.detail || state.base || {}).p || null;
            return (state.air || state.base || {}).p || null;
        }

        async function togglePlay() {
            if (state.playing) {
                ['base', 'detail', 'air'].forEach(function (k) { if (live.src[k]) { try { live.src[k].stop(); } catch (e) {} live.src[k] = null; } });
                state.playing = false; btnPlay.textContent = '▶ 试听'; stat.textContent = '';
                return;
            }
            if (!state.base) { stat.textContent = '先在左边选一个素材'; return; }
            buildLive();
            await ensureAC().resume();
            for (var i = 0; i < 3; i++) {
                var k = ['base', 'detail', 'air'][i];
                var f = filesFor(k);
                if (f) await startSource(k, f);
            }
            state.playing = true; btnPlay.textContent = '■ 停止'; stat.textContent = '试听中（拖动声场实时变化）';
            applyLive();
        }

        // 录制：记录声场轨迹，离线渲染
        async function renderTrack(samples, seconds) {
            var sr = 44100;
            var ac = new OfflineAudioContext(2, Math.ceil(sr * seconds), sr);
            var master = ac.createGain(); master.gain.value = 0.9; master.connect(ac.destination);
            var conv = ac.createConvolver(); conv.buffer = makeIR(ac, 1.8, 2.4);
            var wetBus = ac.createGain(); wetBus.gain.value = 0.3; conv.connect(wetBus); wetBus.connect(master);

            var bufs = {};
            for (var i = 0; i < 3; i++) {
                var k = ['base', 'detail', 'air'][i];
                var f = filesFor(k);
                if (!f) continue;
                var arr = await new Promise(function (res, rej) {
                    readArrayBuffer(f, function (err, ab) { err ? rej(err) : res(ab); });
                });
                bufs[k] = await new Promise(function (res, rej) { ac.decodeAudioData(arr, res, rej); });
            }
            ['base', 'detail', 'air'].forEach(function (k) {
                if (!bufs[k]) return;
                var s = ac.createBufferSource(); s.buffer = bufs[k]; s.loop = true;
                var g = ac.createGain(); g.gain.value = 0;
                var flt = ac.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 18000;
                var w = ac.createGain(); w.gain.value = 0.2;
                s.connect(g); g.connect(flt); flt.connect(master); flt.connect(w); w.connect(conv);
                // 自动化
                samples.forEach(function (sm) {
                    var p = mapParams(sm.x, sm.y, k);
                    var vol = state[k + 'Vol'] == null ? 0.6 : state[k + 'Vol'];
                    g.gain.linearRampToValueAtTime(Math.max(0.0001, p.gain * vol), sm.t);
                    flt.frequency.linearRampToValueAtTime(p.cutoff, sm.t);
                    w.gain.linearRampToValueAtTime(p.wet, sm.t);
                });
                s.start(0);
            });
            return ac.startRendering();
        }

        function saveWav(buf, cb) {
            var blob = wavBlob(buf);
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
            fr.readAsArrayBuffer(blob);
        }

        async function startRecord() {
            if (state.rec) return;
            if (!state.base) { stat.textContent = '先选素材再录'; return; }
            buildLive();
            await ensureAC().resume();
            if (!state.playing) await togglePlay();
            var t0 = performance.now();
            state.rec = { samples: [], timer: null };
            btnRec.textContent = '■ 停止录制';
            var secs = 60;
            state.rec.timer = setInterval(function () {
                var t = (performance.now() - t0) / 1000;
                state.rec.samples.push({ t: t, x: state.x, y: state.y });
                stat.textContent = '录制中 ' + t.toFixed(1) + ' / ' + secs + ' 秒';
                if (t >= secs) stopRecord();
            }, 40);
        }

        async function stopRecord() {
            if (!state.rec) return;
            clearInterval(state.rec.timer);
            var rec = state.rec; state.rec = null;
            var dur = Math.max(1, rec.samples.length ? rec.samples[rec.samples.length - 1].t : 1);
            btnRec.textContent = '● 录制 60 秒';
            stat.textContent = '渲染中…';
            if (state.playing) togglePlay();
            var buf = await renderTrack(rec.samples.concat([{ t: dur, x: state.x, y: state.y }]), dur);
            saveWav(buf, function (err, f) {
                if (err) { stat.textContent = '保存失败：' + err.message; return; }
                stat.textContent = '已保存 ' + dur.toFixed(1) + ' 秒';
                addHistory(f, dur);
            });
        }

        var histList = [];
        function addHistory(f, dur) {
            histList.unshift({ path: f, dur: dur, ts: Date.now() });
            renderHist();
        }
        function renderHist() {
            hist.innerHTML = '';
            if (!histList.length) { hist.appendChild(el('div', 'font-size:10px;color:#6f7d8f;', '还没有创作记录')); return; }
            histList.slice(0, 8).forEach(function (it) {
                var r = el('div', 'display:flex;align-items:center;gap:6px;margin-top:4px;border:1px solid #232a35;border-radius:5px;padding:4px 6px;background:#111;');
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
        btnRec.onclick = function () { state.rec ? stopRecord() : startRecord(); };

        renderList();
        renderRecipe();
        renderHist();

        return {
            destroy: function () {
                if (state.playing) { ['base', 'detail', 'air'].forEach(function (k) { if (live.src[k]) { try { live.src[k].stop(); } catch (e) {} } }); }
                if (state.rec) clearInterval(state.rec.timer);
                if (state.ac) { try { state.ac.close(); } catch (e) {} }
            }
        };
    }

    window.__acCreate = { mount: mount, mapParams: mapParams, _CATS: CATS };
})();
