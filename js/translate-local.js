// vh-Atelier：本地离线翻译（MarianMT）客户端
// 使用随附的中英语言包。旧版本机模型仅在缺少语言包时启用。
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
            path.join(extRoot, 'runtime', 'python', 'python.exe'),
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
                child.on('error',function(){});child.unref();
                fs.closeSync(out);
            } catch (e) { return false; }
            for (var i = 0; i < 40; i++) {
                await new Promise(function (r) { setTimeout(r, 500); });
                try {
                    var h2 = await get('/health', 800);
                    if (h2 && h2.ok) return true;
                } catch (e2) {}
            }
            return false;
        })().finally(function(){starting=null;});
        return starting;
    }

    // 安装包的中英文语言包与工具栏共用。每块字幕保持行对应，空闲时释放 Python。
    function pack(pair) {
        var bases=[extRoot];
        try {
            var preferences=JSON.parse(localStorage.getItem('vh.pro.translation.paths.v1')||'{}');
            if (preferences.custom) bases.push(preferences.custom);
            if (window.VHModels && window.VHModels.destination) bases.push(window.VHModels.destination());
            if (Array.isArray(preferences.previous)) bases=bases.concat(preferences.previous.slice(0,16));
        } catch (_) {}
        for (var base of bases) {
            if (typeof base!=='string' || !path.isAbsolute(base) || /^(\\\\|\/\/)/.test(base)) continue;
            var dir=path.join(base,'models','translation',pair);
            if (fs.existsSync(path.join(dir,'model.bin')) &&
                (fs.existsSync(path.join(dir,'sentencepiece.model')) ||
                  (fs.existsSync(path.join(dir,'source.spm')) && fs.existsSync(path.join(dir,'target.spm'))))) return dir;
        }
        return '';
    }
    var worker=null, idle=null, queue=Promise.resolve(), retired=false;
    function stopWorker() {
        clearTimeout(idle);
        var old=worker;worker=null;
        if (old) {
            try {old.process.stdin.end();old.process.kill();}catch(ignore){}
            if (old.fail) old.fail();
        }
    }
    function exchange(payload) {
        return new Promise(function (resolve,reject) {
            if (retired) {reject(Error('面板已关闭'));return;}
            clearTimeout(idle);
            if (!worker) {
                var process=cp.spawn(findPython(),['-B','-I','-X','utf8','-u',path.join(extRoot,'py','dialogue_translate.py')],
                    {cwd:extRoot,windowsHide:true,stdio:['pipe','pipe','ignore']});
                var state={process:process,fail:null,accept:null,chunk:''};
                worker=state;
                function died() {
                    if(worker===state)worker=null;
                    if(state.fail)state.fail();
                }
                process.on('error',died);process.on('close',died);
                process.stdin.on('error',died);process.stdout.on('error',died);
                process.stdout.setEncoding('utf8');
                process.stdout.on('data',function(data) {
                    state.chunk+=data;
                    var end=state.chunk.indexOf('\n');
                    if (end===-1) return;
                    var raw=state.chunk.slice(0,end);
                    state.chunk=state.chunk.slice(end+1);
                    if (state.accept) state.accept(raw);
                });
            }
            var job=worker;
            var timeout=setTimeout(function(){if(job===worker)stopWorker();},120000);
            function finish() {
                clearTimeout(timeout);job.fail=job.accept=null;
                if(job===worker) idle=setTimeout(stopWorker,60000);
            }
            job.fail=function(){finish();reject(Error('本机翻译未完成，请检查语言包和运行环境'));};
            job.accept=function(raw){
                finish();
                try {
                    var result=JSON.parse(raw);
                    if(!Array.isArray(result.out)||result.out.length!==payload.lines.length)throw Error();
                    resolve(result.out);
                }catch(ignore){reject(Error('本机翻译失败，请检查中英语言包'));}
            };
            try {job.process.stdin.write(JSON.stringify(payload)+'\n','utf8');}
            catch(ignore){stopWorker();}
        });
    }
    window.addEventListener('unload',function(){retired=true;stopWorker();});
    async function translate(texts, to) {
        if (!Array.isArray(texts) || !texts.length) return [];
        var pair=to==='en'||(to==='auto'&&/[\u4e00-\u9fff]/.test(texts[0]))?'zh-en':'en-zh';
        var folder=pack(pair);
        if (folder) {
            var out=[];
            for(var pos=0;pos<texts.length;pos+=24){
                var payload={pair:pair,folder:folder,lines:texts.slice(pos,pos+24)};
                var done=queue.then(function(){return exchange(payload);});
                queue=done.catch(function(){});
                out=out.concat(await done);
            }
            return out;
        }
        if (!modelsReady()) throw Error('请先在工具栏的本机翻译中安装中英语言包');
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
    setTimeout(function () { try { if (!pack('en-zh') && modelsReady()) ensure(); } catch (e) {} }, 5000);
})();
