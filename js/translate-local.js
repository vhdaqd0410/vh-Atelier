// vh-Atelier：本地离线翻译（MarianMT）客户端
// 起一个常驻小服务（py/translate_server.py，Python310 带 torch/transformers），
// 翻译先查本地缓存 → 本地模型 → 失败再退回 AI。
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

    var PORT = 17895;
    var MODEL_DIR = path.join(extRoot, 'collect', 'translate_models');
    var SERVER = path.join(extRoot, 'py', 'translate_server.py');
    var LOG = path.join(extRoot, 'collect', 'translate_server.log');
    var starting = null;

    function pythonCandidates() {
        return [
            'C:\\Users\\Admin\\AppData\\Local\\Programs\\Python\\Python310\\python.exe',
            path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Python', 'Python310', 'python.exe'),
            path.join(extRoot, 'runtime', 'python.exe'),
            'python'
        ];
    }

    function findPython() {
        var list = pythonCandidates();
        for (var i = 0; i < list.length; i++) {
            try {
                if (list[i] === 'python' || fs.existsSync(list[i])) return list[i];
            } catch (e) {}
        }
        return 'python';
    }

    function get(pathname, timeoutMs) {
        return new Promise(function (resolve, reject) {
            var req = http.request({ host: '127.0.0.1', port: PORT, path: pathname, method: 'GET' }, function (res) {
                var b = '';
                res.setEncoding('utf8');
                res.on('data', function (c) { b += c; });
                res.on('end', function () {
                    try { resolve(JSON.parse(b)); } catch (e) { reject(new Error('bad json')); }
                });
            });
            req.on('error', reject);
            req.setTimeout(timeoutMs || 1500, function () { try { req.destroy(new Error('timeout')); } catch (e) {} });
            req.end();
        });
    }

    function postJson(pathname, obj, timeoutMs) {
        return new Promise(function (resolve, reject) {
            var body = JSON.stringify(obj);
            var req = http.request({
                host: '127.0.0.1', port: PORT, path: pathname, method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
            }, function (res) {
                var b = '';
                res.setEncoding('utf8');
                res.on('data', function (c) { b += c; });
                res.on('end', function () {
                    try { resolve(JSON.parse(b)); } catch (e) { reject(new Error('bad json')); }
                });
            });
            req.on('error', reject);
            req.setTimeout(timeoutMs || 60000, function () { try { req.destroy(new Error('timeout')); } catch (e) {} });
            req.write(body);
            req.end();
        });
    }

    function modelsReady() {
        try {
            var en = path.join(MODEL_DIR, 'opus-mt-en-zh');
            var zh = path.join(MODEL_DIR, 'opus-mt-zh-en');
            return fs.existsSync(en) && fs.existsSync(zh) &&
                fs.existsSync(path.join(en, 'config.json')) && fs.existsSync(path.join(zh, 'config.json'));
        } catch (e) { return false; }
    }

    function ensure() {
        if (starting) return starting;
        starting = (async function () {
            try {
                var h = await get('/health', 700);
                if (h && h.ok) return true;
            } catch (e) {}
            if (!modelsReady()) return false;
            var py = findPython();
            try {
                var out = fs.openSync(LOG, 'a');
                var child = cp.spawn(py, [SERVER, '--models', MODEL_DIR, '--port', String(PORT)], {
                    cwd: extRoot, detached: true, stdio: ['ignore', out, out], windowsHide: true
                });
                child.unref();
            } catch (e) { return false; }
            for (var i = 0; i < 40; i++) {
                await new Promise(function (r) { setTimeout(r, 500); });
                try {
                    var h2 = await get('/health', 800);
                    if (h2 && h2.ok) return true;
                } catch (e2) {}
            }
            return false;
        })();
        return starting;
    }

    async function translate(texts, to) {
        var ok = await ensure();
        if (!ok) throw new Error('本地翻译服务未就绪（模型可能没下载完）');
        var r = await postJson('/translate', { texts: texts, to: to }, 120000);
        if (!r || !r.ok) throw new Error((r && r.error) || '本地翻译失败');
        return r.out;
    }

    // to: 'zh' | 'en' | 'auto'
    async function translateOne(text, to) {
        var arr = await translate([text], to || 'auto');
        return arr[0] || '';
    }

    window.__vhLocalTr = { ensure: ensure, translate: translate, translateOne: translateOne,
                           modelsReady: modelsReady, port: PORT, modelDir: MODEL_DIR };

    // 面板加载后空闲时把服务拉起来（模型按需加载，首次翻某方向会慢一点）
    setTimeout(function () { try { if (modelsReady()) ensure(); } catch (e) {} }, 5000);
})();
