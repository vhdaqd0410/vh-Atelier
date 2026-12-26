/**
 * vh-Atelier · 剧本模块
 * 由 progress.js 拆分而来：剧本阅读 / 书签 / 剧本库首页 / 阅读器
 *
 * 对外接口：window.__vhScript
 * 外部依赖：window.__vhProgress.setStatus(text)  写状态栏文字
 */
(function () {
    var fs = require('fs');
    var path = require('path');
    var os = require('os');
    var child_process = require('child_process');

    // 从其它面板打开新剧本时，也要解绑上一份剧本的事件。
    var disposeReader = null, parseGeneration = 0, parsingPath = '';

    // 插件根目录（js/ 的上一级），供定位 py/ 等资源
    var extRoot = (function () {
        try {
            if (typeof __dirname !== 'undefined') {
                var d = __dirname;
                return path.basename(d).toLowerCase() === 'js' ? path.dirname(d) : d;
            }
        } catch (e) {}
        return '';
    })();

    // 写状态栏（由 progress.js 暴露）
    function setStatus(msg) {
        try {
            var p = window.__vhProgress;
            if (p && p.setStatus) p.setStatus(msg);
        } catch (e) {}
    }

    // 转义（progress.js 里没有就用内置小函数）
    function escHtml(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    // ==================== 剧本阅读（本地项目找 docx → 内嵌阅读） ====================
    var SCRIPT_ROOT = 'F:/001AI漫剧';  // 本地项目盘根目录（固定）

    // 从项目名提取用于匹配目录的特征：去掉序号前缀，保留下划线分隔的核心段
    function normName(n) {
        return String(n || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();
    }

    // 在本地项目盘里找匹配的目录
    function findLocalProjectDir(projectName) {
        try {
            if (!fs.existsSync(SCRIPT_ROOT)) return null;
            var name = normName(projectName);
            var dirs = fs.readdirSync(SCRIPT_ROOT);
            // 候选匹配键：全名、去掉前导序号、取《》内剧名、下划线末段
            var candidates = [];
            candidates.push(name);
            var m0 = name.match(/^\d+[-_\s]*/);
            if (m0) candidates.push(name.slice(m0[0].length));
            var m1 = name.match(/《([^》]+)》/);
            if (m1) candidates.push(m1[1]);
            var segs = name.split('_');
            if (segs.length > 1) candidates.push(segs[segs.length - 1].trim());
            if (segs.length > 1) candidates.push(segs.slice(1).join('_'));
            var m2 = name.match(/\((.*)\)/);
            if (m2) candidates.push(m2[1]);

            // 去掉候选里的空格小写化，做包含匹配
            function squash(s) { return s.toLowerCase().replace(/\s+/g, ''); }
            var sqName = squash(name);
            var best = null, bestScore = 0;
            dirs.forEach(function (d) {
                if (d.charAt(0) === '.') return;
                var sqDir = squash(d);
                // 目录名包含项目全名（squash 后）得分最高
                var score = 0;
                if (sqDir === sqName) score = 100;
                else if (sqDir.indexOf(sqName) >= 0) score = 80;
                else if (sqName.indexOf(sqDir) >= 0) score = 60;
                else {
                    // 试各候选键包含
                    for (var ci = 0; ci < candidates.length; ci++) {
                        var c = squash(candidates[ci]);
                        if (c.length >= 2 && sqDir.indexOf(c) >= 0) { score = Math.max(score, 70 - ci); }
                    }
                }
                if (score > bestScore) { bestScore = score; best = d; }
            });
            return best ? path.join(SCRIPT_ROOT, best) : null;
        } catch (e) { return null; }
    }

    // 在项目目录递归找剧本 docx/pdf（过滤 ~$ 临时文件；优先「剧本/脚本」目录）
    function findScriptDocxList(projDir) {
        var found = [];
        var limit = 400;  // 防失控
        function walk(dir, depth) {
            if (depth > 5) return;
            try {
                var entries = fs.readdirSync(dir);
                entries.forEach(function (en) {
                    if (limit-- <= 0) return;
                    if (en.charAt(0) === '.') return;
                    // 跳过 Word 临时锁文件（~$开头）
                    if (en.charAt(0) === '~' && en.charAt(1) === '$') return;
                    var full = path.join(dir, en);
                    var st = null;
                    try { st = fs.statSync(full); } catch (e) { return; }
                    if (st.isDirectory()) {
                        walk(full, depth + 1);
                    } else {
                        var low = en.toLowerCase();
                        if (low.endsWith('.docx') || low.endsWith('.docm') || low.endsWith('.pdf')) {
                            found.push(full);
                        }
                    }
                });
            } catch (e) {}
        }
        var scriptDirs = [];
        // 先找「剧本/脚本」目录
        ['剧本', '脚本', 'Script'].forEach(function (k) {
            var p = path.join(projDir, k);
            if (fs.existsSync(p)) scriptDirs.push(p);
        });
        if (scriptDirs.length > 0) {
            scriptDirs.forEach(function (p) { walk(p, 1); });
        }
        if (found.length === 0) walk(projDir, 0);
        // 去重
        var uniq = [];
        found.forEach(function (f) { if (uniq.indexOf(f) < 0) uniq.push(f); });
        return uniq;
    }

    function findPython() {
        var c = [
            path.join(extRoot, 'runtime', 'python.exe'),
            path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Python', 'Python310', 'python.exe'),
            path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Python', 'Python313', 'python.exe')
        ];
        for (var i = 0; i < c.length; i++) {
            if (fs.existsSync(c[i])) return c[i];
        }
        return 'python';
    }

    // 主入口：项目卡片点「剧本」→ 定位目录 → 找 docx（可能多个）→ 选择后打开阅读浮层
    // ==================== 剧本书签（固定剧本：手动选的记住，多剧本可固定） ====================
    var SCRIPT_MARKS_KEY = 'vh_script_marks';
    // { 项目名: [剧本绝对路径, ...] }  跨会话持久
    function loadScriptMarks() {
        try {
            var raw = localStorage.getItem(SCRIPT_MARKS_KEY);
            if (raw) {
                var o = JSON.parse(raw);
                if (o && typeof o === 'object') return o;
            }
        } catch (e) {}
        return {};
    }
    function saveScriptMarks(marks) {
        try { localStorage.setItem(SCRIPT_MARKS_KEY, JSON.stringify(marks)); } catch (e) {}
    }
    // 取某项目固定的剧本列表
    function getProjectMarks(projectName) {
        var marks = loadScriptMarks();
        var key = normName(projectName);
        var arr = marks[key] || [];
        // 过滤不存在的路径
        return arr.filter(function (p) { try { return fs.existsSync(p); } catch (e) { return false; } });
    }
    // 给项目添加/移除固定剧本
    function addProjectMark(projectName, docxPath) {
        var marks = loadScriptMarks();
        var key = normName(projectName);
        var arr = marks[key] || [];
        if (arr.indexOf(docxPath) < 0) {
            arr.push(docxPath);
            marks[key] = arr;
            saveScriptMarks(marks);
        }
    }
    function removeProjectMark(projectName, docxPath) {
        var marks = loadScriptMarks();
        var key = normName(projectName);
        marks[key] = (marks[key] || []).filter(function (p) { return p !== docxPath; });
        if (marks[key].length === 0) delete marks[key];
        saveScriptMarks(marks);
    }

    // 打开某项目的剧本
    function openScriptForProject(projectName) {
        var fixed = getProjectMarks(projectName);
        var projDir = findLocalProjectDir(projectName);
        var auto = [];
        if (projDir) auto = findScriptDocxList(projDir);
        // 合并候选：固定优先，再加检测到的（去重）；最终只有一份就直接打开
        var cands = fixed.slice();
        auto.forEach(function (p) { if (cands.indexOf(p) < 0) cands.push(p); });
        if (cands.length === 0) {
            // 没找到剧本（或项目目录对不上）→ 手动选择
            showScriptMsg('没找到「' + projectName + '」的剧本。\n\n可手动选择剧本文件并固定，下次点开直接可用。',
                [{ text: '📂 手动选择剧本文件', primary: true, onClick: function () { browseScriptFile(projectName, true); } }]);
        } else if (cands.length === 1) {
            // 只有一份 → 直接打开
            loadScriptDocx(cands[0], projectName);
        } else {
            // 多份（固定多份或中英并存）→ 弹面板选
            showScriptPanel(projectName, fixed, auto, projDir);
        }
    }

    // 剧本面板：固定列表（常驻）+ 自动检测 + 添加按钮
    function showScriptPanel(projectName, fixed, auto, projDir) {
        var modal = document.createElement('div');
        modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.65);z-index:998;display:flex;align-items:center;justify-content:center;';
        var box = document.createElement('div');
        box.style.cssText = 'background:#1e1e1e;border:1px solid #444;border-radius:8px;padding:16px;max-width:560px;width:92%;box-sizing:border-box;max-height:80%;overflow-y:auto;';
        var title = document.createElement('div');
        title.style.cssText = 'font-size:13px;font-weight:600;color:#eee;margin-bottom:4px;';
        title.textContent = '📖 ' + projectName;
        box.appendChild(title);
        var sub = document.createElement('div');
        sub.style.cssText = 'font-size:11px;color:#9a9a9a;margin-bottom:10px;';
        sub.textContent = (projDir ? projDir : '未匹配到本地目录') + (fixed.length ? ' · 已固定 ' + fixed.length + ' 份' : '');
        box.appendChild(sub);

        function itemRow(p, isFixed) {
            var row = document.createElement('div');
            row.style.cssText = 'display:flex;align-items:center;gap:8px;background:#242424;border:1px solid #333;border-radius:6px;padding:7px 10px;margin-bottom:6px;';
            var nm = document.createElement('span');
            nm.style.cssText = 'flex:1;font-size:12px;color:#ddd;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer;';
            nm.textContent = path.basename(p);
            nm.title = p;
            nm.addEventListener('click', function () {
                if (modal.parentNode) modal.parentNode.removeChild(modal);
                loadScriptDocx(p, projectName);
            });
            row.appendChild(nm);
            if (isFixed) {
                var pin = document.createElement('span');
                pin.textContent = '📌 固定';
                pin.style.cssText = 'font-size:10px;color:#7fb3d9;flex:0 0 auto;';
                row.appendChild(pin);
                var rm = document.createElement('button');
                rm.textContent = '移除';
                rm.style.cssText = 'flex:0 0 auto;background:#3a1f1f;color:#ff9a9a;border:none;border-radius:4px;padding:2px 8px;cursor:pointer;font-size:11px;';
                rm.addEventListener('click', function () {
                    removeProjectMark(projectName, p);
                    // 刷新面板
                    var f2 = getProjectMarks(projectName);
                    var a2 = projDir ? findScriptDocxList(projDir) : [];
                    if (modal.parentNode) modal.parentNode.removeChild(modal);
                    if (f2.length > 0 || a2.length > 0) showScriptPanel(projectName, f2, a2, projDir);
                    else showScriptMsg('已移除。项目没有固定的剧本了。', [{ text: '📂 手动选择剧本文件', primary: true, onClick: function () { browseScriptFile(projectName, true); } }]);
                });
                row.appendChild(rm);
            } else {
                var pinBtn = document.createElement('button');
                pinBtn.textContent = '📌 固定';
                pinBtn.style.cssText = 'flex:0 0 auto;background:#1e3a5b;color:#6db3ff;border:none;border-radius:4px;padding:2px 8px;cursor:pointer;font-size:11px;';
                pinBtn.addEventListener('click', function () {
                    addProjectMark(projectName, p);
                    var f3 = getProjectMarks(projectName);
                    var a3 = projDir ? findScriptDocxList(projDir) : [];
                    if (modal.parentNode) modal.parentNode.removeChild(modal);
                    showScriptPanel(projectName, f3, a3, projDir);
                });
                row.appendChild(pinBtn);
            }
            return row;
        }

        // 固定列表
        if (fixed.length > 0) {
            var fh = document.createElement('div');
            fh.style.cssText = 'font-size:11px;color:#7fb3d9;font-weight:600;margin:4px 0 6px;';
            fh.textContent = '已固定（点击打开）';
            box.appendChild(fh);
            fixed.forEach(function (p) { box.appendChild(itemRow(p, true)); });
        }
        // 自动检测但未固定的
        var autoNew = auto.filter(function (p) { return fixed.indexOf(p) < 0; });
        if (autoNew.length > 0) {
            var ah = document.createElement('div');
            ah.style.cssText = 'font-size:11px;color:#9a9a9a;font-weight:600;margin:8px 0 6px;';
            ah.textContent = '在项目里检测到的（可固定）';
            box.appendChild(ah);
            autoNew.forEach(function (p) { box.appendChild(itemRow(p, false)); });
        }
        // 底部按钮：添加文件 / 关闭
        var rowBtn = document.createElement('div');
        rowBtn.style.cssText = 'display:flex;gap:8px;margin-top:10px;justify-content:flex-end;';
        var addB = document.createElement('button');
        addB.textContent = '📂 添加剧本文件…';
        addB.style.cssText = 'background:var(--accent,#537d96);color:#fff;border:none;border-radius:4px;padding:6px 14px;cursor:pointer;font-size:12px;';
        addB.addEventListener('click', function () {
            if (modal.parentNode) modal.parentNode.removeChild(modal);
            browseScriptFile(projectName, true);
        });
        rowBtn.appendChild(addB);
        var ok = document.createElement('button');
        ok.textContent = '关闭';
        ok.style.cssText = 'background:#3a3a3a;color:#ccc;border:none;border-radius:4px;padding:6px 14px;cursor:pointer;font-size:12px;';
        ok.addEventListener('click', function () { if (modal.parentNode) modal.parentNode.removeChild(modal); });
        rowBtn.appendChild(ok);
        box.appendChild(rowBtn);
        modal.appendChild(box);
        document.body.appendChild(modal);
    }

    // 手动选剧本 docx（addToMark=true 时固定）
    function browseScriptFile(projectName, addToMark) {
        var result;
        try {
            result = window.cep.fs.showOpenDialogEx(false, false, '选择剧本 docx / docm / pdf', '', ['docx','docm','pdf'], '', '选择');
        } catch (e) {
            showScriptMsg('打开文件选择失败: ' + e.message);
            return;
        }
        var p = result && result.data && result.data[0];
        if (p) {
            if (addToMark) addProjectMark(projectName || '', p);
            loadScriptDocx(p, projectName || '');
        }
    }

    // 解析指定剧本文件（docx/pdf）并打开阅读浮层
    // restoreEp: 可选，打开后定位到第几集（用于自动续读）
    async function loadScriptDocx(docx, projectName, restoreEp, restoreLine) {
        if (parsingPath === docx) return;
        var ticket = ++parseGeneration;
        var host = document.getElementById('panel-script');
        var startedInReader = host.style.display !== 'none';
        setStatus('解析剧本：' + path.basename(docx) + '…');
        var py = findPython();
        var scriptPath = path.join(extRoot, 'py', 'docx_read.py');
        if (!fs.existsSync(scriptPath)) {
            showScriptMsg('找不到 py/docx_read.py');
            return;
        }
        try {
            parsingPath = docx;
            var hint = document.createElement('div');
            hint.className = 'scr-loading';
            hint.textContent = '正在读取 ' + path.basename(docx) + '…';
            host.appendChild(hint);
            var r = await new Promise(function (done) {
                child_process.execFile(py, ['-B', '-X', 'utf8', scriptPath, '--file', docx],
                  { windowsHide: true, encoding: 'utf8', timeout: 90000, maxBuffer: 64 * 1024 * 1024 },
                  function (err, stdout, stderr) { done({stdout: stdout, stderr: stderr || (err && err.message)}); });
            });
            if (ticket !== parseGeneration) return;
            if (host.style.display === 'none' && (restoreEp !== undefined || startedInReader)) return;
            var data = null;
            var out = (r.stdout || '').trim();
            function tryParse(s) {
                try { return JSON.parse(s); } catch (e) { return null; }
            }
            data = tryParse(out);
            if (!data) {
                // PyMuPDF 可能把 deprecation warning 打到 stdout 污染 JSON；从第一个 { 起截取再试
                var brace = out.indexOf('{');
                if (brace > 0) data = tryParse(out.slice(brace));
            }
            if (!data) {
                data = tryParse((r.stderr || '').trim());
                if (!data) {
                    var sb = (r.stderr || '');
                    var sbBrace = sb.indexOf('{');
                    if (sbBrace > 0) data = tryParse(sb.slice(sbBrace));
                }
            }
            if (!data || !data.ok) {
                if (!host.querySelector('#scriptReaderBox,#scriptHomeBox')) showScriptHome();
                var msg = ((data && data.error) || (r.stderr || '').slice(0, 300) || '未知错误');
                var low = docx.toLowerCase();
                if (low.endsWith('.pdf')) {
                    msg += '\n\n（PDF 剧本需为文字版；若是扫描图片版 PDF 暂不支持）';
                }
                showScriptMsg('解析剧本失败：' + msg + '\n\n文件：' + docx);
                return;
            }
            if (data.warning) {
                try {
                    if (window.__vhLog && window.__vhLog.warn) window.__vhLog.warn('[script] ' + data.warning);
                } catch (_e) {}
            }
            openScriptReader(data, docx, projectName, restoreEp, restoreLine);
            setStatus('已打开剧本 · '+path.basename(docx));
        } catch (e) {
            showScriptMsg('调用解析器失败：' + e.message);
        } finally {
            if (hint) hint.remove();
            if (ticket === parseGeneration) parsingPath = '';
        }
    }

    // 简易消息弹层（支持附加按钮）
    function showScriptMsg(text, buttons) {
        var modal = document.createElement('div');
        modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:998;display:flex;align-items:center;justify-content:center;';
        var box = document.createElement('div');
        box.style.cssText = 'background:#1e1e1e;border:1px solid #444;border-radius:8px;padding:18px;max-width:520px;width:90%;box-sizing:border-box;font-size:12px;color:#ddd;line-height:1.7;white-space:pre-wrap;word-break:break-word;';
        box.textContent = text;
        var row = document.createElement('div');
        row.style.cssText = 'margin-top:14px;display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;';
        // 附加按钮
        (buttons || []).forEach(function (b) {
            var btn = document.createElement('button');
            btn.textContent = b.text;
            btn.style.cssText = b.primary ? 'background:var(--accent,#537d96);color:#fff;border:none;border-radius:4px;padding:6px 14px;cursor:pointer;font-size:12px;' : 'background:#3a3a3a;color:#ccc;border:none;border-radius:4px;padding:6px 12px;cursor:pointer;font-size:12px;';
            btn.addEventListener('click', function () {
                if (modal.parentNode) modal.parentNode.removeChild(modal);
                if (b.onClick) b.onClick();
            });
            row.appendChild(btn);
        });
        var ok = document.createElement('button');
        ok.textContent = '知道了';
        ok.style.cssText = 'background:#3a3a3a;color:#ccc;border:none;border-radius:4px;padding:6px 16px;cursor:pointer;font-size:12px;';
        ok.addEventListener('click', function () { if (modal.parentNode) modal.parentNode.removeChild(modal); });
        row.appendChild(ok);
        box.appendChild(row);
        modal.appendChild(box);
        document.body.appendChild(modal);
    }

    // ==================== 剧本库首页（常驻入口：手动开 / 最近 / 固定） ====================
    var SCRIPT_RECENT_KEY = 'vh_script_recent';   // [{ path, name, project, t }] 最近阅读（新的在前）
    var SCRIPT_HOME_SHOWN = false;

    function loadRecentScripts() {
        try {
            var raw = localStorage.getItem(SCRIPT_RECENT_KEY);
            if (raw) {
                var arr = JSON.parse(raw);
                if (Array.isArray(arr)) return arr;
            }
        } catch (e) {}
        return [];
    }
    function saveRecentScripts(arr) {
        try { localStorage.setItem(SCRIPT_RECENT_KEY, JSON.stringify(arr)); } catch (e) {}
    }
    // 打开剧本时记录最近（去重，最多 30 条）
    function pushRecentScript(docxPath, projectName) {
        try {
            var arr = loadRecentScripts();
            arr = arr.filter(function (r) { return r.path !== docxPath; });
            arr.unshift({ path: docxPath, name: path.basename(docxPath), project: projectName || '', t: Date.now() });
            if (arr.length > 30) arr = arr.slice(0, 30);
            saveRecentScripts(arr);
        } catch (e) {}
    }
    // 汇总所有项目下固定的剧本：返回 [{ path, name, project }]
    function collectAllFixedScripts() {
        var marks = loadScriptMarks();
        var out = [];
        Object.keys(marks).forEach(function (proj) {
            (marks[proj] || []).forEach(function (p) {
                try { if (fs.existsSync(p)) out.push({ path: p, name: path.basename(p), project: proj }); } catch (e) {}
            });
        });
        return out;
    }

    // 在读状态：记住上次读的剧本 + 集（点「剧本」组时自动续读；关闭剧本时清除）
    var SCRIPT_READING_KEY = 'vh_script_reading';  // { path, ep }  ep: null=全部 / 数字=第几集
    function saveReading(path, ep, line) {
        try { localStorage.setItem(SCRIPT_READING_KEY, JSON.stringify({ path: path, ep: ep, line: line })); } catch (e) {}
    }
    function clearReading() {
        try { localStorage.removeItem(SCRIPT_READING_KEY); } catch (e) {}
    }
    function loadReading() {
        try {
            var raw = localStorage.getItem(SCRIPT_READING_KEY);
            if (raw) {
                var o = JSON.parse(raw);
                if (o && o.path) return o;
            }
        } catch (e) {}
        return null;
    }

    // 剧本库首页：手动打开按钮 + 最近阅读 + 已固定剧本
    function showScriptHome() {
        var hostPanel = document.getElementById('panel-script');
        if (!hostPanel) return;
        if (disposeReader) disposeReader();
        hostPanel.innerHTML = '';
        var box = document.createElement('div');
        box.id = 'scriptHomeBox';
        box.style.cssText = 'flex:1;height:auto;display:flex;flex-direction:column;overflow:hidden;background:var(--panel,#181818);border-radius:8px;border:1px solid #3a3a3a;padding:14px 16px;overflow-y:auto;';

        // 标题
        var h = document.createElement('div');
        h.style.cssText = 'font-size:14px;font-weight:600;color:#e8e8e8;margin-bottom:4px;';
        h.textContent = '📖 剧本库';
        box.appendChild(h);
        var sub = document.createElement('div');
        sub.style.cssText = 'font-size:11px;color:var(--muted);margin-bottom:14px;';
        sub.textContent = '不依赖视频工作台项目，直接打开本地剧本阅读';
        box.appendChild(sub);

        // 手动打开按钮
        var openBtn = document.createElement('button');
        openBtn.textContent = '📂  打开剧本文件…';
        openBtn.style.cssText = 'display:block;flex:0 0 auto;width:100%;padding:12px;font-size:13px;font-weight:600;background:var(--accent,#537d96);color:#fff;border:none;border-radius:8px;cursor:pointer;margin-bottom:14px;';
        openBtn.addEventListener('click', function () { browseScriptFile('', false); });
        box.appendChild(openBtn);

        // 段标题工具
        function secTitle(txt, hint) {
            var t = document.createElement('div');
            t.style.cssText = 'font-size:11px;color:#9fb3c8;font-weight:600;margin:6px 0 6px;display:flex;align-items:center;gap:8px;';
            var sp = document.createElement('span');
            sp.textContent = txt;
            t.appendChild(sp);
            if (hint) {
                var hs = document.createElement('span');
                hs.textContent = hint;
                hs.style.cssText = 'color:var(--muted);font-weight:400;font-size:10px;';
                t.appendChild(hs);
            }
            return t;
        }
        function itemRow(p, metaRight) {
            var row = document.createElement('div');
            row.style.cssText = 'display:flex;align-items:center;gap:8px;background:#242424;border:1px solid #333;border-radius:6px;padding:7px 10px;margin-bottom:6px;cursor:pointer;';
            row.addEventListener('click', function () { loadScriptDocx(p, ''); });
            var ic = document.createElement('span');
            ic.textContent = '📄';
            row.appendChild(ic);
            var nm = document.createElement('span');
            nm.style.cssText = 'flex:1;font-size:12px;color:#ddd;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
            nm.textContent = path.basename(p);
            nm.title = p;
            row.appendChild(nm);
            if (metaRight) {
                var mt = document.createElement('span');
                mt.style.cssText = 'flex:0 0 auto;font-size:10px;color:var(--muted);';
                mt.textContent = metaRight;
                row.appendChild(mt);
            }
            return row;
        }

        // 最近阅读
        var recents = loadRecentScripts().filter(function (r) {
            try { return fs.existsSync(r.path); } catch (e) { return false; }
        });
        if (recents.length > 0) {
            box.appendChild(secTitle('最近阅读', '点开即读'));
            recents.slice(0, 10).forEach(function (r) {
                var when = '';
                try {
                    var d = new Date(r.t);
                    var now = new Date();
                    var sameDay = d.toDateString() === now.toDateString();
                    when = sameDay ? '今天 ' + (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes()
                        : (d.getMonth() + 1) + '/' + d.getDate();
                } catch (e) {}
                var meta = r.project ? (r.project + ' · ' + when) : when;
                box.appendChild(itemRow(r.path, meta));
            });
        }

        // 已固定（跨项目汇总）
        var fixed = collectAllFixedScripts();
        if (fixed.length > 0) {
            box.appendChild(secTitle('已固定', '点开即读'));
            fixed.forEach(function (f) {
                box.appendChild(itemRow(f.path, f.project));
            });
        }

        if (recents.length === 0 && fixed.length === 0) {
            var tip = document.createElement('div');
            tip.style.cssText = 'padding:18px;text-align:center;font-size:12px;color:var(--muted);background:#202020;border:1px dashed #3a3a3a;border-radius:8px;line-height:1.8;';
            tip.innerHTML = '还没有剧本记录。<br>点上方「📂 打开剧本文件…」选一个 docx / docm / pdf 开始，<br>或从视频工作台项目卡片里点「剧本」打开。<br><br>打开过的会自动出现在「最近阅读」，方便下次直接点。';
            box.appendChild(tip);
        }

        hostPanel.appendChild(box);
    }

    // 暴露给 main.js：切到剧本组且面板为空时，渲染首页（若有在读剧本则自动续开）
    var openingBoundScript = false;
    window.__atShowScriptHome = function () {
        if (openingBoundScript) return;
        var hostPanel = document.getElementById('panel-script');
        if (!hostPanel) return;
        var hasReader = hostPanel.querySelector('#scriptReaderBox');
        var hasHome = hostPanel.querySelector('#scriptHomeBox');
        if (hasReader) return;  // 阅读器还在，不打扰
        if (hasHome) { showScriptHome(); return; }  // 已显示首页则刷新最近/固定
        // 面板空：优先自动续读上次打开的剧本
        var reading = loadReading();
        if (reading && reading.path) {
            if (parsingPath) return;
            var latest = parseGeneration;
            fs.access(reading.path, function (err) {
                if (latest !== parseGeneration || hostPanel.style.display === 'none') return;
                if (!err) loadScriptDocx(reading.path, '', reading.ep, reading.line);
                else showScriptHome();
            });
            return;
        }
        showScriptHome();
    };

    // 剧本阅读浮层：左集数列表 + 右内容 + 搜索（集号跳转/关键词高亮）+ 翻译/复制
    // restoreEp: 打开后定位到的集（可为 null=全部）
    function openScriptReader(data, docxPath, projectName, restoreEp, restoreLine) {
        // 剧本阅读作为独立面板（panel-script + 顶部「剧本」组），不遮挡其它板块
        var hostPanel = document.getElementById('panel-script');
        if (!hostPanel) return;
        if (disposeReader) disposeReader();
        // 记录最近阅读（跨项目，供剧本库首页）
        if (docxPath) pushRecentScript(docxPath, projectName);
        // 记为「在读」：点剧本组自动续读；关闭时清除
        saveReading(docxPath, restoreEp != null ? restoreEp : null, restoreLine);
        hostPanel.innerHTML = '';
        var box = document.createElement('div');
        box.id = 'scriptReaderBox';
        box.style.cssText = 'flex:1;height:auto;display:flex;flex-direction:column;overflow:hidden;background:var(--panel,#181818);border-radius:8px;border:1px solid #3a3a3a;';

        // ---------- 头部 ----------
        var head = document.createElement('div');
        head.className = 'scr-reader-tools';
        head.style.cssText = 'padding:6px 12px;border-bottom:1px solid #2e2e2e;display:flex;align-items:center;gap:6px;flex-wrap:wrap;background:#222;border-radius:8px 8px 0 0;';
        var title = document.createElement('span');
        title.style.cssText = 'font-size:12.5px;font-weight:600;color:#e8e8e8;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:0 1 auto;';
        title.className='scr-doc-title';
        title.textContent = [projectName,docxPath && path.basename(docxPath)].filter(Boolean).join(' · ') || '剧本';
        title.title = docxPath;
        head.appendChild(title);
        // 搜索框
        var searchInp = document.createElement('input');
        searchInp.type = 'text';
        searchInp.placeholder = '输入集号或关键词';
        searchInp.setAttribute('aria-label', '查找剧本或跳转集数');
        searchInp.title = '输入 3 或第3集跳转 · Enter 下一处 · Shift+Enter 上一处 · Esc 清空';
        searchInp.style.cssText = 'flex:1;min-width:150px;background:#242424;color:#ddd;border:1px solid #444;border-radius:4px;padding:5px 8px;font-size:12px;';
        head.appendChild(searchInp);
        var searchState = document.createElement('span');
        searchState.setAttribute('role', 'status');
        searchState.style.cssText = 'font-size:11px;color:#c9a86a;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
        head.appendChild(searchState);
        // 命中定位：上一条 / 下一条 / 只看命中
        var hitPrev = document.createElement('button');
        hitPrev.textContent = '↑';
        hitPrev.title = '上一处（Shift+Enter）';
        hitPrev.style.cssText = 'background:#2a2a2a;color:#c9a86a;border:1px solid #4a4a2a;border-radius:4px;padding:3px 8px;cursor:pointer;font-size:12px;display:none;';
        head.appendChild(hitPrev);
        var hitNext = document.createElement('button');
        hitNext.textContent = '↓';
        hitNext.title = '下一处（Enter）';
        hitNext.style.cssText = hitPrev.style.cssText;
        head.appendChild(hitNext);
        var onlyHitBtn = document.createElement('button');
        onlyHitBtn.textContent = '只看命中';
        onlyHitBtn.title = '切换：只列出命中行 / 保留原文并定位';
        onlyHitBtn.style.cssText = 'background:#2a2a2a;color:#888;border:1px solid #444;border-radius:4px;padding:3px 8px;cursor:pointer;font-size:12px;display:none;';
        head.appendChild(onlyHitBtn);
        // 翻译
        var transBtn = document.createElement('button');
        transBtn.textContent = '翻译台词';
        transBtn.className = 'scr-translate';
        transBtn.style.cssText = 'background:#1e3a2a;color:#7fd68b;border:1px solid #2a5a3a;border-radius:4px;padding:3px 10px;cursor:pointer;font-size:12px;';
        head.appendChild(transBtn);
        var transState = document.createElement('span');
        transState.style.cssText = 'font-size:11px;color:#888;';
        head.appendChild(transState);
        // 清除本剧本的翻译缓存（连本地缓存文件一起删，下次需要就重新翻）
        var clearTransBtn = document.createElement('button');
        clearTransBtn.textContent = '清除翻译';
        clearTransBtn.title = '清除这个剧本的本地翻译缓存（点两次确认）';
        clearTransBtn.style.cssText = 'background:#3a2626;color:#e08a8a;border:1px solid #5a2a2a;border-radius:4px;padding:3px 8px;cursor:pointer;font-size:12px;';
        clearTransBtn.className='scr-drop';
        head.appendChild(clearTransBtn);
        // 提取人名条：从当前剧本里抽角色 + 称号，产出 csv/txt/xlsx
        var nameBtn = document.createElement('button');
        nameBtn.textContent = '提取人名条';
        nameBtn.className='scr-names';
        nameBtn.title = '从这份剧本提取角色，生成「序号/中文名/英文名」的 CSV，放到桌面「短剧剧本交付\\<剧名>\\」';
        nameBtn.style.cssText = 'background:#2a3a5d;color:#9db9ff;border:1px solid #3a5d8a;border-radius:4px;padding:3px 8px;cursor:pointer;font-size:12px;';
        head.appendChild(nameBtn);
        // 进度条：翻译/AI 提取时显示，比一行小字更容易看见
        var progWrap = document.createElement('div');
        progWrap.style.cssText = 'display:none;height:4px;background:#2a2a2a;margin:6px 0 0;border-radius:2px;overflow:hidden;';
        var progFill = document.createElement('div');
        progFill.style.cssText = 'height:100%;width:0;background:#537d96;transition:width .25s;';
        progWrap.appendChild(progFill);
        // 明显的进度浮层：标题 + 百分比 + 进度条 + 已用时长
        var oldBusy = document.getElementById('__scrBusy');
        if (oldBusy && oldBusy.parentNode) oldBusy.parentNode.removeChild(oldBusy);
        var busyBox = document.createElement('div');
        busyBox.id = '__scrBusy';
        busyBox.style.cssText = 'position:fixed;left:50%;top:18%;transform:translateX(-50%);z-index:99990;' +
            'width:320px;max-width:calc(100% - 24px);box-sizing:border-box;background:#161a21;border:1px solid #2f3a48;border-radius:10px;padding:14px 16px;' +
            'box-shadow:0 10px 30px rgba(0,0,0,.55);display:none;pointer-events:none;';
        var busyTitle = document.createElement('div');
        busyTitle.style.cssText = 'font-size:13px;color:#e8ecf4;font-weight:600;margin-bottom:8px;';
        var busyTrack = document.createElement('div');
        busyTrack.style.cssText = 'height:10px;background:#0f1115;border-radius:6px;overflow:hidden;border:1px solid #232a35;';
        var busyFill = document.createElement('div');
        busyFill.style.cssText = 'height:100%;width:0;background:linear-gradient(90deg,#537d96,#7fd68b);transition:width .25s;';
        var busyText = document.createElement('div');
        busyText.style.cssText = 'font-size:11px;color:#9aa4b2;margin-top:7px;line-height:1.5;';
        busyTrack.appendChild(busyFill);
        busyBox.appendChild(busyTitle); busyBox.appendChild(busyTrack); busyBox.appendChild(busyText);
        box.appendChild(busyBox);
        var busyTimer = null, busyT0 = 0, busyLabel = '', busyPct = 0;

        function busyTick() {
            if (!busyT0) return;
            var sec = Math.round((Date.now() - busyT0) / 1000);
            busyText.textContent = (busyLabel || '') + '　已用 ' + sec + ' 秒';
        }

        function busyShow(title) {
            if (title) busyTitle.textContent = title;
            if (!busyT0) { busyT0 = Date.now(); busyTimer = setInterval(busyTick, 500); }
            busyBox.style.display = '';
        }

        function busyHide() {
            busyBox.style.display = 'none';
            if (busyTimer) { clearInterval(busyTimer); busyTimer = null; }
            busyT0 = 0; busyLabel = ''; busyPct = 0;
        }

        function setProg(pct, text, title) {
            if (!hostPanel.contains(box)) return;
            if (text !== undefined && transState) transState.textContent = text;
            if (pct === null) {
                progWrap.style.display = 'none';
                progFill.style.width = '0';
                busyHide();
                return;
            }
            progWrap.style.display = '';
            progFill.style.width = Math.max(0, Math.min(100, pct)) + '%';
            busyShow(title || busyTitle.textContent || '处理中…');
            busyPct = Math.max(0, Math.min(100, pct));
            busyFill.style.width = busyPct + '%';
            busyLabel = (text !== undefined ? text : '') + '（' + Math.round(busyPct) + '%）';
            busyTick();
        }
        var mailBtn = document.createElement('button');
        var scriptTarget = '';
        function translationTarget() {
            var provider = window.__vhAiName;
            if (!provider || !provider.configured || !provider.configured() || !provider.destination) return '';
            return provider.destination();
        }
        function useScriptAI() {
            if (scriptTarget && scriptTarget !== translationTarget()) {
                scriptTarget = '';
                mailBtn.textContent = '本机翻译';
                if (window.__copyFlash) window.__copyFlash('AI 配置已变更，已切回本机翻译');
            }
            return !!scriptTarget;
        }
        mailBtn.textContent = '本机翻译';
        mailBtn.className = 'scr-mail';
        mailBtn.title = '选择翻译通道，默认只用本机语言包';
        mailBtn.style.cssText = 'background:#2a2a2a;color:#c9a86a;border:1px solid #4a4a2a;border-radius:4px;padding:3px 8px;cursor:pointer;font-size:12px;';
        head.appendChild(mailBtn);
        // 换一个剧本：回剧本库首页（不关闭面板）
        var switchBtn = document.createElement('button');
        switchBtn.textContent = '换剧本';
        switchBtn.title = '回到剧本库，换一个剧本';
        switchBtn.style.cssText = 'background:#1e3a2a;color:#7fd68b;border:1px solid #2a5a3a;border-radius:4px;padding:3px 10px;cursor:pointer;font-size:12px;flex:0 0 auto;';
        switchBtn.addEventListener('click', function () {
            closeReader();
            if (window.__atSwitchToScript) { try { window.__atSwitchToScript(); } catch (e) {} }
        });
        head.appendChild(switchBtn);
        var close = document.createElement('button');
        close.textContent = '关闭剧本';
        close.className='scr-close';
        close.title = '关闭剧本阅读，返回剧本库';
        close.style.cssText = 'background:#4a2a2a;color:#ff9a9a;border:none;border-radius:4px;padding:4px 10px;cursor:pointer;font-size:12px;flex:0 0 auto;';
        head.appendChild(close);
        box.appendChild(head);
        box.appendChild(progWrap);

        // ---------- 主体：左列表 + 右内容 ----------
        var main = document.createElement('div');
        main.style.cssText = 'flex:1;display:flex;overflow:hidden;min-height:0;';
        // 左栏：集数列表
        var sidebar = document.createElement('div');
        sidebar.className='scr-chapters';
        sidebar.style.cssText = 'position:relative;flex:0 0 22%;min-width:80px;max-width:150px;border-right:1px solid #2a2a2a;overflow-y:auto;background:#141414;padding:6px 0;';
        main.appendChild(sidebar);
        // 右栏：内容
        var body = document.createElement('div');
        body.className='scr-pages';
        body.style.cssText = 'flex:1;overflow-y:auto;padding:12px 18px 40px;font-size:13.5px;line-height:1.8;color:#ddd;word-break:break-word;';
        main.appendChild(body);
        box.appendChild(main);
        hostPanel.appendChild(box);
        // 显示「剧本」组并切换过去
        if (window.__atShowScriptGroup) {
            try { window.__atShowScriptGroup(); } catch (e) {}
        }

        // ---------- 状态 ----------
        var eps = data.episodes || [];
        // 恢复上次阅读的集：restoreEp 存在且在该剧本集数内才定位；否则 null=全部
        var curEp = null;
        if (restoreEp != null && eps.indexOf(restoreEp) >= 0) curEp = restoreEp;
        var curEpKey = curEp != null ? String(curEp) : 'all';
        var translating = false;
        var translationsDirty = false;  // 后台翻译完成，但该集的正文还没刷新
        var transMap = {};           // 批量翻译缓存：'__'+epkey -> {台词行:译文}
        var lineTransMap = {};       // 单句翻译缓存
        // 每份剧本单独持有缓存路径，避免切换后旧的翻译回调写入新剧本。
        var __transCacheFile = null;
        var __curScriptPath = null;
        var __transDebug = [];
        // 加载本剧本的翻译缓存：上次翻译过的，这次打开直接可用，不用再翻一遍
        loadTransCache(docxPath);
        try {
            var _nEp = Object.keys(transMap).filter(function (k) { return k.indexOf('__') === 0; }).length;
            var _nLn = Object.keys(lineTransMap).length;
            if (_nEp || _nLn) transState.textContent = '（缓存 ' + _nEp + ' 集 / ' + _nLn + ' 句）';
        } catch (e) {}
        // 打开剧本默认补翻前两集（有缓存就跳过，没英文台词就跳过）
        var autoTimer = setTimeout(function () { try { autoTranslateFirstTwo(); } catch (e) {} }, 900);

    // ---------- 翻译缓存持久化 ----------
    // 按剧本文件路径分文件存，避免 localStorage 5MB 限制。

    function __tlog(msg) {
        try {
            __transDebug.push(msg);
            if (__transDebug.length > 50) __transDebug.shift();
            if (window.console && console.log) console.log('[trans] ' + msg);
        } catch (e) {}
    }

    // 生成缓存路径。不用 require('crypto')：CEP 环境不一定拿得到，
    // 一抛错就会被上层 catch 吞掉，表现为「永远不落盘」。
    function transCachePathFor(srcPath) {
        var s = String(srcPath || 'unknown');
        var h1 = 5381, h2 = 0;
        for (var i = 0; i < s.length; i++) {
            var c = s.charCodeAt(i);
            h1 = ((h1 << 5) + h1 + c) | 0;
            h2 = (c + (h2 << 6) + (h2 << 16) - h2) | 0;
        }
        var key = 'k' + (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
        var dir = path.join(extRoot, 'collect', 'trans_cache');
        return { dir: dir, file: path.join(dir, key + '.json') };
    }

    function loadTransCache(srcPath) {
        try {
            __curScriptPath = srcPath || null;
            var info = transCachePathFor(srcPath);
            __transCacheFile = info.file;
            __tlog('加载 ' + info.file);
            if (!fs.existsSync(info.file)) {
                __tlog('缓存文件不存在（首次翻译）');
                return;
            }
            var raw = fs.readFileSync(info.file, 'utf8');
            var obj = JSON.parse(raw);
            var nk = 0;
            if (obj && obj.batch) {
                Object.keys(obj.batch).forEach(function (k) { transMap[k] = obj.batch[k]; nk++; });
            }
            if (obj && obj.line) {
                Object.keys(obj.line).forEach(function (k) { lineTransMap[k] = obj.line[k]; nk++; });
            }
            __tlog('已加载 ' + nk + ' 个集数缓存');
        } catch (e) {
            __tlog('加载失败: ' + (e && e.message));
        }
    }

    function saveTransCache() {
        try {
            if (!__transCacheFile) {
                if (!__curScriptPath) { __tlog('保存跳过：无剧本路径'); return; }
                __transCacheFile = transCachePathFor(__curScriptPath).file;
            }
            var dir = path.dirname(__transCacheFile);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            var out = { batch: transMap, line: lineTransMap, savedAt: Date.now() };
            var txt = JSON.stringify(out);
            fs.writeFileSync(__transCacheFile, txt, 'utf8');
            __tlog('已保存 ' + (txt.length / 1024).toFixed(1) + ' KB → ' + __transCacheFile);
        } catch (e) {
            __tlog('保存失败: ' + (e && e.message));
        }
    }

    // 供排查：控制台执行 __vhTransDebug 可看最近记录
    try { window.__vhTransDebug = __transDebug; } catch (e) {}

        var searchKeyword = '';      // 关键词搜索（非集号时）
        var searchHits = [];         // 当前命中的 <mark> 元素列表
        var hitIdx = -1;             // 当前定位到第几个命中（0 基）
        var onlyHits = false;        // false=保留全文并定位到第一个命中；true=只列出命中行
        var pendingScrollEp = null;  // 渲染后需要滚动到的集（选集/跳集时置位）
        var viewEp = null;           // 当前视口顶部所在的集（随右栏滚动变化，驱动左栏高亮）
        var epMarks = [];            // [[集号, 标题元素], ...] 渲染后缓存，供滚动同步快速取用
        var epMarksDirty = true;

        function epLines(ep) {
            return (data.lines || []).filter(function (x) { return ep ? x.episode === ep : true; });
        }
        function extractEnglish(line) {
            var t = line || '';
            var m = t.match(/^[^:：]*[:：]\s*(.*)$/);
            if (m) t = m[1];
            t = t.replace(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+/g, ' ').replace(/\s+/g, ' ').trim();
            return t;
        }
        function isEnglish(s) { return /[A-Za-z]{3,}/.test(s); }
        // 每次打开剧本重新选择通道。仅用户明确选定的服务可以收到台词。
        function translateLine(text, cb) {
            var ai = window.__vhAiName;
            if (useScriptAI() && ai && typeof ai.translate === 'function') {
                ai.translate(text).then(function (zh) {
                    cb(null, zh);
                }).catch(function () {
                    localTranslate(text, cb);
                });
                return;
            }
            localTranslate(text, cb);
        }

        function localTranslate(text, cb, to) {
            var local = window.__vhLocalTr;
            if (!local || !local.translateOne) { cb(Error('本机翻译模块未加载')); return; }
            local.translateOne(text, to || 'zh').then(function (out) { cb(null, out); }, cb);
        }

        // ---------- 左栏集数列表（全量渲染下：点击 = 滚动定位 + 高亮）----------
        // 左栏项按集号存起来，右栏滚动时只切样式不重建 DOM（避免闪烁与开销）
        var sidebarMap = {};   // 'all' 或 String(ep) -> element
        var SIDE_NORMAL = 'padding:5px 12px;font-size:12px;color:#aaa;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-left:2px solid transparent;';
        var SIDE_ACTIVE = 'padding:5px 12px;font-size:12px;color:#8fc0e8;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-left:2px solid #537d96;background:#22303c;';

        // 高亮指定集（并保证它在左栏可视区内）
        function updateSidebarActive(ep) {
            var key = (ep != null ? String(ep) : 'all');
            Object.keys(sidebarMap).forEach(function (k) {
                var el2 = sidebarMap[k];
                if (!el2 || !el2.parentNode) return;
                el2.style.cssText = (k === key) ? SIDE_ACTIVE : SIDE_NORMAL;
            });
            var cur = sidebarMap[key];
            if (!cur) return;
            // 左栏自身滚动，让高亮项居中可见
            try {
                var top = cur.offsetTop;
                var h = cur.offsetHeight || 24;
                var viewTop = sidebar.scrollTop;
                var viewBottom = viewTop + sidebar.clientHeight;
                if (top < viewTop + 4 || top + h > viewBottom - 4) {
                    sidebar.scrollTop = Math.max(0, top - sidebar.clientHeight / 2 + h / 2);
                }
            } catch (e) {}
        }

        function renderSidebar() {
            sidebar.innerHTML = '';
            sidebarMap = {};
            function addItem(label, ep) {
                var it = document.createElement('div');
                var isActive = (viewEp != null) ? (ep === viewEp) : (curEp === ep);
                it.style.cssText = isActive ? SIDE_ACTIVE : SIDE_NORMAL;
                it.textContent = label;
                sidebarMap[ep != null ? String(ep) : 'all'] = it;
                it.addEventListener('click', function () {
                    searchInp.value = '';
                    jumpToEpisode(ep);
                });
                sidebar.appendChild(it);
            }
            addItem('📄 全部', null);
            eps.forEach(function (e) { addItem('第 ' + e + ' 集', e); });
            // 渲染完把高亮项滚到左栏可视区（点开续读时直接定位）
            var key = (viewEp != null) ? String(viewEp) : ((curEp != null) ? String(curEp) : 'all');
            var act = sidebarMap[key];
            if (act) {
                try {
                    var top = act.offsetTop, h = act.offsetHeight || 24;
                    if (top < sidebar.scrollTop || top + h > sidebar.scrollTop + sidebar.clientHeight) {
                        sidebar.scrollTop = Math.max(0, top - sidebar.clientHeight / 2 + h / 2);
                    }
                } catch (e2) {}
            }
        }

        // ---------- 台词渲染 ----------
        function cachedTranslation(text, ep) {
            var batch = transMap['__' + (ep != null ? String(ep) : curEpKey)];
            return lineTransMap[text] || (batch && batch[text]) || '';
        }
        function renderDialogue(text, ep) {
            var m = text.match(/^([^:：]{1,50}?)[：:]\s*(.*)$/);
            if (!m) return '<div class="scr-dlg">' + escHtml(text) + '</div>';
            var rolePart = m[1], speech = m[2];
            var zhCount = (speech.match(/[\u4e00-\u9fff]/g) || []).length;
            var enCount = (speech.match(/[A-Za-z]/g) || []).length;
            var isZhMain = zhCount > enCount && zhCount > 2;
            var roleHtml = escHtml(rolePart);
            roleHtml = roleHtml.replace(/([（(][^）)]*[）)])/g, '<span style="color:#9a8a8a;font-weight:400;">$1</span>');
            var speechHtml;
            if (isZhMain) {
                speechHtml = escHtml(speech).replace(/([（(][^）)]*[）)])/g, '<span style="color:#9a8a8a;font-size:12px;">$1</span>');
            } else {
                speechHtml = escHtml(speech).replace(/([\u4e00-\u9fff]+)/g, '<span style="color:#9a9a9a;font-size:12px;">$1</span>');
            }
            var spColor = isZhMain ? '#e3ebf6' : '#d9e8fa';
            var cachedZh = cachedTranslation(text, ep);
            var zhHtml = cachedZh ? '<div class="scr-zh">' + escHtml(cachedZh) + '</div>' : '';
            var en = extractEnglish(text);
            return '<div class="scr-dlg" data-role="' + escHtml(rolePart) + '" data-speech="' + escHtml(speech) + '">'
                + '<span class="scr-role" style="color:#ffb347;font-weight:700;">' + roleHtml + '</span>'
                + '<span style="color:#8a7a6a;"> : </span>'
                + '<span class="scr-sp" style="color:' + spColor + ';">' + speechHtml + '</span>'
                + '<span class="scr-copy" data-copy="' + escHtml(speech) + '" title="复制台词（也可直接选中文字）">⧉</span>'
                + '<span class="scr-trn" data-line="' + escHtml(text) + '" data-en="' + escHtml(en) + '" title="翻译本句">译</span>'
                + zhHtml + '</div>';
        }

        // 渲染右栏（全量渲染所有集：选集只做滚动定位，上下滚可连续阅读相邻集）
        function render() {
            translationsDirty = false;
            anchor=null;clearTimeout(readingTimer);
            var lines = data.lines || [];
            var filteredEpisodes = searchKeyword && onlyHits ? [] : null;
            var html = '';
            epMarks = [];   // [集号, 元素] 缓存，避免滚动时反复查询 DOM
            for (var li = 0; li < lines.length; li++) {
                if (!searchKeyword && lines.length > 250 && li % 40 === 0) {
                    if (li) html += '</div>';
                    html += '<div class="scr-block">';
                }
                var x = lines[li];
                var t = x.text || '';
                var tp = x.type || 'plain';
                // 关键词：默认保留全文（看得到上下文），切到「只看命中」时才过滤
                if (searchKeyword && onlyHits && t.toLowerCase().indexOf(searchKeyword) < 0) {
                    if (tp !== 'dialogue' || String(cachedTranslation(t, x.episode)).toLowerCase().indexOf(searchKeyword) < 0) continue;
                }
                if (filteredEpisodes) filteredEpisodes.push(x.episode);
                // 台词含角色、括注等格式，统一在 applyHighlight 处理，无需重复转义/高亮。
                var disp = tp === 'dialogue' ? '' : hlOnPlain(t);
                if (tp === 'ep_title') {
                    html += '<div class="scr-ept" data-ep="' + (x.episode != null ? x.episode : '') + '" data-raw="' + escHtml(t) + '">' + disp + '</div>';
                    epMarks.push(x.episode);
                } else if (tp === 'scene') {
                    html += '<div class="scr-scene" data-raw="' + escHtml(t) + '">🎬 ' + disp + '</div>';
                } else if (tp === 'cast') {
                    html += '<div class="scr-cast" data-raw="' + escHtml(t) + '">' + disp + '</div>';
                } else if (tp === 'action') {
                    html += '<div class="scr-action" data-raw="' + escHtml(t) + '">' + disp + '</div>';
                } else if (tp === 'caption') {
                    html += '<div class="scr-caption" data-raw="' + escHtml(t) + '">' + disp + '</div>';
                } else if (tp === 'dialogue') {
                    html += renderDialogue(t, x.episode);
                } else {
                    html += '<div class="scr-plain" data-raw="' + escHtml(t) + '">' + disp + '</div>';
                }
            }
            var emptyHtml = '<div style="color:#888;padding:30px;text-align:center;">' +
                (searchKeyword ? (onlyHits ? '没有匹配「' + escHtml(searchKeyword) + '」的内容' : '剧本暂无内容')
                               : '剧本暂无内容') + '</div>';
            if (!searchKeyword && lines.length > 250) html += '</div>';
            body.innerHTML = html || emptyHtml;
            // 只看命中时集标题常被过滤掉，每条命中行保留自身的集号。
            if (filteredEpisodes) filteredEpisodes.forEach(function (ep, i) {
                if (ep != null) body.children[i].setAttribute('data-ep', ep);
            });
            epMarksDirty = true;
            applyHighlight();
            refreshHitUI();
            // 选集模式：渲染后滚动到目标集（仅当没有在定位搜索命中时）
            if (pendingScrollEp != null && !searchKeyword) {
                scrollToEp(pendingScrollEp);
                if (viewEp !== pendingScrollEp) { viewEp = pendingScrollEp; updateSidebarActive(viewEp); }
                pendingScrollEp = null;
            } else {
                // 普通重渲染：按当前滚动位置回填左栏高亮
                onBodyScroll();
            }
        }

        // 正文已包含全部集数，只有退出关键词模式或补入新译文时才需要重绘。
        function jumpToEpisode(ep) {
            var hadHighlights = !!searchKeyword;
            searchKeyword = '';
            viewEp = curEp = ep;
            curEpKey = ep == null ? 'all' : String(ep);
            if (hadHighlights || translationsDirty) render();
            else updateHitUI();
            if (ep == null) body.scrollTop = 0;
            else scrollToEp(ep);
            updateSidebarActive(ep);
            saveReading(docxPath, ep);
            notePosition();
        }

        // 滚动到指定集的标题行（顶部对齐）
        function scrollToEp(ep) {
            if (ep == null) return;
            var node = body.querySelector('.scr-ept[data-ep="' + ep + '"]');
            if (!node) return;
            try {
                var bodyRect = body.getBoundingClientRect();
                if (node.parentNode.classList.contains('scr-block')) node.parentNode.style.contentVisibility = 'visible';
                var elRect = node.getBoundingClientRect();
                body.scrollTop += (elRect.top - bodyRect.top) - 6;
                if (node.parentNode.classList.contains('scr-block')) requestAnimationFrame(function () { node.parentNode.style.contentVisibility = ''; });
            } catch (e) {}
        }

        // 集标题缓存：每次 render 后标记失效，首次滚动时惰性重建
        function buildEpMarks() {
            if (!epMarksDirty) return;
            epMarks = [];
            var nodes = body.querySelectorAll('.scr-ept[data-ep]');
            for (var i = 0; i < nodes.length; i++) {
                var v = nodes[i].getAttribute('data-ep');
                if (v === '' || v == null) continue;
                epMarks.push([v, nodes[i]]);
            }
            epMarksDirty = false;
        }

        // 右栏滚动 → 算出当前视口顶部对应的集，同步左栏高亮 + 左栏自动滚动
        // 记住顶端正在读的行。窗口缩放、侧栏展开或换行后，用原行重新计算滚动位置。
        var anchor=null, readerObserver=null, readingTimer=0;
        function firstInView(parent,y) {
            var nodes=parent.children, lo=0, hi=nodes.length;
            while (lo<hi) {
                var mid=(lo+hi)>>>1;
                if (nodes[mid].getBoundingClientRect().bottom<y) lo=mid+1;
                else hi=mid;
            }
            return lo;
        }
        function notePosition() {
            if (!body.clientWidth || !body.children.length || searchKeyword) return;
            var edge=body.getBoundingClientRect().top;
            var index=firstInView(body,edge+8), row=body.children[index];
            if (row && row.classList.contains('scr-block')) {
                var child=firstInView(row,edge+8);
                index=index*40+child;
                row=row.children[child];
            }
            if (!row || !data.lines[index]) return;
            anchor={node:row,index:index,offset:row.getBoundingClientRect().top-edge,width:body.clientWidth};
            clearTimeout(readingTimer);
            readingTimer=setTimeout(function () {
                if (!anchor || !box.isConnected || searchKeyword || curEp==null) return;
                var line=data.lines[anchor.index];
                if (line && line.episode===curEp) saveReading(docxPath,curEp,anchor.index);
            },240);
        }
        function adjustReading() {
            if (!body.clientWidth || searchKeyword || !anchor || !body.contains(anchor.node)) return;
            if (anchor.width===body.clientWidth) return;
            var delta=anchor.node.getBoundingClientRect().top-body.getBoundingClientRect().top-anchor.offset;
            anchor.width=body.clientWidth;
            if (Math.abs(delta)>0.6) body.scrollTop+=delta;
        }
        function restorePosition(index) {
            if (!Number.isInteger(index) || index<0 || !data.lines[index] || data.lines[index].episode!==curEp) return;
            var row=body.children[index];
            if (body.firstElementChild && body.firstElementChild.classList.contains('scr-block')) {
                var block=body.children[Math.floor(index/40)];
                if (!block) return;
                block.style.contentVisibility='visible';
                row=block.children[index%40];
                requestAnimationFrame(function () {block.style.contentVisibility='';});
            }
            if (row) body.scrollTop+=row.getBoundingClientRect().top-body.getBoundingClientRect().top-6;
        }
        if (window.ResizeObserver) {
            readerObserver=new ResizeObserver(adjustReading);
            readerObserver.observe(body);
        } else window.addEventListener('resize',adjustReading);

        var syncRaf = null;
        function readVisibleEp() {
            buildEpMarks();
            if (!epMarks.length) return null;
            var bodyTop = body.getBoundingClientRect().top;
            var cur = null, lo = 0, hi = epMarks.length - 1;
            while (lo <= hi) {
                var mid = (lo + hi) >>> 1;
                if (epMarks[mid][1].getBoundingClientRect().top - bodyTop <= 8) {
                    cur = epMarks[mid][0]; lo = mid + 1;
                } else hi = mid - 1;
            }
            if (cur == null) cur = epMarks[0][0];   // 还没到任何集标题，算作第一集
            return cur != null ? parseInt(cur, 10) : null;
        }
        function onBodyScroll() {
            if (syncRaf) return;
            syncRaf = (window.requestAnimationFrame || function (f) { return setTimeout(f, 16); })(function () {
                syncRaf = null;
                if (!isReaderActive() || (searchKeyword && onlyHits)) return;
                adjustReading();
                notePosition();
                var ep = readVisibleEp();
                if (ep != null && ep !== viewEp) {
                    viewEp = ep;
                    curEp = ep;                       // 滚动也算「读到这一集」，翻译/记录对齐当前视口
                    curEpKey = String(ep);
                    updateSidebarActive(ep);
                    saveReading(docxPath, ep);        // 读到哪记到哪
                }
            });
        }
        body.addEventListener('scroll', onBodyScroll);

        // 收集所有命中标记（渲染后调用，dialogue 行的高亮由 applyHighlight 补，故必须在其后）
        function collectHits() {
            searchHits = [];
            if (!searchKeyword) return;
            var all = body.querySelectorAll('mark.scr-hl');
            for (var i = 0; i < all.length; i++) searchHits.push(all[i]);
        }

        // 跳到第 idx 个命中：高亮当前项并滚动到可视区中部
        function gotoHit(idx) {
            if (searchHits.length === 0) { hitIdx = -1; updateHitUI(); return; }
            if (idx < 0) idx = searchHits.length - 1;
            if (idx >= searchHits.length) idx = 0;
            if (searchHits[hitIdx]) searchHits[hitIdx].classList.remove('scr-hl-cur');
            hitIdx = idx;
            var el = searchHits[idx];
            el.classList.add('scr-hl-cur');
            if (onlyHits) {
                var row = el.closest('[data-ep]');
                curEp = row ? parseInt(row.getAttribute('data-ep'), 10) || null : null;
                curEpKey = curEp == null ? 'all' : String(curEp);
                if (viewEp !== curEp) { viewEp = curEp; updateSidebarActive(curEp); }
            }
            try {
                var bodyRect = body.getBoundingClientRect();
                var elRect = el.getBoundingClientRect();
                body.scrollTop += (elRect.top - bodyRect.top) - body.clientHeight / 3;
            } catch (e) {}
            updateHitUI();
        }

        // 刷新命中计数与按钮显隐
        function updateHitUI() {
            var has = !!searchKeyword;
            hitPrev.style.display = has ? '' : 'none';
            hitNext.style.display = has ? '' : 'none';
            onlyHitBtn.style.display = has ? '' : 'none';
            hitPrev.disabled = hitNext.disabled = !searchHits.length;
            if (!has) { searchState.textContent = ''; return; }
            if (searchHits.length === 0) { searchState.textContent = '无命中'; return; }
            searchState.textContent = '第 ' + (hitIdx + 1) + '/' + searchHits.length + ' 处';
        }

        // 重新收集 + 定位到第一个
        function refreshHitUI() {
            if (!searchKeyword) { searchHits = []; hitIdx = -1; updateHitUI(); return; }
            collectHits();
            if (searchHits.length > 0) gotoHit(0);
            else updateHitUI();
        }
        // 纯文本关键词高亮（在转义前的原文上做，避免破坏 HTML）
        function hlOnPlain(raw) {
            var kw = searchKeyword;
            if (!kw) return escHtml(raw);
            var out = '';
            var lower = raw.toLowerCase();
            var i = 0;
            while (true) {
                var idx = lower.indexOf(kw, i);
                if (idx < 0) { out += escHtml(raw.slice(i)); break; }
                out += escHtml(raw.slice(i, idx)) + '<mark class="scr-hl">' + escHtml(raw.slice(idx, idx + kw.length)) + '</mark>';
                i = idx + kw.length;
            }
            return out;
        }
        // 渲染后把 dialogue 行内的关键词也高亮（dialogue 走了 renderDialogue 未处理搜索词，用 DOM 补）
        function applyHighlight() {
            if (!searchKeyword) return;
            var kw = searchKeyword;
            var dlgEls = body.querySelectorAll('.scr-dlg');
            for (var i = 0; i < dlgEls.length; i++) {
                var el = dlgEls[i];
                if (el.getAttribute('data-hl')) continue;
                walkHighlight(el, kw);
                el.setAttribute('data-hl', '1');
            }
        }
        function walkHighlight(el, kw) {
            // 遍历文本节点，命中包 mark
            var nodes = el.childNodes;
            var toReplace = [];
            for (var i = 0; i < nodes.length; i++) {
                var n = nodes[i];
                if (n.nodeType === 3) {
                    var txt = n.nodeValue;
                    var lower = txt.toLowerCase();
                    if (lower.indexOf(kw) >= 0) toReplace.push(n);
                } else if (n.nodeType === 1 && n.tagName !== 'MARK'
                        && !n.classList.contains('scr-copy') && !n.classList.contains('scr-trn')) {
                    walkHighlight(n, kw);
                }
            }
            toReplace.forEach(function (n) {
                var txt = n.nodeValue;
                var lower = txt.toLowerCase();
                var frag = document.createDocumentFragment();
                var i = 0;
                while (true) {
                    var idx = lower.indexOf(kw, i);
                    if (idx < 0) { frag.appendChild(document.createTextNode(txt.slice(i))); break; }
                    frag.appendChild(document.createTextNode(txt.slice(i, idx)));
                    var mk = document.createElement('mark');
                    mk.className = 'scr-hl';
                    mk.textContent = txt.slice(idx, idx + kw.length);
                    frag.appendChild(mk);
                    i = idx + kw.length;
                }
                n.parentNode.replaceChild(frag, n);
            });
        }

        // 样式
        var st = document.createElement('style');
        st.textContent = '.scr-dlg{margin:3px 0;padding:2px 4px;position:relative;} .scr-dlg:hover{background:#242020;} .scr-dlg .scr-copy,.scr-dlg .scr-trn{visibility:hidden;display:inline;color:#888;cursor:pointer;font-size:11px;padding:0 4px;margin-left:4px;border-radius:3px;vertical-align:middle;} .scr-dlg:hover .scr-copy,.scr-dlg:hover .scr-trn{visibility:visible;} .scr-dlg .scr-copy:hover{color:#ffb347;background:#2a2a2a;} .scr-dlg .scr-trn:hover{color:#7fd68b;background:#1e2a1e;} .scr-zh{margin-top:2px;padding-left:8px;border-left:2px solid #4a6b4a;color:#9fe0a8;font-size:12.5px;} .scr-ept{margin:16px 0 8px;padding:5px 12px;background:#22303c;border-left:4px solid #537d96;border-radius:3px;font-weight:700;font-size:14px;color:#8fc0e8;} .scr-scene{margin:10px 0 3px;padding:2px 8px;color:#7fb3d9;font-weight:600;font-size:12.5px;} .scr-cast{color:#999;font-size:12px;padding:1px 8px;} .scr-action{color:#9a9a9a;font-style:italic;font-size:12.5px;padding:1px 8px;border-left:2px solid #3a3a3a;margin:2px 0;} .scr-caption{color:#c9a86a;font-size:12px;padding:1px 8px;} .scr-plain{padding:1px 8px;} mark.scr-hl{background:#5a4a1e;color:#ffd76a;padding:0 1px;border-radius:2px;} mark.scr-hl-cur{background:#ffb347;color:#1a1a1a;outline:1px solid #ffd76a;}.scr-selmenu{position:fixed;z-index:10060;overflow-y:auto;background:#242428;border:1px solid #4a4a52;border-radius:7px;padding:4px;box-shadow:0 8px 24px rgba(0,0,0,.6);min-width:110px;max-width:520px;}.scr-selmenu .it{display:block;width:100%;text-align:left;background:none;border:none;color:#ddd;font-size:12px;padding:5px 8px;border-radius:4px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-family:inherit;}.scr-selmenu .it:hover{background:#3a3a44;color:#fff;}.scr-selmenu .it .k{color:#ffb347;font-weight:600;margin-right:5px;}.scr-selmenu .hd{font-size:10px;color:#8a8a95;padding:3px 8px 4px;border-bottom:1px solid #3a3a42;margin-bottom:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}.scr-selmenu .sp{height:1px;background:#3a3a42;margin:3px 0;}.scr-selmenu .it.long .t{color:#ffd0d0;}.scr-selmenu .t{color:#a9d3ff;}.scr-selmenu .subh{font-size:10.5px;color:#8a8a95;margin:0;}.scr-dlg .scr-copy{cursor:pointer;}';
        box.appendChild(st);


    // ---------- 选中即弹复制菜单（台词复制增强） ----------
    // 设计：选中剧本里的任意文字 → 在选区旁浮出菜单；
    //       菜单里既有「复制选中」，也把选段/整句按标点断好的句子列出来，点一下即复制。
    var selMenuEl = null;
    var selectionTimer = null;

    function closeSelMenu() {
        clearTimeout(selectionTimer);
        selectionTimer = null;
        if (selMenuEl && selMenuEl.parentNode) selMenuEl.parentNode.removeChild(selMenuEl);
        selMenuEl = null;
    }

    // 取当前选择所在「台词行的 speech 文本」（不含角色名），以及选中的片段
    function currentSelectionInfo() {
        var sel = window.getSelection && window.getSelection();
        if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
        if (!body.contains(sel.anchorNode) || !body.contains(sel.focusNode) || !isReaderActive()) return null;
        var txt = String(sel.toString() || '');
        if (!txt.trim()) return null;
        var node = sel.anchorNode;
        var el = node && (node.nodeType === 1 ? node : node.parentNode);
        var dlg = el && el.closest ? el.closest('.scr-dlg') : null;
        var speech = '';
        var role = '';
        if (dlg) {
            speech = dlg.getAttribute('data-speech') || '';
            role = dlg.getAttribute('data-role') || '';
            // 没有带上 data 属性（旧渲染）时，从 DOM 兜底提取
            if (!speech) {
                var sp = dlg.querySelector('.scr-sp');
                speech = sp ? String(sp.textContent || '') : '';
            }
            if (!role) {
                var rl = dlg.querySelector('.scr-role');
                role = rl ? String(rl.textContent || '') : '';
            }
        }
        return { selected: txt, speech: speech, role: role, dlg: dlg };
    }

    // 选区气泡：翻译结果
    var transBubbleEl = null;
    var selectionRequest = 0;
    function hideTransBubble() {
        selectionRequest++;
        if (transBubbleEl) transBubbleEl.style.display = 'none';
    }
    function showTransBubble(content, busy) {
        var rect = null;
        try {
            var s = window.getSelection();
            if (s && s.rangeCount) rect = s.getRangeAt(0).getBoundingClientRect();
        } catch (e) {}
        if (!transBubbleEl) {
            transBubbleEl = document.createElement('div');
            transBubbleEl.style.cssText = 'position:fixed;z-index:10070;background:#1d2320;border:1px solid #2f4a3a;border-radius:7px;padding:8px 10px;color:#cfe8d8;font-size:12.5px;line-height:1.7;max-width:520px;box-shadow:0 8px 24px rgba(0,0,0,.6);';
            var txt = document.createElement('div');
            txt.className = 'tb-text';
            txt.style.whiteSpace = 'pre-wrap';
            transBubbleEl.appendChild(txt);
            var bar = document.createElement('div');
            bar.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;margin-top:6px;';
            var cp = document.createElement('button');
            cp.textContent = '复制译文';
            cp.style.cssText = 'background:#243024;color:#9fe0a8;border:1px solid #34503a;border-radius:4px;padding:2px 8px;cursor:pointer;font-size:11px;';
            cp.addEventListener('click', function () {
                window.__copyText && window.__copyText(transBubbleEl.getAttribute('data-text') || '');
            });
            var cl = document.createElement('button');
            cl.textContent = '关闭';
            cl.style.cssText = 'background:#2a2a2a;color:#bbb;border:1px solid #444;border-radius:4px;padding:2px 8px;cursor:pointer;font-size:11px;';
            cl.addEventListener('click', hideTransBubble);
            bar.appendChild(cp);
            bar.appendChild(cl);
            transBubbleEl.appendChild(bar);
            box.appendChild(transBubbleEl);
        }
        var tEl = transBubbleEl.querySelector('.tb-text');
        if (tEl) tEl.textContent = content;
        transBubbleEl.setAttribute('data-text', busy ? '' : content);
        if (rect) {
            transBubbleEl.style.left = Math.max(8, Math.min(window.innerWidth - 540, rect.left)) + 'px';
            transBubbleEl.style.top = Math.min(window.innerHeight - 120, rect.bottom + 8) + 'px';
        }
        transBubbleEl.style.display = '';
    }

    function translateSelection(text) {
        var src = String(text || '').trim();
        if (!src) return;
        var isCn = /[\u4e00-\u9fff]/.test(src) && !/[A-Za-z]{3,}/.test(src);
        var target = isCn ? '英文' : '简体中文';
        closeSelMenu();
        var request = ++selectionRequest;
        function displayResult(result, busy) {
            if (request === selectionRequest) showTransBubble(result, busy);
        }
        displayResult('翻译中…', true);
        var ai = window.__vhAiName;
        function fallback() {
            if (request !== selectionRequest) return;
            localTranslate(src, function (err2, out2) {
                if (err2 || !out2) displayResult('翻译失败：' + ((err2 && err2.message) || '接口不可用'), false);
                else displayResult(out2, false);
            }, isCn ? 'en' : 'zh');
        }
        if (useScriptAI() && ai && typeof ai.freeTranslateFast === 'function') {
            ai.freeTranslateFast(src, target, function (partial) {
                displayResult(partial, true);   // 边出边显示
            }, true).then(function (r) {
                displayResult(r, false);
            }).catch(fallback);
        } else {
            fallback();
        }
    }

    // 只要选中了内容就给「复制 + 翻译」两个按钮（不再要求必须落在台词行）
    function buildSelMenu(info) {
        var sel = String(info.selected || '').trim();
        var wrap = document.createElement('div');
        wrap.className = 'scr-selmenu';
        wrap.style.cssText += 'display:flex;gap:6px;padding:5px 6px;min-width:0;';

        function mk(label, title) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'it';
            b.textContent = label;
            b.title = title || label;
            b.style.cssText = 'width:auto;white-space:nowrap;';
            b.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
            return b;
        }

        var copyBtn = mk('⎘ 复制', sel.length > 30 ? ('复制：' + sel.slice(0, 30) + '…') : ('复制：' + sel));
        copyBtn.style.color = '#ffd76a';
        copyBtn.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            window.__copyText && window.__copyText(sel);
            closeSelMenu();
        });

        var trBtn = mk('译 翻译', useScriptAI() ? '发送到 ' + scriptTarget : '使用本机中英语言包');
        trBtn.style.color = '#7fd68b';
        trBtn.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            translateSelection(sel);
        });

        wrap.appendChild(copyBtn);
        if (window.VHEpisode) {
            var locate = mk('定位台词','在当前序列的字幕里找这句话');
            locate.style.color = '#86ddcb';
            locate.addEventListener('click', function (ev) {
                ev.preventDefault(); ev.stopPropagation();
                closeSelMenu();
                window.VHEpisode.open(sel);
            });
            wrap.appendChild(locate);
        }
        wrap.appendChild(trBtn);
        return wrap;
    }

    // 在选区附近显示菜单
    function showSelMenu() {
        var info = currentSelectionInfo();
        if (!info) { closeSelMenu(); return; }
        closeSelMenu();
        var menu = buildSelMenu(info);
        menu.style.visibility = 'hidden';
        box.appendChild(menu);
        selMenuEl = menu;

        var sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) { closeSelMenu(); return; }
        var range = sel.getRangeAt(0);

        // 取选区最后一个矩形：多行选中时它是「最后一行的右侧」，
        // 按钮就该贴在这里（紧挨选中文字的右端，一下就能点到）。
        var rects = range.getClientRects();
        var r = (rects && rects.length) ? rects[rects.length - 1] : range.getBoundingClientRect();
        if (!r || (!r.width && !r.height)) r = range.getBoundingClientRect();

        var W = window.innerWidth, H = window.innerHeight;
        var mw = menu.offsetWidth || 62;
        var mh = menu.offsetHeight || 22;
        var GAP = 4;   // 与文字的间距，紧贴但留一点空气

        // 默认：选区右端外侧，垂直居中于该行
        var x = r.right + GAP;
        var y = r.top + (r.height - mh) / 2;

        // 右边放不下 → 放到选区左端外侧
        if (x + mw > W - 6) {
            x = r.left - mw - GAP;
        }
        // 左边也放不下（选区几乎占满一行）→ 退回右端并夹到视口内
        if (x < 6) {
            x = Math.min(W - mw - 6, Math.max(6, r.right + GAP));
        }
        // 垂直夹取
        if (y < 4) y = 4;
        if (y + mh > H - 4) y = H - mh - 4;

        menu.style.left = Math.round(x) + 'px';
        menu.style.top = Math.round(y) + 'px';
        menu.style.visibility = 'visible';
    }

    // 绑定：鼠标抬起 / 双击后若存在选区即弹菜单；点别处或按 Esc 关闭
    // 双击台词行 → 直接复制该行台词（不经菜单，最快路径）
    function bindDblCopy() {
        body.addEventListener('dblclick', function (e) {
            var el2 = e.target;
            var dlg = el2 && el2.closest ? el2.closest('.scr-dlg') : null;
            if (!dlg) return;
            // 双击在复制/翻译按钮上时不接管
            if (el2.closest && (el2.closest('.scr-copy') || el2.closest('.scr-trn'))) return;
            var speech = String(dlg.getAttribute('data-speech') || '');
            if (!speech) {
                var sp = dlg.querySelector('.scr-sp');
                speech = sp ? String(sp.textContent || '') : '';
            }
            if (!speech.trim()) return;
            e.preventDefault();
            closeSelMenu();
            window.__copyText && window.__copyText(speech.trim());
        });
    }

    function outsideMenu(e) {
        if (!selMenuEl || !selMenuEl.contains(e.target)) closeSelMenu();
    }

    function bindSelMenu() {
        bindDblCopy();
        body.addEventListener('mouseup', function () {
            selectionTimer = setTimeout(showSelMenu, 0);
        });
        document.addEventListener('mousedown', outsideMenu);
        window.addEventListener('scroll', closeSelMenu, true);
    }

        // 事件委托：复制 + 单句翻译
        bindSelMenu();

        body.addEventListener('click', function (e) {
            var copy = e.target.closest ? e.target.closest('.scr-copy') : null;
            if (copy && copy.getAttribute('data-copy')) window.__copyText(copy.getAttribute('data-copy'));
            var trn = e.target.closest ? e.target.closest('.scr-trn') : null;
            if (!trn) return;
            var line = trn.getAttribute('data-line');
            var en = trn.getAttribute('data-en') || '';
            var dlg = trn.closest('.scr-dlg');
            if (!dlg || !line) return;
            if (lineTransMap[line]) { ensureZh(dlg, lineTransMap[line]); return; }
            if (!en || !isEnglish(en)) { trn.textContent = '本句非英文'; return; }
            trn.textContent = '译中…';
            translateLine(en, function (err, zh) {
                if (err || !zh) { trn.textContent = '译'; window.__copyFlash && window.__copyFlash((err && err.message) || '翻译失败'); return; }
                lineTransMap[line] = zh;
                saveTransCache();     // 单句翻译也落盘，关掉再开还在
                translationsDirty = true;  // 其它集的相同台词也应在跳集时显示新译文
                trn.textContent = '译';
                ensureZh(dlg, zh);
            });
        });
        function ensureZh(dlg, zh) {
            if (!zh) return;
            var olds = dlg.querySelectorAll('.scr-zh');
            for (var oi = 0; oi < olds.length; oi++) olds[oi].parentNode.removeChild(olds[oi]);
            var d = document.createElement('div');
            d.className = 'scr-zh';
            d.textContent = zh;
            dlg.appendChild(d);
        }

        // 命中导航：上一条 / 下一条 / 只看命中
        hitPrev.addEventListener('click', function () { gotoHit(hitIdx - 1); });
        hitNext.addEventListener('click', function () { gotoHit(hitIdx + 1); });
        onlyHitBtn.addEventListener('click', function () {
            onlyHits = !onlyHits;
            onlyHitBtn.textContent = onlyHits ? '保留原文' : '只看命中';
            onlyHitBtn.style.color = onlyHits ? '#c9a86a' : '#888';
            onlyHitBtn.style.borderColor = onlyHits ? '#4a4a2a' : '#444';
            render();
        });

        // 搜索框：纯数字与“第 X 集”共用跳转逻辑，无对应集时按原文检索。
        var composing = false;
        function searchScript() {
            var v = searchInp.value.trim();
            var epM = v.match(/^(?:(\d+)|第\s*(\d+)\s*集)$/);
            if (epM) {
                var n = parseInt(epM[1] || epM[2], 10);
                if (eps.indexOf(n) >= 0) {
                    jumpToEpisode(n);
                    searchState.textContent = '已跳至第 ' + n + ' 集';
                    return;
                }
            }
            if (searchKeyword === v.toLowerCase()) {
                if (!v) updateHitUI();
                return;
            }
            searchKeyword = v.toLowerCase();
            curEp = viewEp = null;
            curEpKey = 'all';
            render();
        }
        // 输入法组词期间不重绘长剧本，也不把确认候选的回车当作下一处。
        searchInp.addEventListener('compositionstart', function () { composing = true; });
        searchInp.addEventListener('compositionend', function () { composing = false; searchScript(); });
        searchInp.addEventListener('input', function (e) {
            if (!composing && !e.isComposing) searchScript();
        });
        searchInp.addEventListener('keydown', function (e) {
            if (composing || e.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter' && searchHits.length) {
                e.preventDefault();
                e.stopPropagation();
                gotoHit(hitIdx + (e.shiftKey ? -1 : 1));
            } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                if (!searchInp.value) { searchInp.blur(); return; }
                searchInp.value = '';
                searchScript();
            }
        });

        // 整集翻译
        function collectTargets(ep) {
            var targets = [];
            epLines(ep).forEach(function (x) {
                if (x.type !== 'dialogue') return;
                var en = extractEnglish(x.text);
                if (en && isEnglish(en)) targets.push(x.text);
            });
            return targets;
        }

        function translateEpisode(ep, onDone, label, localOnly) {
            var key = ep ? String(ep) : 'all';
            if (transMap['__' + key]) { if (onDone) onDone(0); return; }
            var targets = collectTargets(ep);
            if (!targets.length) { if (onDone) onDone(0); return; }
            translating = true;
            transBtn.disabled = true;
            var results = {}, okCount = 0;
            var ai = window.__vhAiName;
            var useAI = !localOnly && useScriptAI() && ai && typeof ai.translateBatch === 'function';

            function finish() {
                translating = false;
                transBtn.disabled = false;
                if (!okCount) {
                    setProg(null, useAI ? '翻译失败，请检查 AI 助手及本机语言包' : '请在工具栏检查本机中英语言包后重试');
                    if (onDone) onDone(-1);
                    return;
                }
                transMap['__' + key] = results;
                translationsDirty = true;
                saveTransCache();
                if (String(curEp || 'all') === key) { curEpKey = key; render(); }
                if (onDone) onDone(okCount);
            }

            var local = window.__vhLocalTr;
            if (useAI || (local && local.translate)) {
                var BATCH = 12, idx = 0;
                (function nextBatch() {
                    if (idx >= targets.length) { finish(); return; }
                    var slice = targets.slice(idx, idx + BATCH);
                    var texts = slice.map(function (x) { return extractEnglish(x); });
                    setProg(3 + (idx / targets.length) * 92, (label || '翻译') + ' ' + Math.min(idx + BATCH, targets.length) + '/' + targets.length, '剧本翻译');
                    if (!hostPanel.contains(box)) return;
                    useAI = useAI && useScriptAI();
                    var request = useAI ? ai.translateBatch(texts, true) :
                        (local ? local.translate(texts, 'zh') : Promise.reject(Error('本机翻译模块未加载')));
                    request.then(function (arr) {
                        if (!arr || arr.length !== slice.length || arr.some(function (t) { return !String(t || '').trim(); })) {
                            throw Error('译文不完整');
                        }
                        for (var k = 0; k < slice.length; k++) {
                            var zh = arr[k] || '';
                            results[slice[k]] = zh;
                            if (zh) okCount++;
                        }
                        idx += BATCH;
                        setTimeout(nextBatch, 120);
                    }).catch(function () {
                        // 本机未就绪时立即停止，避免逐句重试及缓存空译文。
                        if (!useAI) { okCount = 0; finish(); return; }
                        var k2 = 0;
                        (function one() {
                            if (k2 >= slice.length) { idx += BATCH; setTimeout(nextBatch, 120); return; }
                            var line = slice[k2];
                            k2++;
                            localTranslate(extractEnglish(line), function (err, zh) {
                                if (err || !zh) { okCount = 0; finish(); return; }
                                results[line] = zh; okCount++;
                                setTimeout(one, 20);
                            });
                        })();
                    });
                })();
                return;
            }

            var i2 = 0;
            (function next() {
                if (i2 >= targets.length) { finish(); return; }
                var line = targets[i2];
                i2++;
                setProg(3 + (i2 / targets.length) * 92, (label || '翻译') + ' ' + i2 + '/' + targets.length);
                translateLine(extractEnglish(line), function (err, zh) {
                    if (!err && zh) { results[line] = zh; okCount++; } else { results[line] = ''; }
                    setTimeout(next, 200);
                });
            })();
        }

        function doTranslate() {
            if (translating) return;
            if (searchKeyword && (!searchHits.length || (eps.length && !curEp))) {
                setProg(null, '请先定位到要翻译的集数');
                return;
            }
            var key = curEp ? String(curEp) : 'all';
            if (transMap['__' + key]) {
                curEpKey = key;
                render();
                setProg(null, '（已翻译，读自本地缓存）');
                return;
            }
            var n0 = collectTargets(curEp).length;
            if (!n0) { setProg(null, '该范围没有可翻译的英文台词'); return; }
            setProg(1, '准备翻译…', '剧本翻译');
            translateEpisode(curEp, function (n) {
                if (n < 0) return;
                setProg(100, '已翻译 ' + n + ' 条（已保存）', '剧本翻译');
                setTimeout(function () { setProg(null); }, 1500);
            });
        }

        // 打开剧本时默认补翻前两集（已缓存就跳过）
        function autoTranslateFirstTwo() {
            if (translating || scriptTarget || !window.__vhLocalTr || !window.__vhLocalTr.translate) return;
            var want = [];
            [1, 2].forEach(function (ep) {
                if (transMap['__' + ep]) return;
                if (!epLines(ep).length) return;
                if (!collectTargets(ep).length) return;
                want.push(ep);
            });
            if (!want.length) return;
            (function nextEp(idx) {
                if (!hostPanel.contains(box)) return;
                if (idx >= want.length) {
                    setProg(100, '前两集已自动翻译');
                    setTimeout(function () { setProg(null); }, 1600);
                    return;
                }
                var ep = want[idx];
                translateEpisode(ep, function (n) {
                    if (n < 0) { setProg(null); return; }
                    if (n === 0) { nextEp(idx + 1); return; }
                    if (translationsDirty && !curEp && ep === 1) { curEpKey = String(ep); render(); }
                    nextEp(idx + 1);
                }, '自动翻译第 ' + ep + ' 集', true);
            })(0);
        }

        // 清除翻译：第一下待确认，4 秒内再点才真删，避免误删
        var clearArmed = false, clearTimer = null;
        function clearTransCache() {
            var count = Object.keys(transMap).length + Object.keys(lineTransMap).length;
            Object.keys(transMap).forEach(function (k) { delete transMap[k]; });
            Object.keys(lineTransMap).forEach(function (k) { delete lineTransMap[k]; });
            var removed = false;
            try {
                if (__transCacheFile && fs.existsSync(__transCacheFile)) {
                    fs.unlinkSync(__transCacheFile);
                    removed = true;
                }
            } catch (e) { __tlog('删除缓存文件失败: ' + (e && e.message)); }
            __tlog('清除翻译：' + count + ' 段，文件删除=' + removed);
            render();
            transState.textContent = removed ? ('已清除本地翻译缓存（' + count + ' 段）') : '已清除当前记忆（无缓存文件）';
        }
        clearTransBtn.addEventListener('click', function () {
            if (!clearArmed) {
                clearArmed = true;
                clearTransBtn.textContent = '确认清除？';
                clearTimer = setTimeout(function () {
                    clearArmed = false;
                    clearTransBtn.textContent = '清除翻译';
                }, 4000);
                return;
            }
            clearTimeout(clearTimer);
            clearArmed = false;
            clearTransBtn.textContent = '清除翻译';
            clearTransCache();
        });
        // ===== 提取人名条 =====
        function revealPath(file, dir) {
            try {
                if (file && fs.existsSync(file)) {
                    child_process.exec('explorer.exe /select,"' + String(file).replace(/"/g, '') + '"');
                    return true;
                }
                var d = dir || (file ? path.dirname(file) : '');
                if (d && fs.existsSync(d)) {
                    child_process.exec('explorer.exe "' + String(d).replace(/"/g, '') + '"');
                    return true;
                }
            } catch (e) {}
            return false;
        }

        function _tagModal(info) {
            if (!hostPanel.contains(nameBtn)) return;
            var ov = document.createElement('div');
            ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.72);z-index:1300;display:flex;align-items:center;justify-content:center;';
            var box = document.createElement('div');
            box.style.cssText = 'background:#161616;border:1px solid #3a3a3a;border-radius:8px;padding:14px 16px;width:min(90vw,520px);box-sizing:border-box;color:#ddd;font-size:12px;line-height:1.7;';
            var h = document.createElement('div');
            h.style.cssText = 'font-size:13px;color:#fff;margin-bottom:8px;';
            h.textContent = '🏷 已生成：' + info.count + ' 个角色' +
                (info.subCount ? ('  ·  ' + info.subCount + ' 条时间字幕') : '');
            box.appendChild(h);
            var list = document.createElement('div');
            list.style.cssText = 'max-height:44vh;overflow:auto;background:#101010;border:1px solid #2a2a2a;border-radius:4px;padding:8px;font-family:Consolas,monospace;font-size:11px;';
            (info.chars || []).forEach(function (c) {
                var row = document.createElement('div');
                row.textContent = c.name + (c.en && c.en !== c.name ? '  ' + c.en : '') + (c.title ? '  ·  ' + c.title : '');
                list.appendChild(row);
            });
            if ((info.chars || []).length < info.count) {
                var more = document.createElement('div');
                more.style.color = '#777';
                more.textContent = '……其余 ' + (info.count - info.chars.length) + ' 个见文件';
                list.appendChild(more);
            }
            box.appendChild(list);
            var pathLine = document.createElement('div');
            pathLine.style.cssText = 'margin-top:8px;color:#8a8a8a;word-break:break-all;';
            pathLine.textContent = '输出目录：' + info.outDir;
            box.appendChild(pathLine);

            var foot = document.createElement('div');
            foot.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;margin-top:12px;';
            var openBtn = document.createElement('button');
            openBtn.textContent = '📂 打开文件位置';
            openBtn.style.cssText = 'background:#1e3a2a;color:#7fd68b;border:1px solid #2a5a3a;border-radius:4px;padding:5px 14px;cursor:pointer;font-size:12px;';
            openBtn.addEventListener('click', function () {
                var target = (info.files && info.files[0]) || '';
                if (!revealPath(target, info.outDir)) {
                    transState.textContent = '打不开位置：' + (target || info.outDir || '路径为空');
                }
            });
            var copyBtn = document.createElement('button');
            copyBtn.textContent = '复制路径';
            copyBtn.style.cssText = 'background:#2a2a2a;color:#ccc;border:1px solid #444;border-radius:4px;padding:5px 12px;cursor:pointer;font-size:12px;';
            copyBtn.addEventListener('click', function () {
                try { window.__copyText && window.__copyText(info.outDir); } catch (e) {}
            });
            var closeBtn = document.createElement('button');
            closeBtn.textContent = '关闭';
            closeBtn.style.cssText = 'background:#3a3a3a;color:#ddd;border:1px solid #4a4a4a;border-radius:4px;padding:5px 16px;cursor:pointer;font-size:12px;';
            function close() { if (ov.parentNode) ov.parentNode.removeChild(ov); }
            closeBtn.addEventListener('click', close);
            ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
            foot.appendChild(openBtn);
            foot.appendChild(copyBtn);
            foot.appendChild(closeBtn);
            box.appendChild(foot);
            ov.appendChild(box);
            ov.setAttribute('role', 'dialog');
            hostPanel.appendChild(ov);
            closeBtn.focus();
        }

        function localExtractNameTags() {
            var py = findPython();
            if (!py) { transState.textContent = '找不到 Python'; return; }
            var script = path.join(extRoot, 'py', 'name_extract.py');
            if (!fs.existsSync(script)) { transState.textContent = '缺少 py/name_extract.py'; return; }
            nameBtn.disabled = true;
            transState.textContent = '本地提取中…';
            child_process.execFile(py, [script, '--file', docxPath], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
                function (err, stdout, stderr) {
                    nameBtn.disabled = false;
                    var line = String(stdout || '').trim().split(/\r?\n/).pop() || '';
                    var info = null;
                    try { info = JSON.parse(line.replace(/^RESULT:/, '')); } catch (e) {}
                    if (!info || !info.ok) {
                        var msg = (info && info.error) || String(stderr || err || '提取失败').slice(0, 200);
                        transState.textContent = '提取失败：' + msg;
                        return;
                    }
                    transState.textContent = '人名条：' + info.count + ' 个角色';
                    _tagModal(info);
                });
        }

        function extractNameTags() {
            var ai = window.__vhAiName;
            var useAI = !!(ai && typeof ai.configured === 'function' && ai.configured());
            if (!useAI) { localExtractNameTags(); return; }
            nameBtn.disabled = true;
            setProg(2, 'AI 读取剧本…', '提取人名条');
            ai.extract(docxPath, function (i, n) {
                setProg(5 + ((i + 1) / Math.max(1, n)) * 90, 'AI 提取中 ' + (i + 1) + '/' + n + ' 段…', '提取人名条');
            }, function (err, res) {
                nameBtn.disabled = false;
                if (!err && res) {
                    setProg(100, '完成：' + res.count + ' 个角色' + (res.subCount ? '、' + res.subCount + ' 条时间字幕' : ''), '提取人名条');
                    setTimeout(function () { setProg(null); }, 1500);
                    _tagModal({
                        count: res.count,
                        subCount: res.subCount || 0,
                        chars: (res.roles || []).map(function (r) { return { name: r.cn || r.en, en: r.en, title: r.title || '' }; }),
                        outDir: res.outDir,
                        files: res.files
                    });
                    return;
                }
                // AI 不通就退回本地规则，别让她卡在这儿
                setProg(null, 'AI 提取失败（' + ((err && err.message) || err) + '），改用本地解析…');
                localExtractNameTags();
            });
        }

        nameBtn.addEventListener('click', extractNameTags);
        transBtn.addEventListener('click', doTranslate);
        mailBtn.addEventListener('click', function () {
            if (translating) { if (window.__copyFlash) window.__copyFlash('请在本次翻译结束后切换通道'); return; }
            var U = window.__vhUtils || {};
            var cur = U.getTranslateEmail ? U.getTranslateEmail() : '';
            var ov = document.createElement('div');
            ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:1002;display:flex;align-items:center;justify-content:center;';
            var b2 = document.createElement('div');
            b2.style.cssText = 'background:#1b242e;border:1px solid #40566c;border-radius:12px;padding:17px;max-width:386px;max-height:90%;overflow:auto;box-sizing:border-box;width:92%;box-shadow:0 14px 50px #050b1380;';
            var destination = translationTarget();
            b2.innerHTML = '<div style="font-size:15px;font-weight:600;color:#eef5fd;margin-bottom:8px;">本次剧本翻译</div>' +
                '<div style="font-size:12px;color:#c1cfde;line-height:1.7;margin-bottom:12px;">本机翻译使用中英语言包，台词留在电脑上。选择 AI 后，手动翻译的台词会发送到下方服务。仅在获得项目授权后使用，换剧本或重新打开会恢复本机翻译。</div>';
            var inp = document.createElement('select');
            inp.setAttribute('aria-label', '翻译通道');
            inp.add(new Option('本机翻译 · 默认', 'local'));
            var remote = new Option(destination ? 'AI 助手 · ' + destination : 'AI 助手 · 请先配置模型', 'ai');
            remote.disabled = !destination;
            inp.add(remote);
            inp.value = useScriptAI() ? 'ai' : 'local';
            inp.style.cssText = 'width:100%;height:34px;box-sizing:border-box;padding:5px 8px;border:1px solid #49647e;border-radius:6px;background:#141c26;color:#e5f4ff;font-size:12px;margin-bottom:14px;';
            var row = document.createElement('div');
            row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;';
            var save = document.createElement('button'); save.textContent = '保存'; save.style.cssText = 'background:var(--accent,#537d96);color:#fff;border:none;border-radius:4px;padding:5px 16px;cursor:pointer;font-size:12px;';
            var clearB = document.createElement('button'); clearB.textContent = '清除'; clearB.style.cssText = 'background:#3a3a3a;color:#aaa;border:none;border-radius:4px;padding:5px 12px;cursor:pointer;font-size:12px;';
            var cancel = document.createElement('button'); cancel.textContent = '取消'; cancel.style.cssText = 'background:#3a3a3a;color:#aaa;border:none;border-radius:4px;padding:5px 12px;cursor:pointer;font-size:12px;';
            save.setAttribute('data-script-save', '');
            row.appendChild(clearB); row.appendChild(cancel); row.appendChild(save);
            b2.appendChild(inp); b2.appendChild(row); ov.appendChild(b2);
            ov.setAttribute('role', 'dialog');
            hostPanel.appendChild(ov);
            function close2() { if (ov.parentNode) ov.parentNode.removeChild(ov); }
            save.addEventListener('click', function () {
                scriptTarget = inp.value === 'ai' && destination === translationTarget() ? destination : '';
                mailBtn.textContent = scriptTarget ? 'AI 翻译' : '本机翻译';
                close2();
                if (window.__copyFlash) window.__copyFlash(scriptTarget ? '仅本次打开使用 ' + scriptTarget : '已使用本机翻译');
            });
            clearB.textContent = '清除旧邮箱';
            if (!cur) clearB.style.display = 'none';
            clearB.addEventListener('click', function () { if (U.setTranslateEmail) U.setTranslateEmail(''); clearB.style.display = 'none'; });
            cancel.addEventListener('click', close2);
            inp.focus();
        });

        pendingScrollEp = curEp;   // 打开时定位到上次读到的集（全量渲染，可上下滚看相邻集）
        renderSidebar();
        render();
        restorePosition(restoreLine);
        notePosition();
        // 关闭当前剧本：清空面板 → 显示剧本库首页（留在剧本组）；清除在读记录（下次进剧本组回首页）
        function closeReader() {
            clearReading();
            showScriptHome();
        }
        close.addEventListener('click', closeReader);
        function isReaderActive() {
            return hostPanel.contains(box) && box.getClientRects().length > 0
                && (!window.__atIsScriptGroupActive || window.__atIsScriptGroupActive());
        }
        function escHandler(e) {
            if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || composing || e.keyCode === 229) return;
            if (!isReaderActive()) return;
            var finder = document.getElementById('atFinder');
            if (finder && !finder.hidden) return;
            if (e.target !== document && e.target !== document.body && !hostPanel.contains(e.target)) return;
            // Esc 只退出当前一层，不连带关闭底下的剧本和清除续读记录。
            e.preventDefault();
            var dialogs = hostPanel.querySelectorAll('[role="dialog"]');
            if (dialogs.length) { hostPanel.removeChild(dialogs[dialogs.length - 1]); return; }
            if (selMenuEl) { closeSelMenu(); return; }
            if (transBubbleEl && transBubbleEl.style.display !== 'none') { hideTransBubble(); return; }
            closeReader();
        }
        document.addEventListener('keydown', escHandler);
        disposeReader = function () {
            clearTimeout(readingTimer);anchor=null;
            if (readerObserver) readerObserver.disconnect();
            else window.removeEventListener('resize',adjustReading);
            document.removeEventListener('keydown', escHandler);
            document.removeEventListener('mousedown', outsideMenu);
            window.removeEventListener('scroll', closeSelMenu, true);
            clearTimeout(autoTimer);
            clearTimeout(clearTimer);
            busyHide();
            closeSelMenu();
            hideTransBubble();
            disposeReader = null;
        };
    }

    // 轻提示 toast（模块级：原来定义在 openScriptReader 内部，导致 media.js / music.js
    // 在未打开过剧本阅读器时取不到它，提示会静默失效）
    window.__copyFlash = function (msg) {
        var tip = document.createElement('span');
        tip.textContent = msg || '✓ 已复制';
        var okStyle = (msg || '').indexOf('失败') >= 0;
        tip.style.cssText = 'position:fixed;left:50%;top:40%;transform:translateX(-50%);background:' + (okStyle ? '#3a2a2a' : '#2a3a2a') + ';color:' + (okStyle ? '#ff9090' : '#7fd68b') + ';padding:6px 14px;border-radius:6px;font-size:12px;z-index:1001;pointer-events:none;';
        document.body.appendChild(tip);
        setTimeout(function () { if (tip.parentNode) tip.parentNode.removeChild(tip); }, 1400);
    };

    // 供素材面板等打开任意剧本文件（内部走剧本阅读器）
    window.__openDocxByPath = function (docxPath) {
        try {
            if (!docxPath || !fs.existsSync(docxPath)) return false;
            loadScriptDocx(docxPath, '');
            return true;
        } catch (e) { return false; }
    };

    // 对外接口
    window.__vhScript = {
        openForEpisode: function (file, ep, line) {
            openingBoundScript = true;
            try { window.__atSwitchTab('script'); } finally { openingBoundScript = false; }
            return loadScriptDocx(file,'',ep == null ? null : ep,line);
        },
        openScriptForProject: openScriptForProject,
        loadScriptDocx: loadScriptDocx,
        showScriptHome: showScriptHome,
        showScriptPanel: showScriptPanel,
        // 供其它面板复用：按项目名解析本地项目目录、找剧本
        findLocalProjectDir: findLocalProjectDir,
        findScriptDocxList: findScriptDocxList,
        // 已打开的剧本（最近一条 + 全部最近记录），字幕校对用它选剧本
        getRecentScripts: loadRecentScripts,
        getReadingScript: function () {
            try { return JSON.parse(localStorage.getItem(SCRIPT_READING_KEY) || 'null'); }
            catch (e) { return null; }
        }
    };
})();
