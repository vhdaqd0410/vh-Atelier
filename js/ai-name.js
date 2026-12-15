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
        '你是短剧剧本的角色整理助手。用户会给你一段剧本原文。',
        '任务：找出这段里出现的「有具体名字的角色」，输出 JSON 数组，元素形如 {"cn":"中文名","en":"英文名"}。',
        '规则：',
        '1) 只收有名字的角色；路人、宾客、司机、机长、士兵、店员、群演、众人、其他角色等泛称一律不收。',
        '2) 中文剧本：cn 填中文名，en 留空；若原文同时给出英文名（如「艾娃 Ava」），两个都填。',
        '3) 英文剧本：en 填英文名（保持原文写法），cn 留空；若原文给了中文译名，两个都填。',
        '4) 不要输出解释、不要 Markdown 代码块，只输出 JSON 数组本身。',
        '5) 数组里不要重复。'
    ].join('\n');

    function parseJsonArray(text) {
        var s = String(text || '').trim();
        s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
        var i = s.indexOf('['), j = s.lastIndexOf(']');
        if (i < 0 || j <= i) return null;
        try { return JSON.parse(s.slice(i, j + 1)); } catch (e) { return null; }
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
        var arr = parseJsonArray(content);
        if (!arr) throw new Error('AI 返回不是 JSON 数组：' + String(content || '').slice(0, 120));
        return arr;
    }

    function mergeRoles(all) {
        var map = {}, order = [];
        all.forEach(function (r) {
            if (!r) return;
            var cn = String(r.cn || r['中文名'] || '').trim();
            var en = String(r.en || r['英文名'] || '').trim();
            if (!cn && !en) return;
            var key = (en ? en.toUpperCase() : cn);
            if (!map[key]) { map[key] = { cn: cn, en: en }; order.push(key); return; }
            if (!map[key].cn && cn) map[key].cn = cn;
            if (!map[key].en && en) map[key].en = en;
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
        var lines = ['序号,中文名,英文名'];
        roles.forEach(function (r, i) {
            var cn = r.cn || '', en = r.en || '';
            if (!en && cn && !/[\u4e00-\u9fff]/.test(cn)) { en = cn; cn = ''; }
            lines.push([i + 1, cn, en].map(function (x) { return /[,"\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; }).join(','));
        });
        fs.writeFileSync(file, '\ufeff' + lines.join('\r\n'), 'utf8');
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
            var all = [];
            for (var i = 0; i < chunks.length; i++) {
                if (onProgress) onProgress(i, chunks.length);
                var arr = await extractOnce(chunks[i], cfg);
                all = all.concat(arr);
            }
            var roles = mergeRoles(all);
            if (!roles.length) throw new Error('AI 没识别出角色');
            var show = showNameOf(docxPath);
            var dir = deliveryDir(show);
            var file = writeCsv(roles, show, dir);
            done(null, { roles: roles, outDir: dir, files: [file], count: roles.length, chunks: chunks.length, show: show });
        } catch (e) {
            done(e);
        }
    }

    window.__vhAiName = { configured: configured, extract: extract, _showNameOf: showNameOf, _mergeRoles: mergeRoles };
})();
