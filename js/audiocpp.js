// vh-Atelier：音频工坊（audio.cpp）。五项任务从声音导航直达，共用引擎和模型目录。
// 引擎：外部 audio.cpp 发行包（audiocpp_server.exe），HTTP API 在本机端口
// 交互沿用插件习惯：波形、时间轴抓取、拖拽进时间轴、插入时间轴
(function () {
    'use strict';

    var fs = require('fs');
    var path = require('path');
    var os = require('os');
    var http = require('http');
    var cp = require('child_process');

    var cs = (typeof CSInterface !== 'undefined') ? new CSInterface() : null;
    var extRoot = '';
    try { extRoot = cs ? cs.getSystemPath(SystemPath.EXTENSION) : path.resolve(__dirname, '..'); }
    catch (e) { extRoot = path.resolve(__dirname, '..'); }

    var PKG_KEY = 'vh_ac_pkg_v1';
    var PORT = 8080;

    // 自动找最新的 audio.cpp 发行目录（优先带 dbs 三轨分离的新版）
    function autoPkg() {
        var roots = ['F:\\OH-WorkSpace', 'C:\\Users\\Admin\\Desktop\\OH-WorkSpace', 'D:\\', 'E:\\'];
        var best = '', bestVer = null;
        roots.forEach(function (r) {
            var names = [];
            try { names = fs.readdirSync(r); } catch (e) { return; }
            names.forEach(function (n) {
                if (!/^audio-v[\d.]+.*windows.*x64/i.test(n)) return;
                var full = path.join(r, n);
                if (!fs.existsSync(path.join(full, 'audiocpp_server.exe'))) return;
                var m = n.match(/^audio-v([\d.]+)/);
                var ver = m ? m[1].split('.').map(Number) : [0];
                var newer = false;
                if (!bestVer) newer = true;
                else {
                    for (var k = 0; k < Math.max(ver.length, bestVer.length); k++) {
                        var va = ver[k] || 0, vb = bestVer[k] || 0;
                        if (va !== vb) { newer = va > vb; break; }
                    }
                }
                if (newer) { bestVer = ver; best = full; }
            });
        });
        return best;
    }
    var detectedPkg;
    var DEFAULT_PKG = 'F:\\OH-WorkSpace\\audio-v0.9.7-bin-windows-x64-cuda12.4';

    var state = {
        pkg: '', running: false, models: [], packs: [], specs: [], selectedPkg: '', selectedModel: '',
        voiceWav: '', outWav: '', jobs: {}, speaking: false
    };

    // ---------- 小工具 ----------
    function el(tag, css, text) {
        var n = document.createElement(tag);
        if (css) n.style.cssText = css;
        if (text != null) n.textContent = text;
        return n;
    }
    function card(title) {
        var c = el('div', 'background:var(--bg-soft,#141414);border:1px solid var(--line,#2a2a2a);border-radius:8px;padding:10px 12px;margin-top:8px;');
        c.className = 'ac-card';
        if (title) {
            var h = el('h2', 'font-size:12px;margin:0 0 8px;color:#e8ecf4;font-weight:600;', title);
            c.appendChild(h);
        }
        return c;
    }
    function row(css) {
        var line = el('div', 'display:flex;gap:8px;align-items:center;' + (css || ''));
        line.className = 'ac-line';
        return line;
    }
    function btn(label, css, fn) {
        var b = el('button', 'border-radius:5px;padding:4px 10px;cursor:pointer;font-size:11.5px;border:1px solid #3a4a5a;background:#1e2a33;color:#cfe0ee;' + (css || ''), label);
        if (fn) b.addEventListener('click', fn);
        return b;
    }
    function hint(text, css) { return el('div', 'font-size:10.5px;color:#8a8a8a;line-height:1.6;margin-top:4px;' + (css || ''), text); }

    // 折叠区（模型库、日志都收进去）
    function fold(title, open, note) {
        var d = document.createElement('details');
        if (open) d.open = true;
        d.style.cssText = 'margin-top:8px;border:1px solid var(--line,#2a2a2a);border-radius:8px;background:var(--bg-soft,#141414);';
        var s = document.createElement('summary');
        s.style.cssText = 'cursor:pointer;padding:8px 12px;font-size:12px;font-weight:600;color:#e8ecf4;list-style:none;user-select:none;';
        s.textContent = title;
        if (note) s.appendChild(el('span', 'font-weight:400;margin-left:8px;color:#96a6bb;font-size:11px;', note));
        d.appendChild(s);
        var b = el('div', 'padding:0 12px 10px;');
        d.appendChild(b);
        return { wrap: d, body: b };
    }

    function log(msg, type) {
        try {
            if (!window.__vhLog) return;
            if (type === 'err') window.__vhLog.err('[audiocpp] ' + msg);
            else if (type === 'warn') window.__vhLog.warn('[audiocpp] ' + msg);
            else window.__vhLog.info('[audiocpp] ' + msg);
        } catch (e) {}
        try {
            if (state.logBox) {
                var line = el('div', 'color:' + (type === 'err' ? '#f2879a' : type === 'ok' ? '#78d98a' : '#9aa4b2') + ';', msg);
                state.logBox.appendChild(line);
                state.logBox.scrollTop = state.logBox.scrollHeight;
            }
        } catch (e2) {}
    }

    function api(method, pathname, body, timeoutMs) {
        return new Promise(function (resolve, reject) {
            var data = body == null ? null : Buffer.from(JSON.stringify(body), 'utf8');
            var req = http.request({
                host: '127.0.0.1', port: PORT, path: pathname, method: method,
                headers: data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}
            }, function (res) {
                var chunks = [];
                res.on('data', function (c) { chunks.push(c); });
                res.on('end', function () {
                    resolve({ status: res.statusCode, buf: Buffer.concat(chunks), headers: res.headers });
                });
            });
            req.on('error', reject);
            req.setTimeout(timeoutMs || 30000, function () { try { req.destroy(new Error('请求超时')); } catch (e) {} });
            if (data) req.write(data);
            req.end();
        });
    }
    async function apiJson(method, pathname, body, timeoutMs) {
        var r = await api(method, pathname, body, timeoutMs);
        var txt = r.buf.toString('utf8');
        var j = null;
        try { j = JSON.parse(txt); } catch (e) {}
        if (r.status >= 400) throw new Error('HTTP ' + r.status + '：' + (txt.slice(0, 200) || ''));
        return j;
    }

    function pkgOf() {
        var saved = '';
        try { saved = state.pkg || localStorage.getItem(PKG_KEY) || ''; } catch (e) {}
        if (detectedPkg === undefined) detectedPkg = autoPkg();
        if (state.manualPkg && saved) return saved;
        var best = detectedPkg;
        var hasDbs = function (p) { try { return !!p && fs.existsSync(path.join(p, 'model_specs', 'dbs.json')); } catch (e) { return false; } };
        var bundled = path.join(extRoot,'engine','audio');
        if (!best && fs.existsSync(path.join(bundled,'audiocpp_cli.exe'))) best = bundled;
        if (!saved) return best || DEFAULT_PKG;
        if (!fs.existsSync(path.join(saved, 'audiocpp_server.exe'))) return best || saved;
        if (!hasDbs(saved) && hasDbs(best)) {
            // 新版仅用于本次会话。保留用户指定的路径，除非主动点击保存。
            log('本次使用支持三轨的 ' + path.basename(best) + '，原路径设置保留', 'warn');
            return best;
        }
        return saved;
    }
    function backend() {
        return fs.existsSync(path.join(pkgOf(), 'ggml-cuda.dll')) ? 'cuda' : 'cpu';
    }
    window.__vhAcRoot = pkgOf;
    window.__vhAcBackend = backend;
    function serverExe() { return path.join(pkgOf(), 'audiocpp_server.exe'); }

    // 模型说明（中文，按 family；优劣势来自模型本身的定位）
    var NOTES = {
        cosyvoice3: { use: '中文/多语种零样本 TTS 与克隆', pro: '中文自然度好、跨语种、支持指令控制', con: '包体大（Q8 约 1GB+），首次加载慢' },
        breeze_tts: { use: '中英 TTS / 克隆 / 声音设计', pro: '你已在用 Breeze，音色熟悉、有 Q4 小包', con: '多语种弱，情绪控制有限' },
        m5_tts: { use: '轻量中英克隆（50M）', pro: '极小极快，适合批量短句', con: '相似度与表现力不如大模型' },
        glm_tts: { use: '中英 TTS/克隆', pro: '中文表现稳', con: '生态资料少' },
        index_tts2: { use: '中英日西阿 TTS/克隆 + 情绪控制', pro: '情感表达强', con: '显存占用偏高' },
        fish_audio: { use: '中英 TTS/克隆（流式）', pro: '音色像、支持批量', con: '包体大' },
        qwen3_tts: { use: '多语种 TTS/克隆/声音设计', pro: '语言多、可控性强', con: '0.6B/1.7B 体积不小' },
        moshi: { use: '语音对话', pro: '低延迟', con: '非配音用途' },
        seed_vc: { use: '换音色（语音转换）', pro: '你现在用的就是它；能保留语气节奏', con: '需要参考音干净；长音频慢' },
        bs_roformer: { use: '人声/伴奏分离（含多轨）', pro: '分离质量显著好于 spleeter', con: '吃显存，处理慢' },
        mossformer2: { use: '语音增强/分离', pro: '降噪去混响强', con: '需按场景调' },
        whisper: { use: '语音识别（多语种）', pro: '稳、生态成熟', con: '长音频慢；标点一般' },
        crisperwhisper: { use: '高精度逐字识别', pro: '字准、带时间戳', con: '更慢' },
        cohere_asr2: { use: '多语种识别（14 语言）', pro: '词级时间戳、支持对齐', con: '包体大' },
        sensevoice: { use: '中英日韩识别', pro: '快、中文好', con: '语种少' },
        fun_asr_nano: { use: '中文识别（FunASR）', pro: '中文准、轻', con: '多语种弱' }
    };
    function noteOf(family) {
        var k = String(family || '').toLowerCase();
        for (var key in NOTES) {
            if (k.indexOf(key) >= 0) return NOTES[key];
        }
        return { use: '', pro: '', con: '' };
    }

    // ---------- 引擎 ----------
    function setEngine(text, type) {
        if (!state.engineText) return;
        state.engineText.textContent = text;
        state.engineText.style.color = type === 'ok' ? '#7fd68b' : type === 'err' ? '#f2879a' : '#c8cdd6';
        if (state.engineDot) state.engineDot.style.background = type === 'ok' ? '#78d98a' : type === 'err' ? '#f2879a' : '#8a8a8a';
    }

    async function checkHealth() {
        try {
            var j = await apiJson('GET', '/health', null, 1500);
            state.running = !!(j && j.status === 'ok');
            setEngine(state.running ? ('运行中 · ' + (j.backend || '') + ' · v' + (j.version || '') + ' · 已装模型 ' + (j.models || 0)) : '未启动', state.running ? 'ok' : '');
            return state.running;
        } catch (e) {
            state.running = false;
            setEngine('未启动（点「启动服务」）', '');
            return false;
        }
    }

    function startServer() {
        var pkg = pkgOf();
        var exe = serverExe();
        if (!fs.existsSync(exe)) { setEngine('找不到 audiocpp_server.exe：' + exe, 'err'); return; }
        setEngine('启动中…（首次加载 CUDA 可能要几秒）', '');
        try {
            var logPath = path.join(pkg, 'logs', 'pr_panel.log');
            try { fs.mkdirSync(path.dirname(logPath), { recursive: true }); } catch (e) {}
            var out = fs.openSync(logPath, 'a');
            var env = Object.assign({}, process.env, {
                AUDIOCPP_HF_BASE_URL: 'https://hf-mirror.com',
                HF_ENDPOINT: 'https://hf-mirror.com',
                AUDIOCPP_HF_XET: '0'
            });
            var child = cp.spawn(exe, ['--ui', '--ui-management', '--backend', backend(), '--port', String(PORT)],
                { cwd: pkg, env: env, detached: true, stdio: ['ignore', out, out], windowsHide: true });
            child.unref();
        } catch (e) {
            setEngine('启动失败：' + e.message, 'err');
            return;
        }
        var tries = 0;
        var timer = setInterval(async function () {
            tries++;
            if (await checkHealth()) {
                clearInterval(timer);
                refreshModels();
                refreshInstalled();
                log('服务已就绪', 'ok');
            } else if (tries > 40) {
                clearInterval(timer);
                setEngine('启动超时（看 logs/pr_panel.log）', 'err');
            }
        }, 500);
    }

    function stopServer() {
        try {
            cp.exec('taskkill /IM audiocpp_server.exe /F', function () {});
        } catch (e) {}
        state.running = false;
        setEngine('已停止', '');
    }

    // ---------- 模型库 ----------
    function loadSpecs() {
        var dir = path.join(pkgOf(), 'model_specs');
        var out = [];
        try {
            fs.readdirSync(dir).forEach(function (f) {
                if (!/\.json$/i.test(f)) return;
                try {
                    var j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
                    if (j && j.family) out.push(j);
                } catch (e) {}
            });
        } catch (e) {}
        out.sort(function (a, b) { return String(a.family).localeCompare(String(b.family)); });
        return out;
    }

    async function refreshInstalled() {
        try {
            var j = await apiJson('GET', '/v1/models?include_session_options=true', null, 8000);
            state.models = (j && j.data) || [];
        } catch (e) { state.models = []; }
        try {
            var s = await apiJson('GET', '/v1/ui/models/package-sizes', null, 30000);
            state.packs = ((s && s.data) || []).filter(function (x) { return x.installed; });
        } catch (e2) {
            if (!state.packs.length) state.packs = [];
        }
        // 直接下载的 GGUF 不一定含有服务器的包清单，补充可按路径加载的条目。
        if(window.VHModels){
            [['m5','m5_tts_50m_voiceclone_q8_0','m5_tts'],['cosy','cosyvoice3_q8_0','cosyvoice3']].forEach(function(row){
                if(!window.VHModels.ready(row[0])||state.packs.some(function(p){return p.id===row[1];}))return;
                state.packs.push({id:row[1],installed:true,package:{family:row[2]},
                    load_target:{family:row[2],model_path:window.VHModels.path(row[0])}});
            });
        }
    }

    function specOf(family) {
        return (state.specs || []).filter(function (s) { return s.family === family; })[0] || null;
    }

    function modelInstalled(family) {
        return state.models.some(function (m) {
            return String(m.id || '').toLowerCase().indexOf(String(family || '').toLowerCase()) === 0 ||
                String(m.family || '') === family;
        });
    }

    function renderCatalog() {
        if (!state.catalogBox) return;
        state.catalogBox.innerHTML = '';
        var kw = (state.searchInput && state.searchInput.value || '').trim().toLowerCase();
        var filter = state.filterSel ? state.filterSel.value : 'tts';
        var list = state.specs.filter(function (s) {
            var tasks = (s.tasks || []).join(' ');
            if (filter === 'tts' && !/tts|clone/.test(tasks)) return false;
            if (filter === 'vc' && !/vc/.test(tasks)) return false;
            if (filter === 'asr' && !/asr|align/.test(tasks)) return false;
            if (filter === 'sep' && !/sep/.test(tasks)) return false;
            if (filter === 'music' && !/music|sfx|midi/.test(tasks)) return false;
            if (!kw) return true;
            var hay = (s.family + ' ' + (s.display_name || '') + ' ' + (s.description || '')).toLowerCase();
            return hay.indexOf(kw) >= 0;
        });
        if (!list.length) { state.catalogBox.appendChild(hint('没有匹配的模型')); return; }

        list.slice(0, 60).forEach(function (s) {
            var c = el('div', 'border:1px solid #2a2a2a;border-radius:6px;padding:8px 9px;margin-top:6px;background:#111;');
            var head = row('');
            head.appendChild(el('b', 'font-size:12px;color:#dfe8f2;', s.display_name || s.family));
            head.appendChild(el('span', 'font-size:10px;color:#8ec4e0;', (s.tasks || []).join('/')));
            if (modelInstalled(s.family)) head.appendChild(el('span', 'font-size:10px;color:#7fd68b;margin-left:auto;', '已安装'));
            c.appendChild(head);
            var langs = (s.languages || []).slice(0, 8).join(',');
            if (langs) c.appendChild(el('div', 'font-size:10px;color:#7a7a7a;margin-top:2px;', '语言：' + langs + ((s.languages || []).length > 8 ? ' …' : '')));

            var note = noteOf(s.family);
            if (note.use) c.appendChild(el('div', 'font-size:10.5px;color:#b9c6d4;margin-top:3px;', '用途：' + note.use));
            if (note.pro) c.appendChild(el('div', 'font-size:10.5px;color:#7fd68b;margin-top:2px;', '优势：' + note.pro));
            if (note.con) c.appendChild(el('div', 'font-size:10.5px;color:#e6c469;margin-top:2px;', '代价：' + note.con));

            // 包（精度）列表
            var packs = s.packages || [];
            packs.forEach(function (pk) {
                var r2 = row('margin-top:5px;');
                r2.appendChild(el('span', 'font-size:10.5px;color:#9aa4b2;', (pk.precision || pk.format || '').toUpperCase()));
                var st = state.jobs[pk.id];
                var info = el('span', 'font-size:10px;color:#7a7a7a;', st ? st : '');
                var dl = btn('下载', '', function () {
                    installPackage(pk.id, s, pk);
                });
                dl.style.padding = '2px 8px';
                dl.style.fontSize = '10.5px';
                r2.appendChild(dl);
                r2.appendChild(info);
                c.appendChild(r2);
            });
            state.catalogBox.appendChild(c);
        });
    }

    async function installPackage(id, spec, pk) {
        if (window.VHModels && pk.files && pk.files.length===1) {
            var found=Object.keys(window.VHModelCatalog).find(function(k){
                return window.VHModelCatalog[k].files[0].rel===pk.files[0];
            });
            if(found){window.__vhOpenModels(found);return;}
        }
        try {
            await apiJson('POST', '/v1/ui/models/install', { id: id }, 15000);
            log('开始下载：' + id, 'ok');
            state.jobs[id] = '排队中…';
            renderCatalog();
            pollInstall(id);
            return;
        } catch (e) {
            log('audio.cpp 下载失败（' + e.message + '），改走 ModelScope 镜像', 'warn');
        }
        // 回退：直接从 ModelScope 镜像拉同一个 gguf
        var rel = pk && pk.files && pk.files[0];
        if (!rel) { state.jobs[id] = '失败（无文件名）'; renderCatalog(); return; }
        var dst = path.join(pkgOf(), 'models', String(rel).split('/').join(path.sep));
        state.jobs[id] = '镜像下载中…';
        renderCatalog();
        msDownload(rel, dst, function (err) {
            if (err) {
                state.jobs[id] = '失败：' + err.message;
                log('镜像下载失败：' + err.message, 'err');
            } else {
                state.jobs[id] = '已安装（镜像）';
                log('模型已就绪（镜像）：' + rel, 'ok');
                refreshInstalled().then(renderModelPick);
            }
            renderCatalog();
        });
    }

    function pollInstall(id) {
        var timer = setInterval(async function () {
            try {
                var j = await apiJson('GET', '/v1/ui/models/install-status', null, 8000);
                var item = (j && j.data || []).filter(function (x) { return x.id === id; })[0];
                if (!item) return;
                var MB = function (n) { return (Number(n || 0) / 1048576).toFixed(0); };
                if (item.state === 'running' || item.state === 'queued') {
                    state.jobs[id] = item.state + ' ' + (item.progress_percent || 0) + '%（' + MB(item.downloaded_bytes) + '/' + MB(item.total_bytes) + 'MB）';
                } else if (item.state === 'done' || item.state === 'installed' || item.exit_code === 0) {
                    state.jobs[id] = '已安装';
                    clearInterval(timer);
                    refreshInstalled();
                    log('模型已就绪：' + id, 'ok');
                } else {
                    state.jobs[id] = item.state + (item.message ? '：' + item.message : '');
                    clearInterval(timer);
                }
                renderCatalog();
                renderModelPick();
            } catch (e) {}
        }, 1500);
    }

    // ---------- 拆声音（三轨：人声 / 音乐 / 音效） ----------
    var DBS_FILES = {
        speech: { label: '人声', track: 0, color: '#7fd68b' },
        music: { label: '音乐', track: 1, color: '#8ec4e0' },
        sfx: { label: '音效', track: 2, color: '#e6c469' }
    };

    function dbsModelPath() {
        return path.join(pkgOf(), 'models', 'DBS-GGUF', 'dbs-tiger-dnr-f32.gguf');
    }

    function msDownload(rel, dst, cb, onProgress, redirects) {
        var https = require('https');
        var url = 'https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/master/' + rel;
        var attempt = function (u, n) {
            if (n > 6) { cb(new Error('重定向过多')); return; }
            https.get(u, { headers: { 'User-Agent': 'Mozilla/5.0' } }, function (res) {
                if ([301, 302, 303, 307, 308].indexOf(res.statusCode) >= 0 && res.headers.location) {
                    var next = res.headers.location;
                    if (next.indexOf('http') !== 0) next = 'https://modelscope.cn' + (next.charAt(0) === '/' ? '' : '/') + next;
                    res.resume();
                    attempt(next, n + 1);
                    return;
                }
                if (res.statusCode !== 200) { cb(new Error('HTTP ' + res.statusCode)); res.resume(); return; }
                try { fs.mkdirSync(path.dirname(dst), { recursive: true }); } catch (e) {}
                var total = Number(res.headers['content-length'] || 0);
                var done = 0, last = 0;
                res.on('data', function (c) {
                    done += c.length;
                    if (onProgress && Date.now() - last > 400) { last = Date.now(); onProgress(done, total); }
                });
                var ws = fs.createWriteStream(dst);
                res.pipe(ws);
                ws.on('finish', function () { ws.close(function () { cb(null, dst); }); });
                ws.on('error', cb);
            }).on('error', cb);
        };
        attempt(url, 0);
    }

    function setSepStatus(msg, type) {
        if (!state.sepStatus) return;
        state.sepStatus.textContent = msg;
        state.sepStatus.style.color = type === 'ok' ? '#7fd68b' : type === 'err' ? '#f2879a' : '#c8cdd6';
    }

    var sourceTicket = 0;
    var localInput = '';
    function releaseLocal(file) {
        if (file) fs.unlink(file, function () {});
    }
    window.addEventListener('unload', function () { releaseLocal(localInput); });
    function grabSepSource() {
        if (!cs || state.sepRunning || state.inserting) return;
        var ticket = ++sourceTicket;
        cs.evalScript('vcGetSelectedClipStr()', function (r) {
            var d = null;
            try { d = JSON.parse(r); } catch (e) {}
            if (ticket !== sourceTicket) return;
            if (!d || !d.clip) { setSepStatus('先在时间轴选中一个片段', 'err'); return; }
            var c = d.clip;
            var start = typeof c.seqStart === 'number' ? c.seqStart : c.start;
            if (!Number.isFinite(start)) { setSepStatus('无法读取片段位置，请重新选择', 'err'); return; }
            var ff = path.join(extRoot, 'bin', 'ffmpeg-win32-x64.exe');
            if (!fs.existsSync(ff)) { setSepStatus('FFmpeg 缺失', 'err'); return; }
            var dur = Math.max(0.5, Math.min(300, (c.outPoint - c.inPoint)));
            var outDir = path.join(extRoot, 'collect', 'audiocpp', 'in');
            try { fs.mkdirSync(outDir, { recursive: true }); } catch (e) {}
            var out = path.join(outDir, 'sep_src_' + Date.now() + '.wav');
            setSepStatus('从时间轴取源音频…');
            cp.execFile(ff, ['-y', '-hide_banner', '-loglevel', 'error',
                '-ss', String(c.inPoint), '-t', String(dur), '-i', c.mediaPath,
                '-vn', '-ac', '1', '-ar', '44100', '-c:a', 'pcm_s16le', out], { timeout: 300000 }, function (err) {
                if (ticket !== sourceTicket) return;
                if (err || !fs.existsSync(out)) { setSepStatus('取源失败：' + (err && err.message || ''), 'err'); return; }
                releaseLocal(localInput);
                localInput = '';
                state.sepSrc = out;
                state.sepStartSec = start;
                state.sepSequence = c.seqName || '';
                state.sepDur = dur;
                mountWave(state.sepWave, out, 48);
                state.sepInfo.textContent = '源：' + path.basename(c.mediaPath) + ' · ' + dur.toFixed(2) + 's（序列 ' + start.toFixed(2) + 's 起）' + (c.outPoint - c.inPoint > dur ? ' · 仅截取前 5 分钟' : '');
                setSepStatus('源已就绪，可以拆了', 'ok');
            });
        });
    }

    function pickSepFile() {
        if (state.sepRunning || state.inserting) return;
        try {
            var input = document.createElement('input');
            input.type = 'file';
            input.accept = 'audio/*,.wav,.mp3,.m4a,.flac';
            input.onchange = function () {
                if (!input.files || !input.files[0]) return;
                if (state.sepRunning || state.inserting) return;
                var ticket = ++sourceTicket, file = input.files[0];
                var ff = path.join(extRoot, 'bin', 'ffmpeg-win32-x64.exe');
                if (!file.path || !fs.existsSync(ff)) { setSepStatus('无法读取文件或缺少 FFmpeg', 'err'); return; }
                var out = path.join(os.tmpdir(), 'vh_dbs_' + Date.now() + '_' + ticket + '.wav');
                state.sepSrc = '';
                state.sepInfo.textContent = '准备中 · ' + file.name;
                setSepStatus('转换为三轨模型所需的 44.1 kHz 音频…');
                cp.execFile(ff, ['-nostdin', '-n', '-v', 'error', '-i', file.path,
                    '-vn', '-ac', '1', '-ar', '44100', '-c:a', 'pcm_s16le', out],
                    { timeout: 300000, windowsHide: true }, function (err) {
                        if (ticket !== sourceTicket) { releaseLocal(out); return; }
                        if (err || !fs.existsSync(out)) {
                            releaseLocal(out);
                            state.sepInfo.textContent = '未载入 · ' + file.name;
                            setSepStatus('转换失败，请检查本地音频和剩余空间', 'err'); return;
                        }
                        releaseLocal(localInput);
                        localInput = out;
                        state.sepSequence = '';
                        state.sepSrc = out;
                        state.sepStartSec = null;
                        mountWave(state.sepWave, out, 48);
                        state.sepInfo.textContent = '源：' + file.name + ' · 44.1 kHz';
                        setSepStatus('源已就绪，可以拆了', 'ok');
                    });
            };
            input.click();
        } catch (e) {}
    }

    function runSep() {
        if (state.sepRunning || state.inserting) return;
        if (!state.sepSrc || !fs.existsSync(state.sepSrc)) { setSepStatus('先选一段音频（时间轴选中或本地文件）', 'err'); return; }
        var pkg = pkgOf();
        var cli = path.join(pkg, 'audiocpp_cli.exe');
        if (!fs.existsSync(cli)) { setSepStatus('找不到 audiocpp_cli.exe：' + cli, 'err'); return; }
        sourceTicket++;
        var model = dbsModelPath();
        if (window.VHModels && !window.VHModels.require('dbs')) return;
        if (!modelReady(model, 1)) {
            setSepStatus('正在下载三轨模型（约 4MB）…');
            state.sepRunning = true;
            state.sepBtn.disabled = true;
            msDownload('DBS-GGUF/dbs-tiger-dnr-f32.gguf', model, function (err) {
                state.sepRunning = false;
                state.sepBtn.disabled = false;
                if (err) { setSepStatus('模型下载失败：' + err.message, 'err'); return; }
                log('三轨模型已就绪', 'ok');
                runSep();
            });
            return;
        }

        var dest = window.__vhAudioOut.ensure('sep');
        if(!dest.ok){setSepStatus(dest.msg,'err');return;}
        var outDir = path.join(dest.dir, Date.now().toString());
        try { fs.mkdirSync(outDir); } catch (e) {setSepStatus('无法创建成品目录 '+e.message,'err');return;}
        state.sepRunning = true;
        if (state.sepBtn) state.sepBtn.disabled = true;
        if (state.stemsBox) state.stemsBox.innerHTML = '';
        var t0 = Date.now();
        var tick = setInterval(function () {
            setSepStatus('拆分中… 已用 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒');
        }, 300);
        setSepStatus('拆分中…');

        var found = {};
        var child = cp.execFile(cli, ['--task', 'sep', '--family', 'dbs', '--model', model,
            '--backend', backend(), '--threads', '8', '--audio', state.sepSrc, '--out-dir', outDir],
            { timeout: 1800000, maxBuffer: 16 << 20 }, function (err, stdout, stderr) {
                clearInterval(tick);
                state.sepRunning = false;
                if (state.sepBtn) state.sepBtn.disabled = false;
                var txt = String(stderr || '') + String(stdout || '');
                var re = /audio_out\[(\w+)\]=(.+)/g, m;
                while ((m = re.exec(txt))) found[m[1].trim()] = m[2].trim();
                ['speech', 'music', 'sfx'].forEach(function (k) {
                    var f = found[k] || path.join(outDir, k + '.wav');
                    if (fs.existsSync(f)) found[k] = f;
                    else delete found[k];
                });
                if (!Object.keys(found).length) {
                    var msg = txt || ((err && err.message) || '无输出');
                    if (msg.indexOf('unsupported model family') >= 0) {
                        msg = '当前 audio.cpp 版本不支持三轨分离（DBS）。面板已尽量切到 0.9.8+，若仍报错请把「引擎路径」指到含 model_specs/dbs.json 的新版目录';
                    }
                    setSepStatus('拆分失败：' + msg.slice(-220), 'err');
                    log('拆分失败 ' + txt.slice(-300), 'err');
                    return;
                }
                state.stemStart = state.sepStartSec;
                state.stemSequence = state.sepSequence;
                state.stems = found;
                state.stemsDir = outDir;
                renderStems();
                setSepStatus('完成，用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒', 'ok');
                log('三轨拆分完成 → ' + outDir, 'ok');
            });
        if (child && child.stderr) child.stderr.on('data', function () {});
    }

    function playFile(p) {
        try {
            if (state.playing && state.playingPath === p && !state.playing.paused) { state.playing.pause(); return; }
            if (state.playing) { try { state.playing.pause(); } catch (e) {} }
            var a = new Audio('file:///' + p.replace(/\\/g, '/'));
            state.playing = a; state.playingPath = p;
            a.play();
        } catch (e) {}
    }

    function insertStem(key, trackIdx, posSec, done) {
        var f = state.stems && state.stems[key];
        insertAudioFile(f, trackIdx, posSec, done, state.stemSequence);
    }

    function insertAllStems(only) {
        if (!state.stems || state.inserting || state.sepRunning) return;
        var sec = state.stemStart != null ? state.stemStart : 0;
        var i = 0;
        var order = typeof only === 'string' ? [only] : ['speech', 'music', 'sfx'];
        if (order.some(function (key) { return !state.stems[key] || !fs.existsSync(state.stems[key]); })) {
            setSepStatus('分轨文件不完整，请逐条插入可用的音轨', 'err');
            return;
        }
        state.inserting = true;
        function end(message, type) {
            state.inserting = false;
            setSepStatus(message, type);
        }
        var step = function () {
            if (i >= order.length) {
                end('已插入 ' + (i === 3 ? 'A1 至 A3' : 'A' + (DBS_FILES[order[0]].track + 1)) + ' · ' + sec.toFixed(2) + ' 秒', 'ok');
                return;
            }
            var key = order[i];
            setSepStatus('正在插入' + DBS_FILES[key].label + '…');
            insertStem(key, DBS_FILES[key].track, sec, function (err) {
                if (err) { end('已插入 ' + i + ' 轨，' + err, 'err'); return; }
                i++;
                step();
            });
        };
        cs.evalScript('vcGetAudioTracks()', function (raw) {
            var tracks;
            try { tracks = JSON.parse(raw); } catch (e) {}
            if (!tracks || !tracks.tracks) { end('无法读取音轨，请打开目标序列', 'err'); return; }
            if (state.stemSequence && tracks.seqName !== state.stemSequence) { end('请切回来源序列，或拖动波形到目标序列', 'err'); return; }
            if (order.some(function (key) { return DBS_FILES[key].track >= tracks.tracks.length; })) {
                end('请先添加目标音轨，或拖动波形到现有音轨', 'err'); return;
            }
            step();
        });
    }

    function renderStems() {
        if (!state.stemsBox) return;
        state.stemsBox.innerHTML = '';
        if (!state.stems) return;
        ['speech', 'music', 'sfx'].forEach(function (k) {
            var meta = DBS_FILES[k] || { label: k, track: 0 };
            var f = state.stems[k];
            if (!f) return;
            var box = el('div', 'border:1px solid #2a2a2a;border-radius:6px;padding:6px 8px;margin-top:6px;background:#111;');
            var head = row('');
            head.appendChild(el('span', 'font-size:11.5px;color:' + (meta.color || '#c8cdd6') + ';font-weight:600;width:34px;', meta.label));
            var grip = el('span', 'flex:1;cursor:grab;user-select:none;color:#add9f6;font-size:11px;padding:5px 3px;', '⠿ 拖到时间轴');
            grip.title = path.basename(f) + ' · 拖动' + meta.label + '到任意音轨';
            grip.dataset.stem = k;
            makeDraggable(grip, f);
            head.appendChild(grip);
            var pb = btn('试听', 'padding:2px 8px;font-size:10.5px;', function () { playFile(f); });
            head.appendChild(pb);
            var ib = btn('插入 A' + (meta.track + 1), 'padding:2px 8px;font-size:10.5px;', function () {
                insertAllStems(k);
            });
            head.appendChild(ib);
            box.appendChild(head);
            var w = el('div', 'margin-top:4px;');
            box.appendChild(w);
            mountWave(w, f, 44);
            makeDraggable(w, f);
            w.style.cursor = 'grab';
            state.stemsBox.appendChild(box);
        });
        var all = row('margin-top:8px;');
        all.appendChild(btn('⬇ 三轨铺回时间轴', 'background:#1e3a2a;border-color:#2a5a3a;color:#7fd68b;', insertAllStems));
        all.appendChild(hint('插入 A1 / A2 / A3，起点 ' + Number(state.stemStart || 0).toFixed(2) + ' 秒。', 'flex:1;margin-top:0;'));
        state.stemsBox.appendChild(all);
    }

    function buildSepCard() {
        var c = card('拆声音 · DBS 三轨分离');
        c.appendChild(hint('分别提取人声、背景音乐和环境音效。支持时间线片段和本地文件。'));
        var r = row('margin-top:6px;');
        r.appendChild(btn('读取时间轴选中', '', grabSepSource));
        r.appendChild(btn('选本地文件…', '', pickSepFile));
        r.appendChild(el('span', 'flex:1;'));
        c.appendChild(r);
        state.sepInfo = el('div', 'font-size:10.5px;color:#8a8a8a;margin-top:4px;', '还未选择源音频');
        c.appendChild(state.sepInfo);
        state.sepWave = el('div', 'margin-top:6px;');
        c.appendChild(state.sepWave);
        var r2 = row('margin-top:8px;');
        state.sepBtn = btn('开始分离', 'background:#1e3a2a;border-color:#2a5a3a;color:#7fd68b;padding:6px 14px;font-size:12px;', runSep);
        r2.appendChild(state.sepBtn);
        state.sepStatus = el('span', 'font-size:11px;color:#c8cdd6;flex:1;', '待命');
        r2.appendChild(state.sepStatus);
        c.appendChild(r2);
        state.stemsBox = el('div', 'margin-top:8px;');
        c.appendChild(state.stemsBox);
        return c;
    }

    // ---------- 生成音效（Stable Audio 3 Small SFX） ----------
    var SFX_REL = 'Stable-Audio-3-Small-SFX-GGUF/stable-audio-3-small-sfx-q8_0.gguf';
    var SFX_HIST = 'sfx_history.json';

    function sfxModelPath() { return path.join(pkgOf(), 'models', SFX_REL.split('/').join(path.sep)); }

    // 只有「存在且够大」才算已下载：防止下到一半（0 字节）被误判
    function modelReady(p, minMB) {
        try {
            if (!fs.existsSync(p)) return false;
            var sz = fs.statSync(p).size;
            if (sz < (minMB || 1) * 1048576) return false;
            return true;
        } catch (e) { return false; }
    }

    function setSfxStatus(msg, type) {
        if (!state.sfxStatus) return;
        state.sfxStatus.textContent = msg;
        state.sfxStatus.style.color = type === 'ok' ? '#7fd68b' : type === 'err' ? '#f2879a' : '#c8cdd6';
    }

    function sfxHistFile() { return path.join(extRoot, 'collect', 'audiocpp', SFX_HIST); }

    function loadSfxHist() {
        try {
            var j = JSON.parse(fs.readFileSync(sfxHistFile(), 'utf8'));
            return Array.isArray(j) ? j : [];
        } catch (e) { return []; }
    }
    function saveSfxHist(list) {
        try {
            var d = path.dirname(sfxHistFile());
            fs.mkdirSync(d, { recursive: true });
            fs.writeFileSync(sfxHistFile(), JSON.stringify(list.slice(0, 30), null, 1), 'utf8');
        } catch (e) {}
    }

    function ensureSfxModel(cb) {
        var m = sfxModelPath();
        if (window.VHModels && !window.VHModels.require('sfx')) { cb(Error('请先下载生成音效模型')); return; }
        if (modelReady(m, 200)) { cb(null, m); return; }
        setSfxStatus('首次使用：下载音效模型（1.6GB，只需一次）…');
        msDownload(SFX_REL, m, function (err) { cb(err, m); }, function (done, total) {
            setSfxStatus('下载音效模型 ' + (total ? Math.round(done * 100 / total) : 0) + '%（' + Math.round(done / 1048576) + ' / ' + Math.round(total / 1048576) + 'MB）');
        });
    }

    // 每个任务只保留自己启动的进程。等待进程退出后再允许下一次生成。
    var generationJobs = {};
    function stopGeneration(kind) {
        var job = generationJobs[kind];
        if (!job || job.stopping) return;
        job.stopping = true;
        state[kind + 'Stop'].disabled = true;
        job.report('正在停止…');
        clearInterval(job.tick);
        var child = job.child;
        if (!child || !child.pid || child.exitCode != null || child.signalCode) return;
        function failed() {
            if (generationJobs[kind] !== job || child.exitCode != null || child.signalCode) return;
            job.report('进程尚未退出，请再次停止', 'err');
            job.stopping = false;
            job.cancelled = true;
            state[kind + 'Stop'].disabled = false;
        }
        try {
            if (process.platform === 'win32') {
                var killer = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
                cp.execFile(killer, ['/PID', String(child.pid), '/T', '/F'], {windowsHide:true,timeout:10000},
                    function (err) { if (err) failed(); });
            } else if (!child.kill('SIGKILL')) failed();
        } catch (e) { failed(); }
    }
    function generationStopButton(kind, label) {
        var b = btn('停止', 'color:#ffbfac;border-color:#875449;', function () { stopGeneration(kind); });
        b.title = '停止当前' + label + '任务和它的子进程';
        b.disabled = true;
        state[kind + 'Stop'] = b;
        return b;
    }
    function generateAudio(kind, cli, args, timeout, tick, report, done) {
        var job = generationJobs[kind] = {tick:tick,report:report};
        state[kind + 'Stop'].disabled = false;
        function complete(err, stdout, stderr) {
            if (generationJobs[kind] !== job) return;
            clearTimeout(job.timer);
            clearInterval(tick);
            delete generationJobs[kind];
            state[kind + 'Stop'].disabled = true;
            state[kind + 'Running'] = false;
            state[kind + 'Btn'].disabled = false;
            if (job.stopping || job.cancelled) {
                report(job.timeout ? '任务超时，已停止' : '已停止');
                return;
            }
            done(err, stdout, stderr);
        }
        job.timer = setTimeout(function () { job.timeout = true; stopGeneration(kind); }, timeout);
        try {
            job.child = cp.execFile(cli, args, {windowsHide:true,maxBuffer:16 << 20}, complete);
        } catch (e) { complete(e); }
    }

    function runSfx() {
        if (state.sfxRunning) return;
        var prompt = ((state.sfxPrompt && state.sfxPrompt.value) || '').trim();
        if (!prompt) { setSfxStatus('先写一句描述（英文更稳，如 rain on metal roof）', 'err'); return; }
        var dur = Math.max(1, Math.min(30, Number((state.sfxDur && state.sfxDur.value) || 5)));
        var steps = Math.max(1, Math.min(60, Number((state.sfxSteps && state.sfxSteps.value) || 8)));
        var neg = ((state.sfxNeg && state.sfxNeg.value) || '').trim();

        state.sfxRunning = true;
        if (state.sfxBtn) state.sfxBtn.disabled = true;
        setSfxStatus('检查模型…');
        ensureSfxModel(function (err, model) {
            if (err) { state.sfxRunning = false; if (state.sfxBtn) state.sfxBtn.disabled = false; setSfxStatus('模型不可用：' + err.message, 'err'); return; }
            var cli = path.join(pkgOf(), 'audiocpp_cli.exe');
            if (!fs.existsSync(cli)) { state.sfxRunning = false; if (state.sfxBtn) state.sfxBtn.disabled = false; setSfxStatus('找不到 audiocpp_cli.exe', 'err'); return; }
            var dest = window.__vhAudioOut.ensure('sfx');
            if(!dest.ok){state.sfxRunning=false;state.sfxBtn.disabled=false;setSfxStatus(dest.msg,'err');return;}
            var outDir = dest.dir;
            var stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
            var out = path.join(outDir, 'sfx_' + stamp + '_' + Date.now() + '.wav');
            var args = ['--task', 'gen', '--family', 'stable_audio', '--model', model, '--backend', backend(),
                '--threads', '8', '--text', prompt, '--duration-seconds', String(dur),
                '--num-inference-steps', String(steps), '--out', out];
            if (neg) args.splice(args.length - 2, 0, '--request-option', 'negative_prompt=' + neg);

            var t0 = Date.now();
            var tick = setInterval(function () {
                setSfxStatus('生成中… 已用 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒');
            }, 300);
            setSfxStatus('生成中…');
            generateAudio('sfx', cli, args, 1800000, tick, setSfxStatus, function (e2, stdout, stderr) {
                if (e2 || !fs.existsSync(out)) {
                    var tail = String(stderr || stdout || '').slice(-200);
                    setSfxStatus('生成失败：' + ((e2 && e2.message) || tail || '无输出'), 'err');
                    return;
                }
                var list = loadSfxHist();
                list.unshift({ path: out, prompt: prompt, dur: dur, ts: Date.now() });
                saveSfxHist(list);
                state.sfxResults = list.slice(0, 12);
                renderSfxResults();
                setSfxStatus('完成：' + dur + 's · 用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒', 'ok');
                log('音效生成完成：' + path.basename(out), 'ok');
            });
        });
    }

    function refreshPlayhead(done) {
        cs.evalScript('vcGetPlayerPosition()', function (raw) {
            var answer;
            try { answer = JSON.parse(raw); } catch (e) {}
            if (!answer || !Number.isFinite(answer.positionSec)) {
                done((answer && answer.error) || '无法读取播放头位置，已取消插入');
                return;
            }
            done(null, answer.positionSec);
        });
    }
    function insertAtPlayhead(file, trackIdx, report) {
        refreshPlayhead(function (error, sec) {
            if (error) { report(error, 'err'); return; }
            insertAudioFile(file, trackIdx, sec, function (err, actual) {
                if (err) report(err, 'err');
                else report('已插入 A' + (actual + 1) + ' · ' + sec.toFixed(2) + ' 秒', 'ok');
            });
        });
    }

    function insertAudioFile(file, trackIdx, posSec, done, sequence) {
        if (!file || !fs.existsSync(file)) { done('音频文件不存在'); return; }
        var payload = { wavPath: file, trackIndex: (typeof trackIdx === 'number' ? trackIdx : 1),
            positionSec: (typeof posSec === 'number' ? posSec : 0), colorLabel: 3 };
        // 一次提交定位数据和插入命令，避免并发操作改写共享的 vcInsertPayload。
        var script = '(function(){var s=app.project.activeSequence;if(!s) return "没有激活的序列";' +
            (sequence ? 'if(s.name!==' + JSON.stringify(sequence) + ') return "请切回来源序列";' : '') +
            'if(s.audioTracks.numTracks<=' + trackIdx + ') return "目标音轨不存在";' +
            'vcInsertPayload=' + JSON.stringify(payload) + ';return vcInsertToTimelineStr();})()';
        cs.evalScript(script, function (raw) {
            var result;
            try { result = JSON.parse(raw); } catch (e) {}
            if (!result || !result.ok) { done('插入失败，' + ((result && result.error) || raw)); return; }
            done(null, typeof result.trackIndex === 'number' ? result.trackIndex : trackIdx);
        });
    }

    function playFileOnly(p) {
        try {
            if (state.playing) { try { state.playing.pause(); } catch (e) {} }
            var a = new Audio('file:///' + p.replace(/\\/g, '/'));
            state.playing = a; a.play();
        } catch (e) {}
    }

    function renderSfxResults() {
        if (!state.sfxList) return;
        state.sfxList.innerHTML = '';
        var list = state.sfxResults || [];
        if (!list.length) { state.sfxList.appendChild(hint('还没有生成的音效')); return; }
        list.forEach(function (it) {
            if (!fs.existsSync(it.path)) return;
            var box = el('div', 'border:1px solid #2a2a2a;border-radius:6px;padding:6px 8px;margin-top:6px;background:#111;');
            var head = row('');
            head.appendChild(el('span', 'font-size:10.5px;color:#9aa4b2;flex:1;', (it.prompt || '').slice(0, 42) + (it.prompt && it.prompt.length > 42 ? '…' : '')));
            head.appendChild(el('span', 'font-size:10px;color:#6f7d8f;', it.dur + 's'));
            head.appendChild(btn('试听', 'padding:2px 8px;font-size:10.5px;', function () { playFileOnly(it.path); }));
            head.appendChild(btn('插入', 'padding:2px 8px;font-size:10.5px;', function () {
                var idx = Number((state.sfxTrack && state.sfxTrack.value) || 2);
                insertAtPlayhead(it.path, idx, setSfxStatus);
            }));
            box.appendChild(head);
            var w = el('div', 'margin-top:4px;');
            box.appendChild(w);
            mountWave(w, it.path, 40);
            makeDraggable(box, it.path);
            state.sfxList.appendChild(box);
        });
    }

    function trackControl(select) {
        var label = el('label', 'display:flex;align-items:center;gap:5px;margin:0;color:#aab7c9;', '插入到');
        label.appendChild(select);
        return label;
    }

    function buildSfxCard() {
        var c = card('生成音效 · Stable Audio');
        c.appendChild(hint('用文字描述 1 至 30 秒的音效。生成的立体声 WAV 可直接拖入时间线。'));
        state.sfxPrompt = document.createElement('textarea');
        state.sfxPrompt.placeholder = '描述要什么声音，例：rain hitting a metal roof, close and dense / 老式木门吱呀推开';
        state.sfxPrompt.style.cssText = 'width:100%;height:52px;margin-top:6px;font-size:12px;line-height:1.5;padding:6px;background:#0f0f0f;border:1px solid #333;color:#ddd;border-radius:4px;box-sizing:border-box;';
        c.appendChild(state.sfxPrompt);

        var r = row('margin-top:8px;');
        r.appendChild(el('span', 'font-size:10.5px;color:#8a8a8a;', '时长'));
        state.sfxDur = document.createElement('input');
        state.sfxDur.type = 'number'; state.sfxDur.value = '5'; state.sfxDur.min = '1'; state.sfxDur.max = '30'; state.sfxDur.step = '1';
        state.sfxDur.style.cssText = 'width:50px;font-size:11px;padding:3px;background:#0f0f0f;border:1px solid #333;color:#ccc;border-radius:4px;';
        r.appendChild(state.sfxDur);
        r.appendChild(el('span', 'font-size:10.5px;color:#8a8a8a;', '秒 · 步数'));
        state.sfxSteps = document.createElement('input');
        state.sfxSteps.type = 'number'; state.sfxSteps.value = '8'; state.sfxSteps.min = '1'; state.sfxSteps.max = '60'; state.sfxSteps.step = '1';
        state.sfxSteps.style.cssText = 'width:46px;font-size:11px;padding:3px;background:#0f0f0f;border:1px solid #333;color:#ccc;border-radius:4px;';
        r.appendChild(state.sfxSteps);
        r.appendChild(el('span', 'flex:1;'));
        state.sfxTrack = document.createElement('select');
        state.sfxTrack.style.cssText = 'font-size:11px;padding:3px;background:#0f0f0f;border:1px solid #333;color:#ccc;border-radius:4px;';
        [['0', 'A1'], ['1', 'A2'], ['2', 'A3'], ['3', 'A4']].forEach(function (x) {
            var o = document.createElement('option'); o.value = x[0]; o.textContent = x[1]; state.sfxTrack.appendChild(o);
        });
        state.sfxTrack.value = '2';
        r.appendChild(trackControl(state.sfxTrack));
        c.appendChild(r);

        state.sfxNeg = document.createElement('input');
        state.sfxNeg.type = 'text';
        state.sfxNeg.placeholder = '负面提示（可选）：不想要什么，如 speech, music';
        state.sfxNeg.style.cssText = 'width:100%;margin-top:6px;font-size:11px;padding:4px 6px;background:#0f0f0f;border:1px solid #333;color:#ccc;border-radius:4px;box-sizing:border-box;';
        c.appendChild(state.sfxNeg);

        var r2 = row('margin-top:8px;');
        state.sfxBtn = btn('▶ 生成音效', 'background:#1e3a2a;border-color:#2a5a3a;color:#7fd68b;padding:6px 14px;font-size:12px;', runSfx);
        r2.appendChild(state.sfxBtn);
        r2.appendChild(generationStopButton('sfx', '生成音效'));
        state.sfxStatus = el('span', 'font-size:11px;color:#c8cdd6;flex:1;', '待命');
        r2.appendChild(state.sfxStatus);
        c.appendChild(r2);

        state.sfxList = el('div', 'margin-top:8px;');
        c.appendChild(state.sfxList);
        return c;
    }

    // ---------- 生成音乐（ACE-Step） ----------
    var ACE_REL = 'ACE-Step1.5-GGUF/turbo/ace-step-1.5-turbo-q8_0.gguf';
    var MUSIC_HIST = 'music_history.json';

    function aceModelPath() { return path.join(pkgOf(), 'models', ACE_REL.split('/').join(path.sep)); }
    function musicHistFile() { return path.join(extRoot, 'collect', 'audiocpp', MUSIC_HIST); }

    function loadMusicHist() {
        try {
            var j = JSON.parse(fs.readFileSync(musicHistFile(), 'utf8'));
            return Array.isArray(j) ? j : [];
        } catch (e) { return []; }
    }
    function saveMusicHist(list) {
        try {
            fs.mkdirSync(path.dirname(musicHistFile()), { recursive: true });
            fs.writeFileSync(musicHistFile(), JSON.stringify(list.slice(0, 30), null, 1), 'utf8');
        } catch (e) {}
    }

    function setMusicStatus(msg, type) {
        if (!state.musicStatus) return;
        state.musicStatus.textContent = msg;
        state.musicStatus.style.color = type === 'ok' ? '#7fd68b' : type === 'err' ? '#f2879a' : '#c8cdd6';
    }

    function ensureAceModel(cb) {
        var m = aceModelPath();
        if (window.VHModels && !window.VHModels.require('music')) { cb(Error('请先下载生成音乐模型')); return; }
        if (modelReady(m, 1000)) { cb(null, m); return; }
        setMusicStatus('首次使用：下载 ACE-Step 模型（5.9GB，只需一次）…');
        msDownload(ACE_REL, m, function (err) { cb(err, m); }, function (done, total) {
            setMusicStatus('下载 ACE-Step ' + (total ? Math.round(done * 100 / total) : 0) + '%（' + Math.round(done / 1048576) + ' / ' + Math.round(total / 1048576) + 'MB）');
        });
    }

    function runMusic() {
        if (state.musicRunning) return;
        var prompt = ((state.musicPrompt && state.musicPrompt.value) || '').trim();
        if (!prompt) { setMusicStatus('先写风格描述，如 cinematic suspense strings, 80 bpm', 'err'); return; }
        var lyrics = ((state.musicLyrics && state.musicLyrics.value) || '').trim();
        var dur = Math.max(5, Math.min(240, Number((state.musicDur && state.musicDur.value) || 30)));
        var bpm = ((state.musicBpm && state.musicBpm.value) || '').trim();
        var useLyrics = ((state.musicMode && state.musicMode.value) || 'text2music');

        state.musicRunning = true;
        if (state.musicBtn) state.musicBtn.disabled = true;
        setMusicStatus('检查模型…');
        ensureAceModel(function (err, model) {
            if (err) { state.musicRunning = false; if (state.musicBtn) state.musicBtn.disabled = false; setMusicStatus('模型不可用：' + err.message, 'err'); return; }
            var cli = path.join(pkgOf(), 'audiocpp_cli.exe');
            if (!fs.existsSync(cli)) { state.musicRunning = false; if (state.musicBtn) state.musicBtn.disabled = false; setMusicStatus('找不到 audiocpp_cli.exe', 'err'); return; }
            var dest = window.__vhAudioOut.ensure('music');
            if(!dest.ok){state.musicRunning=false;state.musicBtn.disabled=false;setMusicStatus(dest.msg,'err');return;}
            var outDir = dest.dir;
            var stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
            var out = path.join(outDir, 'music_' + stamp + '_' + Date.now() + '.wav');
            var args = ['--task', 'gen', '--family', 'ace_step', '--model', model, '--backend', backend(),
                '--threads', '8', '--text', prompt, '--duration-seconds', String(dur),
                '--num-inference-steps', '8', '--out', out];
            if (lyrics) { args.splice(args.length - 2, 0, '--lyrics', lyrics); }
            if (bpm) { args.splice(args.length - 2, 0, '--request-option', 'bpm=' + bpm); }
            if (useLyrics === 'instrumental') { args.splice(args.length - 2, 0, '--request-option', 'lyrics='); }

            var t0 = Date.now();
            var tick = setInterval(function () {
                setMusicStatus('生成中… 已用 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒');
            }, 400);
            setMusicStatus('生成中（先加载模型，首次较慢）…');
            generateAudio('music', cli, args, 3600000, tick, setMusicStatus, function (e2, stdout, stderr) {
                if (e2 || !fs.existsSync(out)) {
                    var tail = String(stderr || stdout || '').slice(-200);
                    setMusicStatus('生成失败：' + ((e2 && e2.message) || tail || '无输出'), 'err');
                    return;
                }
                var list = loadMusicHist();
                list.unshift({ path: out, prompt: prompt, dur: dur, ts: Date.now() });
                saveMusicHist(list);
                state.musicResults = list.slice(0, 10);
                renderMusicResults();
                setMusicStatus('完成：' + dur + 's · 用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒', 'ok');
                log('音乐生成完成：' + path.basename(out), 'ok');
            });
        });
    }

    function renderMusicResults() {
        if (!state.musicList) return;
        state.musicList.innerHTML = '';
        var list = state.musicResults || [];
        if (!list.length) { state.musicList.appendChild(hint('还没有生成的音乐')); return; }
        list.forEach(function (it) {
            if (!fs.existsSync(it.path)) return;
            var box = el('div', 'border:1px solid #2a2a2a;border-radius:6px;padding:6px 8px;margin-top:6px;background:#111;');
            var head = row('');
            head.appendChild(el('span', 'font-size:10.5px;color:#9aa4b2;flex:1;', (it.prompt || '').slice(0, 40) + (it.prompt && it.prompt.length > 40 ? '…' : '')));
            head.appendChild(el('span', 'font-size:10px;color:#6f7d8f;', it.dur + 's'));
            head.appendChild(btn('试听', 'padding:2px 8px;font-size:10.5px;', function () { playFileOnly(it.path); }));
            head.appendChild(btn('插入', 'padding:2px 8px;font-size:10.5px;', function () {
                var idx = Number((state.musicTrack && state.musicTrack.value) || 1);
                insertAtPlayhead(it.path, idx, setMusicStatus);
            }));
            box.appendChild(head);
            var w = el('div', 'margin-top:4px;');
            box.appendChild(w);
            mountWave(w, it.path, 40);
            makeDraggable(box, it.path);
            state.musicList.appendChild(box);
        });
    }

    function buildMusicCard() {
        var c = card('生成音乐 · ACE-Step');
        c.appendChild(hint('描述风格生成配乐，填入歌词可生成歌曲。显存有限时建议按 10 至 15 秒分段生成。'));
        state.musicPrompt = document.createElement('textarea');
        state.musicPrompt.placeholder = '风格描述，例：cinematic suspense strings, slow build, 80 bpm / 温暖钢琴，轻快';
        state.musicPrompt.style.cssText = 'width:100%;height:46px;margin-top:6px;font-size:12px;line-height:1.5;padding:6px;background:#0f0f0f;border:1px solid #333;color:#ddd;border-radius:4px;box-sizing:border-box;';
        c.appendChild(state.musicPrompt);

        state.musicLyrics = document.createElement('textarea');
        state.musicLyrics.placeholder = '歌词（可选；留空=纯音乐。写歌词时按行写，可用 [verse] [chorus] 分段）';
        state.musicLyrics.style.cssText = 'width:100%;height:52px;margin-top:6px;font-size:11.5px;line-height:1.5;padding:6px;background:#0f0f0f;border:1px solid #333;color:#ddd;border-radius:4px;box-sizing:border-box;';
        c.appendChild(state.musicLyrics);

        var r = row('margin-top:8px;');
        r.appendChild(el('span', 'font-size:10.5px;color:#8a8a8a;', '时长'));
        state.musicDur = document.createElement('input');
        state.musicDur.type = 'number'; state.musicDur.value = '15'; state.musicDur.min = '5'; state.musicDur.max = '240'; state.musicDur.step = '5';
        state.musicDur.style.cssText = 'width:56px;font-size:11px;padding:3px;background:#0f0f0f;border:1px solid #333;color:#ccc;border-radius:4px;';
        r.appendChild(state.musicDur);
        r.appendChild(el('span', 'font-size:10.5px;color:#8a8a8a;', '秒 · BPM'));
        state.musicBpm = document.createElement('input');
        state.musicBpm.type = 'number'; state.musicBpm.placeholder = '自动'; state.musicBpm.min = '40'; state.musicBpm.max = '220';
        state.musicBpm.style.cssText = 'width:56px;font-size:11px;padding:3px;background:#0f0f0f;border:1px solid #333;color:#ccc;border-radius:4px;';
        r.appendChild(state.musicBpm);
        r.appendChild(el('span', 'flex:1;'));
        state.musicTrack = document.createElement('select');
        state.musicTrack.style.cssText = 'font-size:11px;padding:3px;background:#0f0f0f;border:1px solid #333;color:#ccc;border-radius:4px;';
        [['0', 'A1'], ['1', 'A2'], ['2', 'A3'], ['3', 'A4']].forEach(function (x) {
            var o = document.createElement('option'); o.value = x[0]; o.textContent = x[1]; state.musicTrack.appendChild(o);
        });
        state.musicTrack.value = '1';
        r.appendChild(trackControl(state.musicTrack));
        c.appendChild(r);

        var r2 = row('margin-top:8px;');
        state.musicBtn = btn('▶ 生成音乐', 'background:#1e3a2a;border-color:#2a5a3a;color:#7fd68b;padding:6px 14px;font-size:12px;', runMusic);
        r2.appendChild(state.musicBtn);
        r2.appendChild(generationStopButton('music', '生成音乐'));
        state.musicStatus = el('span', 'font-size:11px;color:#c8cdd6;flex:1;', '待命');
        r2.appendChild(state.musicStatus);
        c.appendChild(r2);

        state.musicList = el('div', 'margin-top:8px;');
        c.appendChild(state.musicList);
        return c;
    }

    // ---------- 创造声音（二维声场 + 配方 + 录制） ----------
    function buildCreateCard() {
        var c = card('声场设计 · 分层与录制');
        c.appendChild(hint('选择音效，拖动声场试听。可分层混合，最长录制 60 秒。'));
        var box = el('div', 'margin-top:6px;');
        c.appendChild(box);
        var stateC = { mounted: null };
        var b = btn('载入声场素材', 'background:#1e2a3a;border-color:#2a3a5d;color:#8ec4e0;padding:6px 14px;font-size:12px;', function () {
            if (!window.__acCreate) { box.appendChild(hint('模块未加载：js/audiocpp-create.js 缺失', 'color:#f2879a;')); return; }
            if (stateC.mounted) return;
            try {
                stateC.mounted = window.__acCreate.mount(box, {
                    collectDir: path.join(extRoot, 'collect'),
                    outDir: window.__vhAudioOut.getDir('creations'),
                    getOutput: function () { return window.__vhAudioOut.ensure('creations'); },
                    log: log,
                    insert: function (f) {
                        insertAtPlayhead(f, 2, function (message, type) {
                            state.createStatus.textContent = message;
                            state.createStatus.style.color = type === 'err' ? '#ff9a9a' : '#7fd68b';
                        });
                    }
                });
                b.style.display = 'none';
            } catch (e) {
                box.appendChild(hint('打开失败：' + e.message, 'color:#f2879a;'));
            }
        });
        c.appendChild(b);
        state.openField = b;
        state.createStatus = hint('');
        state.createStatus.setAttribute('role', 'status');
        c.appendChild(state.createStatus);
        return c;
    }

    // ---------- 生成 ----------
    function renderModelPick() {
        if (!state.modelSel) return;
        var cur = state.modelSel.value;
        state.modelSel.innerHTML = '';
        var usable = (state.packs || []).filter(function (m) {
            var spec = specOf(m.package && m.package.family);
            var tasks = (spec && spec.tasks || []).join(' ');
            return /tts|clone/.test(tasks) || !tasks;
        });
        if (!usable.length) {
            var o = document.createElement('option');
            o.value = '';
            o.textContent = '还没有已安装的 TTS/克隆模型';
            state.modelSel.appendChild(o);
            return;
        }
        usable.forEach(function (m) {
            var o = document.createElement('option');
            o.value = m.id;
            var fam = (m.package && m.package.family) || m.family || m.id;
            o.textContent = fam + ' · ' + (m.id.replace(fam + '_', '') || m.id);
            state.modelSel.appendChild(o);
        });
        if (cur) state.modelSel.value = cur;
        if (!state.modelSel.value && usable.length) state.modelSel.value = usable[0].id;
    }

    function mountWave(box, file, h) {
        if (!box) return;
        box.innerHTML = '';
        if (!window.vhWave || !file) return;
        try { window.__acWave = window.vhWave.mount(box, file, { height: h || 56 }); } catch (e) {}
    }

    async function ensureLoaded(modelId) {
        try {
            await apiJson('POST', '/v1/models/load', { package_id: modelId }, 120000);
            return true;
        } catch (e) {
            try {
                await apiJson('POST', '/v1/models/load', { id: modelId }, 120000);
                return true;
            } catch (e2) {
                log('加载模型失败：' + e2.message, 'err');
                return false;
            }
        }
    }

    async function doSpeak() {
        if (state.speaking) return;
        var modelId = state.modelSel && state.modelSel.value;
        var text = (state.textArea && state.textArea.value || '').trim();
        if (!modelId) { setStatus('先下载并选择一个模型', 'err'); return; }
        if (!text) { setStatus('先输入要合成的文本', 'err'); return; }
        state.speaking = true;
        if (state.genBtn) state.genBtn.disabled = true;
        try {
            await synthesize(modelId, text);
        } catch (e) {
            setStatus('服务请求失败：' + e.message, 'err');
        } finally {
            state.speaking = false;
            if (state.genBtn) state.genBtn.disabled = false;
        }
    }

    async function synthesize(modelId, text) {
        if (!(await checkHealth())) { setStatus('服务未启动', 'err'); return; }

        // 先按包信息加载模型（audio.cpp 要求 id+path+family）
        var pack = (state.packs || []).filter(function (x) { return x.id === modelId; })[0];
        var lt = pack && pack.load_target;
        if (lt && lt.model_path) {
            try {
                setStatus('加载模型…');
                await apiJson('POST', '/v1/models/load',
                    { id: modelId, path: lt.model_path, family: lt.family }, 300000);
            } catch (eL) {
                setStatus('模型加载失败：' + eL.message, 'err');
                return;
            }
        }

        setStatus('加载模型并合成中…');
        var t0 = Date.now();
        var tick = setInterval(function () { setStatus('合成中… 已用 ' + Math.round((Date.now() - t0) / 1000) + ' 秒'); }, 500);
        try {
            var body = {
                model: modelId,
                input: text,
                response_format: 'wav',
                options: {}
            };
            // 只有模型声明了 speed 才传，否则会 400
            var fam = (pack && pack.package && pack.package.family) || '';
            var spec = specOf(fam);
            var reqOpts = (spec && spec.options && spec.options.request) || [];
            var hasSpeed = reqOpts.some(function (o) { return o.name === 'speed'; });
            if (hasSpeed && state.speedInput) body.options.speed = Number(state.speedInput.value || 1);
            if (state.voiceWav && fs.existsSync(state.voiceWav)) {
                body.voice_ref = state.voiceWav;
                var rt = (state.refTextInput && state.refTextInput.value || '').trim();
                if (rt) body.reference_text = rt;
            }
            var r = await api('POST', '/v1/audio/speech', body, 600000);
            if (r.status >= 400) {
                var msg = r.buf.toString('utf8').slice(0, 300);
                throw new Error('HTTP ' + r.status + '：' + msg);
            }
            var target=window.__vhAudioOut.ensure('voices');
            if(!target.ok)throw Error(target.msg);
            var outDir=target.dir;
            var stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
            var out = path.join(outDir, 'ac_' + stamp + '_' + Date.now() + '.wav');
            fs.writeFileSync(out, r.buf,{flag:'wx'});
            state.outWav = out;
            mountWave(state.outWave, out, 60);
            var rtf = r.headers['x-audiocpp-rtf'];
            setStatus('完成：' + path.basename(out) + (rtf ? '（RTF ' + rtf + '）' : ''), 'ok');
            log('合成完成 ' + path.basename(out) + ' 用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + 's', 'ok');
        } catch (e) {
            setStatus('合成失败：' + e.message, 'err');
            log('合成失败：' + e.message, 'err');
        } finally {
            clearInterval(tick);
        }
    }

    function setStatus(msg, type) {
        if (!state.statusText) return;
        state.statusText.textContent = msg;
        state.statusText.style.color = type === 'ok' ? '#7fd68b' : type === 'err' ? '#f2879a' : '#c8cdd6';
    }

    // ---------- 时间轴：抓取参考音 / 插入 / 拖拽 ----------
    function grabFromTimeline() {
        cs.evalScript('vcGetSelectedClipStr()', function (r) {
            var d = null;
            try { d = JSON.parse(r); } catch (e) {}
            if (!d || !d.clip) { setStatus('先在时间轴选中一个音频块', 'err'); return; }
            var c = d.clip;
            var ff = path.join(extRoot, 'bin', 'ffmpeg-win32-x64.exe');
            if (!fs.existsSync(ff)) { setStatus('FFmpeg 缺失', 'err'); return; }
            var dur = Math.max(0.3, Math.min(30, (c.outPoint - c.inPoint)));
            var outDir = path.join(extRoot, 'collect', 'audiocpp', 'in');
            try { fs.mkdirSync(outDir, { recursive: true }); } catch (e) {}
            var out = path.join(outDir, 'ref_' + Date.now() + '.wav');
            setStatus('从时间轴抓取参考音…');
            cp.execFile(ff, ['-y', '-hide_banner', '-loglevel', 'error', '-ss', String(c.inPoint), '-t', String(dur), '-i', c.mediaPath,
                '-vn', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', out], { timeout: 120000 }, function (err) {
                if (err || !fs.existsSync(out)) { setStatus('抓取失败', 'err'); return; }
                state.voiceWav = out;
                mountWave(state.voiceWave, out, 52);
                setStatus('参考音已就绪（' + dur.toFixed(1) + 's）', 'ok');
            });
        });
    }

    function pickVoiceFile() {
        try {
            var input = document.createElement('input');
            input.type = 'file';
            input.accept = 'audio/*,.wav,.mp3,.m4a,.flac';
            input.onchange = function () {
                if (!input.files || !input.files[0]) return;
                state.voiceWav = input.files[0].path;
                mountWave(state.voiceWave, state.voiceWav, 52);
                setStatus('参考音：' + input.files[0].name, 'ok');
            };
            input.click();
        } catch (e) {}
    }

    function insertToTimeline() {
        if (!state.outWav || !fs.existsSync(state.outWav)) { setStatus('还没有合成结果', 'err'); return; }
        cs.evalScript('vcGetAudioTracks()', function (r) {
            var d = null;
            try { d = JSON.parse(r); } catch (e) {}
            var idx = 0;
            if (d && d.tracks && d.tracks.length > 1) idx = 1;   // 默认 A2，避开对白
            insertAtPlayhead(state.outWav, idx, setStatus);
        });
    }

    function makeDraggable(node, filePath) {
        if (!node) return;
        node.setAttribute('draggable', 'true');
        node.addEventListener('dragstart', function (ev) {
            try {
                ev.dataTransfer.setData('com.adobe.cep.dnd.file.0', filePath);
                ev.dataTransfer.setData('text/plain', filePath);
                ev.dataTransfer.effectAllowed = 'copy';
                ev.dataTransfer.dropEffect = 'copy';
            } catch (e) {}
        });
        Array.prototype.forEach.call(node.querySelectorAll('canvas,span,svg,div'), function (c) {
            if (/BUTTON|INPUT|SELECT/.test(c.tagName)) return;
            c.setAttribute('draggable', 'true');
            c.style.userSelect = 'none';
        });
    }

    // ---------- 组装界面 ----------
    function build() {
        var root = document.getElementById('panel-audiocpp');
        if (!root || root.__built) return;
        root.__built = true;
        root.innerHTML = '';
        state.pkg = pkgOf();

        // 引擎卡
        var engine = fold('引擎与路径', false, 'audio.cpp');
        state.engine = engine.wrap;
        var c0 = engine.body;
        var er = row('');
        state.engineDot = el('span', 'width:8px;height:8px;border-radius:50%;background:#8a8a8a;flex:0 0 auto;');
        state.engineText = el('span', 'font-size:11.5px;color:#c8cdd6;flex:1;', '未启动');
        er.appendChild(state.engineDot);
        er.appendChild(state.engineText);
        er.appendChild(btn('启动服务', '', startServer));
        er.appendChild(btn('停止', '', stopServer));
        er.appendChild(btn('打开 WebUI', 'background:#22303a;border-color:#2f4a5d;color:#8ec4e0;', function () {
            cp.exec('start "" "http://127.0.0.1:' + PORT + '/"');
        }));
        c0.appendChild(er);
        state.pkgInput = document.createElement('input');
        state.pkgInput.type = 'text';
        state.pkgInput.value = state.pkg;
        state.pkgInput.style.cssText = 'width:100%;margin-top:8px;font-size:11px;padding:4px 6px;background:#0f0f0f;border:1px solid #333;color:#ccc;border-radius:4px;';
        c0.appendChild(state.pkgInput);
        var pr = row('margin-top:6px;');
        pr.appendChild(btn('保存路径', '', function () {
            detectedPkg = undefined;
            state.manualPkg = true;
            state.pkg = state.pkgInput.value.trim();
            try { localStorage.setItem(PKG_KEY, state.pkg); }
            catch (e) { setEngine('无法保存引擎路径，本次修改仅临时有效', 'err'); return; }
            state.specs = loadSpecs();
            renderCatalog();
            checkHealth();
            setEngine('路径已保存：' + state.pkg, '');
        }));
        pr.appendChild(hint('目录里应有 audiocpp_server.exe 与 model_specs/', 'flex:1;margin-top:0;'));
        c0.appendChild(pr);
        engine.wrap.className = 'ac-engine';
        root.appendChild(engine.wrap);

        // ① 拆声音（三轨）
        state.cards = {};
        function addTask(mode, node) {
            node.dataset.mode = mode;
            node.hidden = true;
            state.cards[mode] = node;
            root.appendChild(node);
        }
        addTask('split', buildSepCard());

        // ③ 生成音效
        addTask('sfx', buildSfxCard());

        // ④ 生成音乐
        addTask('music', buildMusicCard());

        // ⑤ 创造声音
        addTask('create', buildCreateCard());

        // 模型库（折叠）
        var _f1 = fold('模型库', false, '按需下载 · 已装模型会在列表里标绿');
        var c1 = _f1.body;
        var fr = row('');
        state.searchInput = document.createElement('input');
        state.searchInput.placeholder = '搜模型（如 cosyvoice / whisper / roformer）';
        state.searchInput.style.cssText = 'flex:1;font-size:11px;padding:4px 6px;background:#0f0f0f;border:1px solid #333;color:#ccc;border-radius:4px;';
        state.searchInput.addEventListener('input', renderCatalog);
        fr.appendChild(state.searchInput);
        state.filterSel = document.createElement('select');
        state.filterSel.style.cssText = 'font-size:11px;padding:4px;background:#0f0f0f;border:1px solid #333;color:#ccc;border-radius:4px;';
        [['tts', 'TTS/克隆'], ['vc', '换音色'], ['asr', '识别'], ['sep', '分离'], ['music', '音乐/音效'], ['all', '全部']].forEach(function (x) {
            var o = document.createElement('option'); o.value = x[0]; o.textContent = x[1]; state.filterSel.appendChild(o);
        });
        state.filterSel.addEventListener('change', renderCatalog);
        fr.appendChild(state.filterSel);
        c1.appendChild(fr);
        c1.appendChild(hint('下载走 audio.cpp 自带模型管理器（hf-mirror），进度在下面显示；已安装的模型会标绿。'));
        state.catalogBox = el('div', 'max-height:300px;overflow:auto;margin-top:4px;');
        c1.appendChild(state.catalogBox);
        root.appendChild(_f1.wrap);

        // 生成
        var c2 = card('多模型生成（TTS / 克隆）');
        c2.appendChild(hint('同一句旁白，换不同模型试听。每次选一个已安装模型，用文字生成台词。选克隆模型时再提供参考人声。保留原表演和节奏请用「换音色」。'));
        var mr = row('');
        state.modelSel = document.createElement('select');
        state.modelSel.style.cssText = 'flex:1;font-size:11px;padding:4px;background:#0f0f0f;border:1px solid #333;color:#ccc;border-radius:4px;';
        mr.appendChild(state.modelSel);
        mr.appendChild(btn('刷新', 'padding:3px 8px;', async function () {
            await refreshInstalled();
            renderModelPick();
        }));
        c2.appendChild(mr);

        state.textArea = document.createElement('textarea');
        state.textArea.placeholder = '要合成的文本（中文/英文；克隆模型会按参考音的音色念）';
        state.textArea.style.cssText = 'width:100%;height:88px;margin-top:8px;font-size:12px;line-height:1.6;padding:6px;background:#0f0f0f;border:1px solid #333;color:#ddd;border-radius:4px;box-sizing:border-box;';
        c2.appendChild(state.textArea);

        var vr = row('margin-top:8px;');
        vr.appendChild(btn('读取时间轴选中', '', grabFromTimeline));
        vr.appendChild(btn('选本地文件…', '', pickVoiceFile));
        vr.appendChild(el('span', 'flex:1;'));
        var sp = document.createElement('input');
        sp.type = 'number'; sp.value = '1'; sp.step = '0.05'; sp.min = '0.5'; sp.max = '2';
        sp.style.cssText = 'width:56px;font-size:11px;padding:3px;background:#0f0f0f;border:1px solid #333;color:#ccc;border-radius:4px;';
        vr.appendChild(el('span', 'font-size:10.5px;color:#8a8a8a;', '语速'));
        vr.appendChild(sp);
        state.speedInput = sp;
        c2.appendChild(vr);

        state.voiceWave = el('div', 'margin-top:6px;');
        c2.appendChild(state.voiceWave);

        state.refTextInput = document.createElement('input');
        state.refTextInput.type = 'text';
        state.refTextInput.placeholder = '参考音文本（可选；M5-TTS 这类克隆模型必填）';
        state.refTextInput.style.cssText = 'width:100%;margin-top:6px;font-size:11px;padding:4px 6px;background:#0f0f0f;border:1px solid #333;color:#ccc;border-radius:4px;box-sizing:border-box;';
        c2.appendChild(state.refTextInput);
        c2.appendChild(hint('参考音：克隆模型用；建议 5~20 秒干净人声（可从时间轴抓取，自动裁到 ≤30 秒）。参考音文本就是这段参考音「说了什么」，部分模型（如 M5-TTS）必填。'));

        var gr = row('margin-top:8px;');
        state.genBtn = btn('▶ 生成', 'background:#1e3a2a;border-color:#2a5a3a;color:#7fd68b;padding:6px 16px;font-size:12px;', doSpeak);
        gr.appendChild(state.genBtn);
        state.statusText = el('span', 'font-size:11px;color:#c8cdd6;flex:1;', '待命');
        gr.appendChild(state.statusText);
        c2.appendChild(gr);

        state.outWave = el('div', 'margin-top:8px;');
        c2.appendChild(state.outWave);
        var ir = row('margin-top:8px;');
        ir.appendChild(btn('⬇ 插入时间轴', '', insertToTimeline));
        ir.appendChild(btn('📥 导入素材箱', '', function () {
            if (!state.outWav) return;
            cs.evalScript('vcImportToBinPayload = ' + JSON.stringify([state.outWav]) + ';', function () {
                cs.evalScript('vcImportToBinStr("音频工坊")', function (r) {
                    var ok = false; try { ok = JSON.parse(r).ok; } catch (e) {}
                    setStatus(ok ? '已导入素材箱「音频工坊」' : ('导入失败：' + r), ok ? 'ok' : 'err');
                });
            });
        }));
        ir.appendChild(hint('提示：结果波形也能直接拖进时间轴（和语音克隆一样）', 'flex:1;margin-top:0;'));
        c2.appendChild(ir);
        addTask('voice', c2);
        [state.sepBtn, state.genBtn, state.musicBtn, state.sfxBtn].forEach(function (button) {
            button.classList.add('ac-submit');
        });
        [state.sepStatus, state.sfxStatus, state.musicStatus, state.statusText].forEach(function (status) {
            status.setAttribute('role', 'status');
        });
        state.modelSel.setAttribute('aria-label', '合成模型');
        state.pkgInput.setAttribute('aria-label', '引擎路径');

        // 日志（折叠）
        var _f3 = fold('运行日志', false, '');
        var c3 = _f3.body;
        state.logBox = el('div', 'max-height:120px;overflow:auto;font-family:Consolas,monospace;font-size:10.5px;line-height:1.6;');
        c3.appendChild(state.logBox);
        root.appendChild(_f3.wrap);

        state.specs = loadSpecs();
        renderCatalog();
        renderModelPick();
    }

    function showTask(mode) {
        build();
        if (!state.cards[mode]) mode = 'split';
        Object.keys(state.cards).forEach(function (key) {
            state.cards[key].hidden = key !== mode;
        });
        // 只有多模型合成依赖常驻服务。其余任务用命令行或本地素材。
        if (state.mode !== mode) state.engine.open = mode === 'voice';
        state.mode = mode;
        if (mode === 'sfx' && !state.sfxResults) {
            state.sfxResults = loadSfxHist().slice(0, 12);
            renderSfxResults();
        }
        if (mode === 'music' && !state.musicResults) {
            state.musicResults = loadMusicHist().slice(0, 10);
            renderMusicResults();
        }
        if (mode === 'create' && state.openField.style.display !== 'none') state.openField.click();
        if (!state.specs.length) { state.specs = loadSpecs(); renderCatalog(); }
        if (!state.probing) {
            state.probing = checkHealth().then(function (ok) {
                if (ok) return refreshInstalled().then(renderModelPick);
            }).catch(function (err) { log(err.message, 'warn'); })
              .then(function () { state.probing = null; });
        }
    }

    function init() {
        window.__acOnShow = showTask;
    }

    init();
})();
