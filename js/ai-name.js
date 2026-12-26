// vh-Atelier：用已接入的 AI 提取剧本角色（人名条）
// 复用 collect/ai_config.json（base / key / model），非流式 chat/completions。
// 暴露 window.__vhAiName = { configured(), extract(docxPath, onProgress, cb) }
(function () {
    'use strict';

    var fs = require('fs');
    var path = require('path');
    var child_process = require('child_process');
    var http = require('http');
    var https = require('https');
    var urlMod = require('url');

    var cs = (typeof CSInterface !== 'undefined') ? new CSInterface() : null;
    var extRoot = '';
    try {
        extRoot = cs ? cs.getSystemPath(SystemPath.EXTENSION) : path.resolve(__dirname, '..');
    } catch (e) {
        extRoot = path.resolve(__dirname, '..');
    }

    var DELIVERY_ROOT = 'C:\\Users\\Admin\\Desktop\\短剧剧本交付';
    var CHUNK = 7000;
    var MAX_CHUNKS = 12;

    function readJson(p) {
        try { if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) {}
        return null;
    }

    function aiCfg() {
        var c = readJson(path.join(extRoot, 'collect', 'ai_config.json')) || {};
        return { base: String(c.base || ''), key: String(c.key || ''), model: String(c.model || '') };
    }

    function configured() {
        var c = aiCfg();
        return !!(c.base && c.key && c.model);
    }

    function endpoint(base) {
        var b = String(base || '').trim().replace(/\/+$/, '');
        if (/\/chat\/completions$/.test(b)) return b;
        if (/\/v1$/.test(b)) return b + '/chat/completions';
        return b + '/v1/chat/completions';
    }

    function postJson(url, headers, bodyText, timeoutMs) {
        return new Promise(function (resolve, reject) {
            var u;
            try { u = new urlMod.URL(url); } catch (e) { reject(new Error('接口地址不合法：' + url)); return; }
            var mod = (u.protocol === 'https:') ? https : http;
            var req = mod.request({
                protocol: u.protocol, hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80),
                path: u.pathname + (u.search || ''), method: 'POST', headers: headers
            }, function (res) {
                var buf = '';
                res.setEncoding('utf8');
                res.on('data', function (c) { buf += c; });
                res.on('end', function () {
                    var j = null;
                    try { j = JSON.parse(buf); } catch (e) {}
                    if (!j) { reject(new Error('返回不是 JSON（HTTP ' + res.statusCode + '）：' + buf.slice(0, 200))); return; }
                    if (res.statusCode >= 400) { reject(new Error('HTTP ' + res.statusCode + '：' + (j.error && j.error.message || buf.slice(0, 200)))); return; }
                    resolve(j);
                });
            });
            req.on('error', reject);
            req.setTimeout(timeoutMs || 120000, function () { try { req.destroy(new Error('请求超时')); } catch (e) {} });
            req.write(bodyText);
            req.end();
        });
    }

    function findPython() {
        var os = require('os');
        var cands = [
            path.join(extRoot, 'runtime', 'python', 'node.exe'),
            path.join(extRoot, 'runtime', 'python.exe'),
            'python',
            path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Python', 'Python310', 'python.exe'),
            path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Python', 'Python313', 'python.exe')
        ];
        for (var i = 0; i < cands.length; i++) {
            try { if (cands[i] === 'python' || fs.existsSync(cands[i])) return cands[i]; } catch (e) {}
        }
        return 'python';
    }

    // 用插件自己的 docx_read.py 取纯文本行（容错坏 zip）
    function readScriptLines(docxPath) {
        return new Promise(function (resolve, reject) {
            var py = findPython();
            var script = path.join(extRoot, 'py', 'docx_read.py');
            if (!fs.existsSync(script)) { reject(new Error('缺少 py/docx_read.py')); return; }
            child_process.execFile(py, [script, '--file', docxPath],
                { windowsHide: true, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' },
                function (err, stdout) {
                    if (err) { reject(new Error('解析剧本失败：' + (err.message || err))); return; }
                    var d = null;
                    try { d = JSON.parse(String(stdout || '').trim()); } catch (e) {}
                    if (!d || !d.ok || !Array.isArray(d.lines)) {
                        reject(new Error('解析剧本失败：' + ((d && d.error) || '输出不合法')));
                        return;
                    }
                    resolve(d.lines.map(function (x) { return String(x.text || ''); }).filter(Boolean));
                });
        });
    }

    function chunkLines(lines) {
        var chunks = [], cur = [], len = 0;
        lines.forEach(function (ln) {
            if (len + ln.length > CHUNK && cur.length) {
                chunks.push(cur.join('\n'));
                cur = []; len = 0;
            }
            cur.push(ln); len += ln.length + 1;
        });
        if (cur.length) chunks.push(cur.join('\n'));
        return chunks.slice(0, MAX_CHUNKS);
    }

    var SYS = [
        '你是短剧剧本的整理助手。用户会给你一段剧本原文。请输出一个 JSON 对象：',
        '{"roles":[{"cn":"中文名","en":"英文名","title":"称号"}], "subtitles":[{"text":"字幕内容","ep":集数,"scene":"场景号"}]}',
        '',
        '【roles：角色】',
        '1) 只收有具体名字的角色；路人、宾客、司机、机长、士兵、店员、群演、众人、守卫、医生等泛称一律不收。',
        '2) 中文剧本：cn 填中文名，en 留空；原文同时给出英文名（如「艾娃 Ava」）时两个都填。',
        '3) 英文剧本：en 填英文名（保持原文写法），cn 留空；原文给了中文译名时两个都填。',
        '4) 同一角色不要重复。',
        '4b) title 填这个人的「称号/身份」：4~8 个字的最短身份标签，例如 沈氏千金、古董修复师、顾氏总裁、落魄千金、退休教师。',
        '    只能依据剧本里写明或可明确推断的身份填写；看不出身份就留空字符串。不要用「主角/配角/路人/众人」这类泛称，不要带标点。',
        '',
        '【subtitles：时间过渡字幕】',
        '5) 只收「独立的时间过渡/活动标题」字幕，例如：字幕：三年后 / 添加字幕：三个月后 / 字幕浮现"次日清晨" /',
        '   中央淡出字幕：与此同时 / TITLE: THREE YEARS LATER / SUPER: NEXT MORNING / Meanwhile / The next day。',
        '6) 不要收人物介绍字幕（人名条，如「字幕：某某，某集团总裁」）、不要收台词里的内容、不要收画面内文字（手机屏、告示牌、文件）。',
        '7) text 保留原文（中英双语就都写进去，用 / 分隔）；ep 填所在集数（不知道就留空）；scene 填所在场景号（如 12-3，不知道就留空）。',
        '',
        '只输出 JSON 对象，不要解释、不要 Markdown 代码块。没有对应内容时给空数组。'
    ].join('\n');

    function parsePayload(text) {
        var s = String(text || '').trim();
        s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
        // 先试对象
        var oi = s.indexOf('{'), oj = s.lastIndexOf('}');
        if (oi >= 0 && oj > oi) {
            try {
                var obj = JSON.parse(s.slice(oi, oj + 1));
                if (obj && typeof obj === 'object') {
                    return { roles: Array.isArray(obj.roles) ? obj.roles : [], subtitles: Array.isArray(obj.subtitles) ? obj.subtitles : [] };
                }
            } catch (e) {}
        }
        // 兼容只返回数组的老格式（当角色用）
        var i = s.indexOf('['), j = s.lastIndexOf(']');
        if (i >= 0 && j > i) {
            try { return { roles: JSON.parse(s.slice(i, j + 1)), subtitles: [] }; } catch (e) {}
        }
        return null;
    }

    async function extractOnce(text, cfg) {
        var body = {
            model: cfg.model,
            messages: [
                { role: 'system', content: SYS },
                { role: 'user', content: '剧本原文（节选）：\n' + text }
            ],
            stream: false,
            temperature: 0.1
        };
        var j = await postJson(endpoint(cfg.base), {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + cfg.key,
            'Accept': 'application/json'
        }, JSON.stringify(body), 180000);
        var content = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        var payload = parsePayload(content);
        if (!payload) throw new Error('AI 返回不是合法 JSON：' + String(content || '').slice(0, 120));
        return payload;
    }

    function mergeRoles(all) {
        var map = {}, order = [];
        all.forEach(function (r) {
            if (!r) return;
            var cn = String(r.cn || r['中文名'] || '').trim();
            var en = String(r.en || r['英文名'] || '').trim();
            var ti = String(r.title || r['称号'] || '').trim();
            if (!cn && !en) return;
            var key = (en ? en.toUpperCase() : cn);
            if (!map[key]) { map[key] = { cn: cn, en: en, title: ti }; order.push(key); return; }
            if (!map[key].cn && cn) map[key].cn = cn;
            if (!map[key].en && en) map[key].en = en;
            if (!map[key].title && ti) map[key].title = ti;
        });
        return order.map(function (k) { return map[k]; });
    }

    function weakName(n) {
        return !n || /^\d+$/.test(n) || n.length < 2;
    }

    // 文件名太弱（比如「1.docx」）时，从路径里的《剧名》或项目目录名兜底
    function nameFromPath(file) {
        var segs = String(file || '').split(/[\\/]/);
        for (var i = segs.length - 2; i >= 0; i--) {
            var m = (segs[i] || '').match(/《([^》]+)》/);
            if (m && m[1].trim()) return m[1].trim();
        }
        for (var j = segs.length - 2; j >= 0; j--) {
            var s = String(segs[j] || '').replace(/^\d+[-_]?/, '').replace(/[《》]/g, '').trim();
            if (s && !/^\d+$/.test(s) && /[\u4e00-\u9fffA-Za-z]/.test(s)) return s;
        }
        return '';
    }

    function mergeSubs(all) {
        var seen = {}, out = [];
        all.forEach(function (s) {
            if (!s) return;
            var text = String(s.text || s['字幕内容'] || '').trim();
            if (!text) return;
            var ep = s.ep != null ? String(s.ep) : '';
            var key = text + '|' + ep;
            if (seen[key]) return;
            seen[key] = 1;
            out.push({ text: text, ep: ep, scene: String(s.scene || '') });
        });
        return out;
    }

    function writeSubsCsv(subs, show, dir) {
        try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
        var file = path.join(dir, show + '_时间字幕.csv');
        var lines = ['序号,字幕,集数,场景'];
        subs.forEach(function (s, i) {
            lines.push([i + 1, s.text, s.ep, s.scene].map(function (x) {
                var v = String(x == null ? '' : x);
                return /[,"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
            }).join(','));
        });
        fs.writeFileSync(file, '\ufeff' + lines.join('\r\n'), 'utf8');
        return file;
    }

    function showNameOf(file) {
        var base = String(file || '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
        base = base.replace(/^\s*【[^】]*】/, '');
        base = base.replace(/^\s*\d+\s*[-_.、]\s*/, '');
        base = base.replace(/[《》]/g, '').trim();
        // 只剥结尾的标记词，避免把名字里的「英」当成英文前缀剥掉
        base = base.replace(/[\s_\-]*(最终版|剧本原文|剧本|原文|中英双语|中英|双语|中文|英文|修订|修复|定稿)$/, '');
        base = base.replace(/[\s_\-]*英$/, '');
        base = base.replace(/^[\s_-]+|[\s_-]+$/g, '');
        if (weakName(base)) base = nameFromPath(file) || base;
        return base || '未命名剧本';
    }

    function deliveryDir(show) {
        try {
            if (fs.existsSync(DELIVERY_ROOT)) {
                var dirs = fs.readdirSync(DELIVERY_ROOT);
                for (var i = 0; i < dirs.length; i++) {
                    var p = path.join(DELIVERY_ROOT, dirs[i]);
                    try { if (!fs.statSync(p).isDirectory()) continue; } catch (e) { continue; }
                    var stripped = dirs[i].replace(/^\d+[_\-.]/, '');
                    if (dirs[i] === show || stripped === show) return p;
                }
            }
        } catch (e) {}
        return path.join(DELIVERY_ROOT, show);
    }

    function writeCsv(roles, show, dir) {
        try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
        var file = path.join(dir, show + '_人名条.csv');
        var txtFile = path.join(dir, show + '_人名条.txt');
        var names = roles.map(function (r) { return r.cn || ''; }).filter(Boolean);
        var lines = ['序号,中文名,称号,英文名'];
        var pairs = [];
        roles.forEach(function (r, i) {
            var cn = r.cn || '', en = r.en || '', ti = r.title || '';
            names.forEach(function (n) { if (ti.indexOf(n) === 0 && ti.length > n.length) ti = ti.slice(n.length); });
            if (!en && cn && !/[\u4e00-\u9fff]/.test(cn)) { en = cn; cn = ''; }
            lines.push([i + 1, cn, ti, en].map(function (x) { return /[,"\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; }).join(','));
            pairs.push((cn || en) + (ti ? ' ' + ti : ''));
        });
        fs.writeFileSync(file, '\ufeff' + lines.join('\r\n'), 'utf8');
        fs.writeFileSync(txtFile, '\ufeff' + pairs.join('\r\n'), 'utf8');
        return file;
    }

    async function extract(docxPath, onProgress, cb) {
        var done = typeof cb === 'function' ? cb : function () {};
        try {
            var cfg = aiCfg();
            if (!cfg.base || !cfg.key || !cfg.model) throw new Error('AI 未配置（到「AI 助手」面板填接口地址/密钥/模型）');
            var lines = await readScriptLines(docxPath);
            if (!lines.length) throw new Error('剧本读出来是空的');
            var chunks = chunkLines(lines);
            var allRoles = [], allSubs = [];
            for (var i = 0; i < chunks.length; i++) {
                if (onProgress) onProgress(i, chunks.length);
                var payload = await extractOnce(chunks[i], cfg);
                allRoles = allRoles.concat(payload.roles || []);
                allSubs = allSubs.concat(payload.subtitles || []);
            }
            var roles = mergeRoles(allRoles);
            var subs = mergeSubs(allSubs);
            if (!roles.length && !subs.length) throw new Error('AI 没识别出角色或字幕');
            var show = showNameOf(docxPath);
            var dir = deliveryDir(show);
            var files = [];
            if (roles.length) files.push(writeCsv(roles, show, dir));
            if (subs.length) files.push(writeSubsCsv(subs, show, dir));
            done(null, {
                roles: roles, subs: subs, outDir: dir, files: files,
                count: roles.length, subCount: subs.length, chunks: chunks.length, show: show
            });
        } catch (e) {
            done(e);
        }
    }

    // 单句台词翻译（优先用同一个 AI；失败时调用方自己退回旧接口）
    async function translate(text) {
        var cfg = aiCfg();
        if (!cfg.base || !cfg.key || !cfg.model) throw new Error('AI 未配置');
        var body = {
            model: cfg.model,
            messages: [
                { role: 'system', content: '你是短剧字幕译者。把用户给的英文台词翻成自然、口语化的简体中文。只输出译文本身，不要引号、不要解释、不要标注。' },
                { role: 'user', content: String(text || '') }
            ],
            stream: false,
            temperature: 0.3
        };
        var j = await postJson(endpoint(cfg.base), {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + cfg.key,
            'Accept': 'application/json'
        }, JSON.stringify(body), 60000);
        var c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        var out = String(c || '').trim().replace(/^["'“”]|["'“”]$/g, '');
        if (!out) throw new Error('AI 没返回译文');
        return out;
    }

    // 批量翻译：一次把多条台词发过去，省请求数（前两集几十条也不至于太慢）
    async function translateBatch(texts, forceAI) {
        var arr0 = (texts || []).map(function (x) { return String(x || ''); });
        var local = forceAI ? null : window.__vhLocalTr;
        if (local && typeof local.translate === 'function' && arr0.length) {
            try {
                var to = /[\u4e00-\u9fff]/.test(arr0.join('')) && !/[A-Za-z]{3,}/.test(arr0[0]) ? 'en' : 'zh';
                var outL = await local.translate(arr0, to);
                if (Array.isArray(outL) && outL.length === arr0.length) return outL;
            } catch (e) { /* 落到 AI */ }
        }
        var cfg = aiCfg();
        if (!cfg.base || !cfg.key || !cfg.model) throw new Error('AI 未配置');
        var arr = (texts || []).map(function (x) { return String(x || ''); });
        if (!arr.length) return [];
        var body = {
            model: cfg.model,
            messages: [
                { role: 'system', content: '你是短剧字幕译者。用户会给你一个 JSON 字符串数组，每项是一句英文台词。'
                    + '请逐条翻成自然、口语化的简体中文，返回**同长度的 JSON 字符串数组**，顺序一致。'
                    + '不要输出解释、不要 Markdown，只输出数组。' },
                { role: 'user', content: JSON.stringify(arr) }
            ],
            stream: false,
            temperature: 0.3
        };
        var j = await postJson(endpoint(cfg.base), {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + cfg.key,
            'Accept': 'application/json'
        }, JSON.stringify(body), 180000);
        var c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        var s = String(c || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
        var i = s.indexOf('['), k = s.lastIndexOf(']');
        if (i < 0 || k <= i) throw new Error('批量翻译返回不是数组');
        var out = JSON.parse(s.slice(i, k + 1));
        if (!Array.isArray(out)) throw new Error('批量翻译返回不是数组');
        return out.map(function (x) { return String(x == null ? '' : x).trim().replace(/^["'“”]|["'“”]$/g, ''); });
    }

    // ---------- 翻译缓存（同一句第二次瞬间返回）----------
    var TR_CACHE_KEY = 'vh_tr_cache_v1';
    function trCacheGet(text, target) {
        try {
            var m = JSON.parse(localStorage.getItem(TR_CACHE_KEY) || '{}');
            var k = target + '\u0001' + text;
            return m[k] || '';
        } catch (e) { return ''; }
    }
    function trCachePut(text, target, out) {
        try {
            var m = JSON.parse(localStorage.getItem(TR_CACHE_KEY) || '{}');
            var k = target + '\u0001' + text;
            m[k] = out;
            var keys = Object.keys(m);
            if (keys.length > 600) keys.slice(0, keys.length - 600).forEach(function (x) { delete m[x]; });
            localStorage.setItem(TR_CACHE_KEY, JSON.stringify(m));
        } catch (e) {}
    }

    // ---------- 流式翻译：边出边显示，首字出来就有反馈 ----------
    function streamChat(bodyObj, onDelta) {
        return new Promise(function (resolve, reject) {
            var cfg = aiCfg();
            var u;
            try { u = new urlMod.URL(endpoint(cfg.base)); } catch (e) { reject(e); return; }
            var mod = (u.protocol === 'https:') ? https : http;
            var payload = JSON.stringify(Object.assign({}, bodyObj, { stream: true }));
            var req = mod.request({
                protocol: u.protocol, hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80),
                path: u.pathname + (u.search || ''), method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + cfg.key,
                    'Accept': 'text/event-stream',
                    'Content-Length': Buffer.byteLength(payload)
                }
            }, function (res) {
                if (res.statusCode >= 400) {
                    var errBuf = '';
                    res.on('data', function (c) { errBuf += c; });
                    res.on('end', function () { reject(new Error('HTTP ' + res.statusCode + '：' + errBuf.slice(0, 160))); });
                    return;
                }
                var out = '', buf = '';
                res.setEncoding('utf8');
                res.on('data', function (chunk) {
                    buf += chunk;
                    var lines = buf.split(/\r?\n/);
                    buf = lines.pop();
                    lines.forEach(function (line) {
                        line = line.trim();
                        if (!line || line.indexOf('data:') !== 0) return;
                        var data = line.slice(5).trim();
                        if (data === '[DONE]') return;
                        try {
                            var j = JSON.parse(data);
                            var d = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
                            if (d) { out += d; if (onDelta) onDelta(out); }
                        } catch (e) {}
                    });
                });
                res.on('end', function () {
                    var txt = String(out || '').trim().replace(/^["'“”]|["'“”]$/g, '');
                    if (!txt) reject(new Error('AI 没返回译文'));
                    else resolve(txt);
                });
            });
            req.on('error', reject);
            req.setTimeout(120000, function () { try { req.destroy(new Error('请求超时')); } catch (e) {} });
            req.write(payload);
            req.end();
        });
    }

    // 快速翻译：缓存 → 流式 AI（边出边显示）→ 抛错交给调用方兜底
    async function freeTranslateFast(text, targetName, onDelta, forceAI) {
        var src = String(text || '').trim();
        if (!src) throw new Error('内容为空');
        var hit = trCacheGet(src, targetName);
        if (hit) { if (onDelta) onDelta(hit); return hit; }

        // 本地离线模型优先（中文/英文这对最常用，0.3~1.5 秒，不联网）
        var local = forceAI ? null : window.__vhLocalTr;
        var tn = String(targetName || '');
        if (local && typeof local.translateOne === 'function' &&
            (tn === '简体中文' || tn === '中文' || tn === '英文')) {
            try {
                var to = (tn === '英文') ? 'en' : 'zh';
                var outL = await local.translateOne(src, to);
                if (outL) { trCachePut(src, targetName, outL); if (onDelta) onDelta(outL); return outL; }
            } catch (e) { /* 本地不可用 → 继续走 AI */ }
        }

        var cfg = aiCfg();
        if (!cfg.base || !cfg.key || !cfg.model) throw new Error('AI 未配置');
        // 提示词尽量短，减少首字延迟
        var body = {
            model: cfg.model,
            messages: [
                { role: 'system', content: '翻译成' + (targetName || '简体中文') + '，只输出译文。' },
                { role: 'user', content: src }
            ],
            temperature: 0,
            max_tokens: Math.min(1200, Math.max(120, src.length * 3))
        };
        var out = await streamChat(body, onDelta);
        trCachePut(src, targetName, out);
        return out;
    }

    // 通用翻译：任意语言↔任意语言（目标用中文名，如「简体中文」「英文」「日文」）
    async function freeTranslate(text, targetName) {
        var cfg = aiCfg();
        if (!cfg.base || !cfg.key || !cfg.model) throw new Error('AI 未配置');
        var src = String(text || '').trim();
        if (!src) throw new Error('内容为空');
        var body = {
            model: cfg.model,
            messages: [
                { role: 'system', content: '你是专业翻译。把用户给的文本翻译成' + (targetName || '简体中文') +
                    '。保留原有换行；如果是台词，保持口语自然。只输出译文，不要解释、不要引号、不要标注原文。' },
                { role: 'user', content: src }
            ],
            stream: false,
            temperature: 0.2
        };
        var j = await postJson(endpoint(cfg.base), {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + cfg.key,
            'Accept': 'application/json'
        }, JSON.stringify(body), 120000);
        var c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        var out = String(c || '').trim().replace(/^["'“”]|["'“”]$/g, '');
        if (!out) throw new Error('AI 没返回译文');
        return out;
    }

    function destination() {
        try {
            var config = aiCfg();
            return new URL(config.base).origin + ' · ' + config.model;
        } catch (ignore) { return ''; }
    }
    window.__vhAiName = { configured: configured, destination: destination, extract: extract, translate: translate,
                          freeTranslate: freeTranslate, freeTranslateFast: freeTranslateFast,
                          translateBatch: translateBatch,
                          _showNameOf: showNameOf, _mergeRoles: mergeRoles };
})();
