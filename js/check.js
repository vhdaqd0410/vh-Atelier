// vh-Atelier 第 5 板块：字幕校对（对剧本核对字幕，全局词级对齐）
// 流程：选 SRT → 选剧本 docx → 填集数 → 校对 → 差异清单打勾 → 应用修正 → 回写
(function () {
    // 容错：任意一项取不到都不要让整个模块崩掉，否则面板会完全无响应。
    // 正常 CEP 环境下这些都存在；浏览器调试或环境异常时给出可读提示。
    var nodeMissing = false;
    var csInterface = null;
    try { csInterface = new CSInterface(); } catch (e0) {}

    var fs, path, os, child_process;
    try {
        fs = require('fs');
        path = require('path');
        os = require('os');
        child_process = require('child_process');
    } catch (e1) {
        nodeMissing = true;
        // 提供最小占位，保证后续逻辑不会因 undefined 抛错
        fs = { existsSync: function () { return false; }, readFileSync: function () { return ''; },
               writeFileSync: function () {}, mkdirSync: function () {}, readdirSync: function () { return []; } };
        path = { join: function () { return Array.prototype.join.call(arguments, '/'); },
                 basename: function (x) { return String(x).split(/[\\/]/).pop(); },
                 dirname: function (x) { return String(x).replace(/[\\/][^\\/]*$/, ''); },
                 extname: function (x) { var m = String(x).match(/\.[^.]*$/); return m ? m[0] : ''; } };
        os = { tmpdir: function () { return ''; } };
        child_process = { execFile: function () { throw new Error('Node 不可用'); } };
    }

    var extRoot = '';
    try {
        extRoot = (csInterface && csInterface.getSystemPath) ? csInterface.getSystemPath(SystemPath.EXTENSION) : '';
    } catch (e2) { extRoot = ''; }

    // 状态
    var srtPath = null;       // 选中的 srt 文件（文件对话框或项目面板）
    var linkedResult = null;  // 与所选 SRT 同一份识别结果，切换识别页后不改写另一序列
    var sourceRevision = 0;
    var docxPath = null;      // 选中的剧本 docx
    var docxDir = null;       // 剧本目录（记忆用）
    var issues = [];          // 差异清单

    // HTML 转义（渲染剧本/字幕文本到 innerHTML 时用）
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    var checked = {};         // { idx: true } 打勾集合
    var resultJsonPath = null;
    var currentEpisode = '';  // 当前集数（推断或手填，供修正导出命名）
    var fixedSubs = null;     // 最近一次应用/导出用的修正后字幕（导出修正 SRT 用）

    // DOM
    var el = {
        btnPickSrt: document.getElementById('ckPickSrt'),
        srtPathLabel: document.getElementById('ckSrtPath'),
        srtBadge: document.getElementById('ckSrtBadge'),
        btnPickSelected: document.getElementById('ckPickSelected'),
        btnPickDocx: document.getElementById('ckPickDocx'),
        docxPathLabel: document.getElementById('ckDocxPath'),
        docxBadge: document.getElementById('ckDocxBadge'),
        docxList: document.getElementById('ckDocxList'),
        btnAICheck: document.getElementById('ckAICheck'),
        aiCheckRow: document.getElementById('ckAICheckRow'),
        aiProgress: document.getElementById('ckAIProgress'),
        aiStop: document.getElementById('ckAIStop'),
        btnRun: document.getElementById('ckRun'),
        inpEpisode: document.getElementById('ckEpisode'),
        btnCheck: document.getElementById('ckRun'),
        btnApply: document.getElementById('ckApply'),
        btnSelectAll: document.getElementById('ckSelectAll'),
        btnDictOnly: document.getElementById('ckDictOnly'),
        btnTranslate: document.getElementById('ckTranslate'),
        btnBilingual: document.getElementById('ckBilingual'),
        btnExportFixed: document.getElementById('ckExportFixed'),
        typeRow: document.getElementById('ckTypeRow'),
        btnSelReplace: document.getElementById('ckSelReplace'),
        btnSelInsert: document.getElementById('ckSelInsert'),
        btnSelDelete: document.getElementById('ckSelDelete'),
        status: document.getElementById('ckStatus'),
        list: document.getElementById('ckList'),
        summary: document.getElementById('ckSummary'),
        applyRow: document.getElementById('ckApplyRow'),
        dictFrom: document.getElementById('ckDictFrom'),
        dictTo: document.getElementById('ckDictTo'),
        dictAdd: document.getElementById('ckDictAdd'),
        dictList: document.getElementById('ckDictList'),
        dictOpen: document.getElementById('ckDictOpen'),
        dictReload: document.getElementById('ckDictReload'),
        dictPath: document.getElementById('ckDictPath'),
        dictToggle: document.getElementById('ckDictToggle'),
        dictCount: document.getElementById('ckDictCount'),
        dictSearch: document.getElementById('ckDictSearch'),
        dictAddRow: document.getElementById('ckDictAddRow')
    };

    // 字典列表折叠态 + 搜索关键词
    var dictCollapsed = true;
    var dictSearchKey = '';

    // ---------- 记忆（剧本目录/docx/集数，跨会话记住，减少重复选择）----------
    var CK_MEM_KEY = 'vh_check_memory_v1';
    function loadMemory() {
        try {
            var raw = localStorage.getItem(CK_MEM_KEY);
            if (raw) {
                var m = JSON.parse(raw) || {};
                docxDir = m.docxDir || null;
                if (m.docxName) {
                    docxPath = m.docxPath || null;
                    el.docxPathLabel.textContent = m.docxName;
                    el.docxPathLabel.title = docxPath || '';
                }
                if (m.episode) el.inpEpisode.value = m.episode;
            }
        } catch (e) {}
    }
    function saveMemory() {
        try {
            localStorage.setItem(CK_MEM_KEY, JSON.stringify({
                docxDir: docxDir || null,
                docxName: docxPath ? path.basename(docxPath) : null,
                docxPath: docxPath || null,
                episode: el.inpEpisode.value || ''
            }));
        } catch (e) {}
    }

    // ---------- 集数推断：从序列名里提取「第X集」等，识别完直接校对时自动填入 ----------
    function inferEpisodeFromName(name) {
        if (!name) return '';
        var s = String(name).trim().replace(/\.srt$/i, '');
        var m = s.match(/第\s*[一二两三四五六七八九十百零0-9]+\s*集/);
        if (m) return m[0];
        var m2 = s.match(/ep(?:isode)?\.?\s*(\d+)/i);
        if (m2) return '第' + parseInt(m2[1], 10) + '集';
        if (/^\d{1,3}$/.test(s)) return '第' + parseInt(s, 10) + '集';
        return '';
    }

    // 替换字典状态 + 持久化（全局：所有项目共用一份，存磁盘 JSON 文件）
    var dict = [];   // [{ from, to }]
    var dictFile = path.join(extRoot, 'collect', 'replace_dict.json');
    var dictBackupDir = path.join(extRoot, 'collect', 'backup');

    function loadDict() {
        // 兼容旧 localStorage 数据（迁移）
        var legacyRaw = null;
        try { legacyRaw = localStorage.getItem('vh_check_dict_v1'); } catch (e) {}
        try {
            if (fs.existsSync(dictFile)) {
                dict = JSON.parse(fs.readFileSync(dictFile, 'utf8')) || [];
                // 损坏保护：主文件被冲成「只有 2 条样板」或空，且存在更丰富的备份时，自动从备份恢复
                if (!Array.isArray(dict)) dict = [];
                dict = dict.filter(function (d) { return d && d.from; });
                if (dict.length <= 2) {
                    var restored = restoreFromBackup();
                    if (restored && restored.length > dict.length) {
                        dict = restored;
                        try { fs.writeFileSync(dictFile, JSON.stringify(dict, null, 2), 'utf8'); } catch (e) {}
                    }
                }
                return;
            } else if (legacyRaw) {
                dict = JSON.parse(legacyRaw) || [];
                try { localStorage.removeItem('vh_check_dict_v1'); } catch (e) {}
            } else {
                dict = [];
            }
        } catch (e) { dict = []; }
        if (!Array.isArray(dict)) dict = [];
        dict = dict.filter(function (d) { return d && d.from; });
        // 主文件不存在时，也尝试从备份恢复
        if (dict.length === 0) {
            var restored2 = restoreFromBackup();
            if (restored2 && restored2.length > 0) dict = restored2;
        }
    }

    // 从备份目录找最新的备份文件（内容条数最多的那份）
    function restoreFromBackup() {
        try {
            if (!fs.existsSync(dictBackupDir)) return null;
            var files = fs.readdirSync(dictBackupDir).filter(function (f) { return f.indexOf('replace_dict_') === 0 && f.indexOf('.json') >= 0; });
            if (files.length === 0) return null;
            var best = null;
            var bestLen = -1;
            files.forEach(function (f) {
                try {
                    var p = path.join(dictBackupDir, f);
                    var arr = JSON.parse(fs.readFileSync(p, 'utf8')) || [];
                    if (!Array.isArray(arr)) return;
                    arr = arr.filter(function (d) { return d && d.from; });
                    if (arr.length > bestLen) { bestLen = arr.length; best = arr; }
                } catch (e) {}
            });
            return best;
        } catch (e) { return null; }
    }

    function saveDict() {
        try {
            var dir = path.join(extRoot, 'collect');
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(dictFile, JSON.stringify(dict, null, 2), 'utf8');
            // 自动备份：每次保存都额外备份一份带时间戳（防主文件被同步/覆盖冲掉）
            try {
                if (!fs.existsSync(dictBackupDir)) fs.mkdirSync(dictBackupDir, { recursive: true });
                var stamp = new Date();
                var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
                var name = 'replace_dict_' + stamp.getFullYear() + pad(stamp.getMonth() + 1) + pad(stamp.getDate()) + '_' + pad(stamp.getHours()) + pad(stamp.getMinutes()) + pad(stamp.getSeconds()) + '.json';
                fs.writeFileSync(path.join(dictBackupDir, name), JSON.stringify(dict, null, 2), 'utf8');
                // 只保留最近 20 份备份
                try {
                    var files = fs.readdirSync(dictBackupDir).filter(function (f) { return f.indexOf('replace_dict_') === 0 && f.indexOf('.json') >= 0; }).sort().reverse();
                    for (var i = 20; i < files.length; i++) {
                        try { fs.unlinkSync(path.join(dictBackupDir, files[i])); } catch (e2) {}
                    }
                } catch (e2) {}
            } catch (e) {}
        } catch (e) {}
    }
    function renderDict() {
        el.dictList.innerHTML = '';
        if (el.dictPath) {
            el.dictPath.textContent = dictFile;
            el.dictPath.title = dictFile;
        }
        // 折叠态：隐藏列表
        el.dictList.style.display = dictCollapsed ? 'none' : '';
        document.getElementById('ckDictTools').hidden = dictCollapsed;
        el.dictToggle.textContent = dictCollapsed ? '管理' : '收起';
        el.dictToggle.setAttribute('aria-expanded', String(!dictCollapsed));
        if (el.dictAddRow) el.dictAddRow.style.display = dictCollapsed ? 'none' : '';

        // 计数
        if (el.dictCount) {
            el.dictCount.textContent = dict.length + ' 条';
        }
        if (dictCollapsed) return;

        // 搜索过滤
        var key = dictSearchKey.toLowerCase();
        var filtered = dict;
        if (key) {
            filtered = dict.filter(function (d) {
                return d.from.toLowerCase().indexOf(key) >= 0 || d.to.toLowerCase().indexOf(key) >= 0;
            });
            el.dictCount.textContent = filtered.length + ' / ' + dict.length;
        }

        if (dict.length === 0) {
            el.dictList.innerHTML = '<div class="hint">暂无替换规则。添加后，应用修正时字幕里的「原词」会自动替换成「替换为」。</div>';
            return;
        }
        if (filtered.length === 0) {
            el.dictList.innerHTML = '<div class="hint">没有匹配「' + escapeHtml(dictSearchKey) + '」的规则。</div>';
            return;
        }

        filtered.forEach(function (d) {
            // 找到该条在 dict 里的真实索引（编辑/删除用）
            var realIdx = dict.indexOf(d);
            var row = document.createElement('div');
            row.className = 'ck-dict-row';
            row.dataset.idx = realIdx;

            var from = document.createElement('span');
            from.className = 'ck-dict-from';
            from.textContent = d.from;
            var arrow = document.createElement('span');
            arrow.className = 'ck-dict-arrow';
            arrow.textContent = '→';
            var to = document.createElement('span');
            to.className = 'ck-dict-to';
            to.textContent = d.to;

            var editBtn = document.createElement('button');
            editBtn.className = 'ck-dict-edit';
            editBtn.textContent = '编辑';
            var del = document.createElement('button');
            del.className = 'ck-dict-del';
            del.textContent = '删除';

            // 删除
            del.addEventListener('click', function () {
                dict.splice(realIdx, 1);
                saveDict();
                renderDict();
            });

            // 编辑：把 from/to 换成输入框，编辑→保存/取消
            editBtn.addEventListener('click', function () {
                row.innerHTML = '';
                var ifrom = document.createElement('input');
                ifrom.type = 'text';
                ifrom.className = 'ck-dict-from ck-dict-input';
                ifrom.value = d.from;
                var iarrow = document.createElement('span');
                iarrow.className = 'ck-dict-arrow';
                iarrow.textContent = '→';
                var ito = document.createElement('input');
                ito.type = 'text';
                ito.className = 'ck-dict-to ck-dict-input';
                ito.value = d.to;
                var save = document.createElement('button');
                save.className = 'ck-dict-save';
                save.textContent = '保存';
                var cancel = document.createElement('button');
                cancel.className = 'ck-dict-del';
                cancel.textContent = '取消';
                row.appendChild(ifrom);
                row.appendChild(iarrow);
                row.appendChild(ito);
                row.appendChild(save);
                row.appendChild(cancel);
                ifrom.focus();
                ifrom.select();

                save.addEventListener('click', function () {
                    var nf = ifrom.value.trim();
                    var nt = ito.value.trim();
                    if (!nf) { setStatus('原词不能为空', 'warn'); return; }
                    if (!nt) { setStatus('替换词不能为空', 'warn'); return; }
                    dict[realIdx] = { from: nf, to: nt };
                    saveDict();
                    renderDict();
                    setStatus('已更新：' + nf + ' → ' + nt, 'ok');
                });
                cancel.addEventListener('click', function () { renderDict(); });
                // 回车保存
                var onKey = function (e) {
                    if (e.key === 'Enter') { save.click(); }
                    if (e.key === 'Escape') { cancel.click(); }
                };
                ifrom.addEventListener('keydown', onKey);
                ito.addEventListener('keydown', onKey);
            });

            row.appendChild(from);
            row.appendChild(arrow);
            row.appendChild(to);
            row.appendChild(editBtn);
            row.appendChild(del);
            el.dictList.appendChild(row);
        });
    }
    // 对单条字幕文本应用字典替换：英文按词边界（大小写不敏感），中文/日韩直接子串替换
    function applyDictToText(text) {
        var out = text;
        dict.forEach(function (d) {
            if (!d.from) return;
            if (hasCJK(d.from)) {
                // 中文等：直接子串替换（不支持转义正则，用 indexOf 循环）
                var idx = out.toLowerCase().indexOf(d.from.toLowerCase());
                while (idx >= 0) {
                    out = out.slice(0, idx) + (d.to || '') + out.slice(idx + d.from.length);
                    idx = out.toLowerCase().indexOf(d.from.toLowerCase(), idx + (d.to ? d.to.length : 0));
                }
            } else {
                var esc = d.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                var re = new RegExp('\\b' + esc + '\\b', 'gi');
                out = out.replace(re, d.to || '');
            }
        });
        return out;
    }
    // 高亮命中字典的词（供识别板块列表预览屏蔽词，不改文本）
    function highlightDict(text) {
        var dictWords = [];
        dict.forEach(function (d) { if (d && d.from) dictWords.push(d.from); });
        if (dictWords.length === 0) return escapeHtml(text);
        dictWords.sort(function (a, b) { return b.length - a.length; });
        // 在原文上标记所有命中区间，避免先转义再匹配导致实体错位
        var spans = [];
        dictWords.forEach(function (w) {
            var wEsc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            var re = hasCJK(w)
                ? new RegExp(wEsc, 'gi')
                : new RegExp('\\b' + wEsc + '\\b', 'gi');
            var m;
            while ((m = re.exec(text)) !== null) {
                spans.push({ s: m.index, e: m.index + m[0].length, w: m[0] });
                if (m.index === re.lastIndex) re.lastIndex++;
            }
        });
        if (spans.length === 0) return escapeHtml(text);
        // 合并重叠区间
        spans.sort(function (a, b) { return a.s - b.s || b.e - a.e; });
        var merged = [];
        spans.forEach(function (sp) {
            var last = merged[merged.length - 1];
            if (last && sp.s <= last.e) {
                if (sp.e > last.e) last.e = sp.e;
            } else {
                merged.push({ s: sp.s, e: sp.e });
            }
        });
        var out = '';
        var pos = 0;
        merged.forEach(function (sp) {
            out += escapeHtml(text.slice(pos, sp.s));
            out += '<span class="dict-hit">' + escapeHtml(text.slice(sp.s, sp.e)) + '</span>';
            pos = sp.e;
        });
        out += escapeHtml(text.slice(pos));
        return out;
    }
    // 选中状态提示：SRT/剧本有了就亮徽章
    function refreshBadges() {
        if (el.srtBadge) el.srtBadge.classList.toggle('show', !!srtPath);
        if (el.srtPathLabel) el.srtPathLabel.classList.toggle('has', !!srtPath);
        if (el.docxBadge) el.docxBadge.classList.toggle('show', !!docxPath);
        if (el.docxPathLabel) el.docxPathLabel.classList.toggle('has', !!docxPath);
    }

    function setStatus(msg, type) {
        el.status.textContent = msg || '';
        el.status.className = type || '';
    }

    function invalidateCheck() {
        sourceRevision++;
        currentEpisode = '';
        clearAfterApply();
        el.aiCheckRow.style.display = 'none';
    }

    function chooseSource(file, label, result) {
        invalidateCheck();
        srtPath = file;
        linkedResult = result ? {
            seqId: result.seqId,
            projectPath: result.projectPath || '',
            seqName: result.seqName,
            subtitles: result.subtitles.map(function (s) { return { start: s.start, end: s.end, text: s.text }; })
        } : null;
        el.srtPathLabel.textContent = label;
        el.srtPathLabel.title = file;
        el.srtBadge.textContent = linkedResult ? '原序列' : '回写到活动序列';
        refreshBadges();
    }

    function selectedResult() {
        if (srtPath) return linkedResult;
        // 保留未选文件时对识别结果直接套字典、翻译的快捷操作。
        return window.__subtitleBridge ? window.__subtitleBridge.getCurrent() : null;
    }
    function syncLinkedResult(original, updated) {
        if (!original || !window.__subtitleBridge) return;
        var live = window.__subtitleBridge.getCurrent();
        if (live && live.seqId === original.seqId && (live.projectPath||'')===(original.projectPath||'') && toSRT(live.subtitles) === toSRT(original.subtitles)) {
            window.__subtitleBridge.applySubtitles(updated);
        }
        if (original === linkedResult) {
            linkedResult.subtitles = updated;
            try { fs.writeFileSync(srtPath, toSRT(updated), 'utf8'); } catch (e) {}
        }
    }

    // ---------- 共享工具（来自 utils.js，避免重复实现）----------
    var U = window.__vhUtils;
    var parseSRT = U.parseSRT;
    var parseTime = U.parseTime;
    var formatTime = U.formatTime;
    var toSRT = U.toSRT;
    var escapeHtml = U.escapeHtml;
    var hasCJK = U.hasCJK;
    var detectPython = function () { return U.detectPython(extRoot); };

    function pickFile(kind) {
        var title = kind === 'srt' ? '选择字幕 SRT' : '选择剧本 docx';
        var result;
        try {
            // 文件模式；fileTypes 在 Windows CEP 上过滤不可靠，传空数组不过滤，选择后自行校验扩展名
            result = window.cep.fs.showOpenDialogEx(false, false, title, '', [], '', '选择');
        } catch (e) {
            setStatus('打开对话框失败: ' + e.message, 'err');
            return Promise.resolve(null);
        }
        if (result && result.err === 0 && result.data && result.data.length > 0) {
            return Promise.resolve(result.data[0]);
        }
        return Promise.resolve(null);
    }

    // 选择剧本：直接选目录（用户习惯），然后扫描目录里的 .docx，列出让用户点选
    function pickDocxDir() {
        var result;
        try {
            result = window.cep.fs.showOpenDialogEx(false, true, '选择剧本所在目录', '', [], '', '选择');
        } catch (e) {
            setStatus('打开目录对话框失败: ' + e.message, 'err');
            return;
        }
        if (!result || result.err !== 0 || !result.data || result.data.length === 0) {
            return;
        }
        var dir = result.data[0];
        docxDir = dir;
        saveMemory();
        var files = [];
        try {
            files = fs.readdirSync(dir).filter(function (f) {
                var low = f.toLowerCase();
                if (f.charAt(0) === '~') return false;
                return low.slice(-5) === '.docx' || low.slice(-5) === '.docm';
            });
        } catch (e) {
            setStatus('读取目录失败: ' + e.message, 'err');
            return;
        }
        if (files.length === 0) {
            setStatus('该目录里没有 .docx / .docm 文件', 'warn');
            el.docxList.style.display = 'none';
            el.docxList.innerHTML = '';
            return;
        }
        // 渲染列表
        el.docxList.innerHTML = '';
        files.forEach(function (f) {
            var btn = document.createElement('button');
            btn.className = 'ck-docx-item';
            btn.textContent = f;
            btn.addEventListener('click', function () {
                invalidateCheck();
                docxPath = path.join(dir, f);
                el.docxPathLabel.textContent = f;
                el.docxPathLabel.title = docxPath;
                // 高亮选中项
                var all = el.docxList.querySelectorAll('.ck-docx-item');
                for (var i = 0; i < all.length; i++) all[i].classList.remove('sel');
                btn.classList.add('sel');
                refreshBadges();
                saveMemory();
                setStatus('已选剧本：' + f, 'ok');
            });
            el.docxList.appendChild(btn);
        });
        el.docxList.style.display = 'block';
        setStatus('目录里有 ' + files.length + ' 个 docx，请点选一个', 'warn');
    }

    // ---------- 从剧本板块里选剧本（替代每次翻目录）----------
    // 数据源就是剧本面板自己的记录：
    //   vh_script_recent  ：打开过的剧本（去重、按时间倒序）
    //   vh_script_reading ：当前正在读的那一份
    // 这样你在剧本面板打开一个剧本，切回来这里就能直接点。
    function collectScriptCandidates() {
        var out = [];
        var seen = {};
        // 拿不到 fs 时退化为「不校验文件是否存在」，仍然把记录列出来
        var hasFs = false;
        try { hasFs = !!(fs && fs.existsSync); } catch (e0) { hasFs = false; }
        function alive(p) {
            if (!p) return false;
            if (!hasFs) return true;
            try { return fs.existsSync(p); } catch (e1) { return true; }
        }
        function baseName(p) {
            try { return path.basename(p); } catch (e2) { return String(p).split(/[\\/]/).pop(); }
        }
        function push(item) {
            if (!item || !item.path || seen[item.path]) return;
            seen[item.path] = 1;
            out.push(item);
        }
        var sc = window.__vhScript || {};
        // 1) 当前正在读的放最前
        try {
            var cur = sc.getReadingScript ? sc.getReadingScript() : null;
            if (cur && cur.path && alive(cur.path)) {
                push({ path: cur.path, name: baseName(cur.path), project: '', tag: '正在读' });
            }
        } catch (e) {}
        // 2) 最近打开过的
        try {
            var rec = sc.getRecentScripts ? sc.getRecentScripts() : null;
            if (!rec) {
                try { rec = JSON.parse(localStorage.getItem('vh_script_recent') || '[]'); } catch (e2) { rec = []; }
            }
            (rec || []).forEach(function (r) {
                if (r && r.path && alive(r.path)) {
                    push({ path: r.path, name: r.name || baseName(r.path), project: r.project || '', tag: '最近' });
                }
            });
        } catch (e3) {}
        return out;
    }

    // 渲染剧本候选列表（点击即选中）
    function renderScriptPicker() {
        var list = collectScriptCandidates();
        el.docxList.innerHTML = '';
        if (!list.length) {
            el.docxList.innerHTML = '<div class="hint" style="padding:8px 2px;">' +
                '剧本板块还没有打开过剧本。去「📖 剧本」打开一份，回来这里就能直接选。' +
                '<br>也可以点下面的「仍要手动找文件」。</div>';
            el.docxList.style.display = 'block';
            return;
        }
        list.forEach(function (it) {
            var btn = document.createElement('button');
            btn.className = 'ck-docx-item';
            if (docxPath === it.path) btn.classList.add('sel');
            btn.innerHTML = '<span style="flex:1;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'
                + esc(it.name) + '</span>'
                + (it.tag ? '<span style="flex:0 0 auto;font-size:10px;opacity:.65;margin-left:8px;">' + it.tag + '</span>' : '');
            btn.title = it.path + (it.project ? ('  · ' + it.project) : '');
            btn.addEventListener('click', function () {
                invalidateCheck();
                docxPath = it.path;
                el.docxPathLabel.textContent = it.name;
                el.docxPathLabel.title = it.path;
                var all = el.docxList.querySelectorAll('.ck-docx-item');
                for (var i = 0; i < all.length; i++) all[i].classList.remove('sel');
                btn.classList.add('sel');
                refreshBadges();
                saveMemory();
                setStatus('已选剧本：' + it.name, 'ok');
                // 选完立刻收起列表，避免占满面板；并把焦点送到「校对集数」
                try {
                    el.docxList.style.display = 'none';
                    el.docxList.innerHTML = '';
                    if (el.inpEpisode) {
                        el.inpEpisode.focus();
                        el.inpEpisode.select();
                        // 滚到可视区（面板可能是长滚动容器）
                        if (el.inpEpisode.scrollIntoView) {
                            el.inpEpisode.scrollIntoView({ block: 'center', behavior: 'smooth' });
                        }
                    }
                } catch (e4) {}
            });
            el.docxList.appendChild(btn);
        });
        el.docxList.style.display = 'block';
        setStatus('剧本板块里有 ' + list.length + ' 份剧本，点一个选中', '');
    }


    // ---------- AI 复核（语义层，规则校对之上）----------
    // 始终以校对页选定的来源为准。
    function currentSubsForAI() {
        var cur = selectedResult();
        if (cur && cur.subtitles && cur.subtitles.length) {
            return cur.subtitles.map(function (x) {
                return { start: x.start, end: x.end, text: x.text };
            });
        }
        try { return parseSRT(fs.readFileSync(srtPath, 'utf8')); } catch (e) { return []; }
    }

    // 把规则校对的差异按字幕序号归组，供 AI 参考"哪些已经查过了"
    function knownIssuesBySub() {
        var map = {};
        (issues || []).forEach(function (it) {
            if (it.subIdx == null) return;
            (map[it.subIdx] = map[it.subIdx] || []).push(it);
        });
        return map;
    }

    function runAICheck() {
        if (!srtPath) { setStatus('请先选择字幕（识别完字幕或读取 SRT）', 'err'); return; }
        if (!window.__vhAICheck) { setStatus('AI 复核模块未加载', 'err'); return; }

        var cfg = window.__vhAICheck.readConfig();
        if (!cfg) {
            setStatus('还没配置 AI 模型：去「🤖 AI 助手 → ⚙ 设置」填接口地址/密钥/模型', 'err');
            return;
        }

        var subs = currentSubsForAI();
        if (!subs.length) { setStatus('拿不到当前字幕内容', 'err'); return; }

        // 已由规则查出的字幕，标注一下让模型别重复报
        var known = knownIssuesBySub();
        var pairs = subs.map(function (x, i) {
            var notes = (known[i] || []).map(function (k) {
                return k.type === 'replace' ? (k.from + '→' + k.to) : k.type;
            }).join(',');
            return {
                idx: i,
                sub: String(x.text || '').trim(),
                script: '',                       // 剧本原文（规则校对已对齐，这里作为参考留给模型）
                hint: notes || ''
            };
        }).filter(function (x) { return x.sub; });

        if (!pairs.length) { setStatus('字幕是空的', 'err'); return; }

        el.btnAICheck.disabled = true;
        el.btnRun.disabled = true;
        el.aiCheckRow.style.display = '';
        el.aiStop.style.display = '';
        el.aiProgress.textContent = '准备中…';

        var revision = sourceRevision;
        window.__vhAICheck.run(
            { pairs: pairs, mode: 'typo-only' },
            function (done, total, note) {
                if (revision !== sourceRevision) return;
                var pct = total ? Math.round(done / total * 100) : 0;
                el.aiProgress.textContent = (note || 'AI 复核中') + '　' + pct + '%（' + done + '/' + total + '）';
            },
            function (err, items) {
                el.btnAICheck.disabled = false;
                el.btnRun.disabled = false;
                el.aiStop.style.display = 'none';
                if (revision !== sourceRevision) return;

                if (err) {
                    el.aiProgress.textContent = '❌ ' + err.message;
                    setStatus('AI 复核失败：' + err.message, 'err');
                    return;
                }

                items = items || [];
                if (!items.length) {
                    el.aiProgress.textContent = '✅ AI 未发现额外问题';
                    setStatus('AI 复核完成：没有发现规则之外的问题', 'ok');
                    return;
                }

                // 转成和规则差异同构的条目，直接并进列表
                var added = 0;
                items.forEach(function (x) {
                    var sub = subs[x.idx] || {};
                    issues.push({
                        type: x.type === 'SPLIT' ? 'ai-split' : (x.type === 'ASR' ? 'ai-asr' : 'ai-fluency'),
                        subIdx: x.idx,
                        subText: sub.text || x.before || '',
                        subStart: sub.start == null ? '' : sub.start,
                        subEnd: sub.end == null ? '' : sub.end,
                        before: x.before,
                        after: x.after,
                        fixedText: x.after,
                        aiReason: x.reason,
                        source: 'ai'
                    });
                    added++;
                });

                renderIssues();
                el.applyRow.style.display = '';
                el.aiProgress.textContent = '✅ AI 追加 ' + added + ' 条建议，请逐条确认';
                setStatus('AI 复核完成：新增 ' + added + ' 条建议（未自动应用）', 'ok');
            }
        );
    }

    // ---------- 读取项目面板当前选中的字幕（方案 B）----------
    function pickSelectedSrt() {
        setStatus('正在读取项目选中的素材...', '');
        csInterface.evalScript('ckGetSelectedSrt()', function (result) {
            try {
                var data = JSON.parse(result);
                if (data.error) { setStatus(data.error, 'err'); return; }
                if (!data.mediaPath) {
                    var msg = '选中素材「' + data.name + '」拿不到磁盘路径（type=' + data.type + '）。';
                    if (data.treePath) msg += ' treePath=' + data.treePath;
                    setStatus(msg, 'warn');
                    return;
                }
                chooseSource(data.mediaPath, data.name);
                // 从字幕素材名推断集数（如「第3集.srt」）
                var inferred = inferEpisodeFromName(data.name || '');
                if (inferred) {
                    el.inpEpisode.value = inferred;
                    setStatus('已读取项目字幕：' + data.name + '，集数推断为「' + inferred + '」', 'ok');
                } else {
                    setStatus('已读取项目字幕：' + data.name, 'ok');
                }
                saveMemory();
            } catch (e) {
                setStatus('读取选中素材失败: ' + result, 'err');
            }
        });
    }

    // ---------- 从识别板块接收字幕（联动：识别完直接校对）----------
    // 把识别板块内存里的字幕落盘成临时 srt，作为校对输入
    function ingestFromSubtitle() {
        var bridge = window.__subtitleBridge;
        if (!bridge) { setStatus('未检测到字幕识别结果，请先完成识别', 'err'); return; }
        var cur = bridge.getCurrent();
        if (!cur || !cur.subtitles || cur.subtitles.length === 0) {
            setStatus('识别板块当前没有可校对的字幕（请先在「字幕识别」结果区选一个序列）', 'err');
            return;
        }
        var content = typeof bridge.toSRT === 'function' ? bridge.toSRT(cur.subtitles) : toSRT(cur.subtitles);
        var tmpFile = path.join(os.tmpdir(), 'vh_link_' + Date.now() + '.srt');
        try {
            fs.writeFileSync(tmpFile, content, 'utf8');
        } catch (e) {
            setStatus('临时 srt 写入失败: ' + e.message, 'err');
            return;
        }
        chooseSource(tmpFile, '识别 · ' + (cur.seqName || cur.seqId) + ' · ' + cur.subtitles.length + ' 条', cur);
        // 识别完直接校对：从序列名推断集数并自动填入（不对再手动改）
        var inferred = inferEpisodeFromName(cur.seqName || '');
        if (inferred) {
            el.inpEpisode.value = inferred;
            setStatus('已接收识别字幕「' + (cur.seqName || cur.seqId) + '」' + cur.subtitles.length + ' 条，集数推断为「' + inferred + '」', 'ok');
        } else {
            setStatus('已接收识别字幕「' + (cur.seqName || cur.seqId) + '」' + cur.subtitles.length + ' 条，请选剧本并填集数', 'ok');
        }
        saveMemory();
    }

    // ---------- 台词抽取/对齐（调用 Python 引擎）----------
    async function runCheck() {
        if (!srtPath) { setStatus('请先选择字幕 SRT 文件', 'err'); return; }
        if (!docxPath) { setStatus('请先选择剧本 docx 文件', 'err'); return; }

        var py = detectPython();
        if (!py) { setStatus('未找到 Python，请安装或放到插件 runtime 目录', 'err'); return; }

        var scriptPath = path.join(extRoot, 'py', 'subtitle_check.py');
        if (!fs.existsSync(scriptPath)) { setStatus('找不到字幕校对引擎 py/subtitle_check.py', 'err'); return; }

        var episode = el.inpEpisode.value.trim() || '第一集';
        var outPath = path.join(os.tmpdir(), 'vh_check_' + Date.now() + '.json');

        setStatus('校对中（对齐剧本与字幕词流）...', '');
        el.btnCheck.disabled = true;
        el.btnAICheck.disabled = true;
        el.btnCheck.textContent = '校对中…';
        var revision = sourceRevision;

        var args = [scriptPath, '--docx', docxPath, '--srt', srtPath, '--episode', episode, '--out', outPath];
        try {
            var r = await new Promise(function (resolve) {
                child_process.execFile(py, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
                    function (err, output, errors) {
                        resolve({ stdout: output, stderr: errors || (err && err.message) });
                    });
            });
        } catch (e) {
            if (revision === sourceRevision) setStatus('调用 Python 失败: ' + e.message, 'err');
            return;
        } finally {
            el.btnCheck.disabled = false;
            el.btnAICheck.disabled = false;
            el.btnCheck.textContent = '开始校对';
        }
        if (revision !== sourceRevision) return;

        var stdout = (r.stdout || '').trim();
        var stderr = (r.stderr || '').trim();
        var data = null;
        // 优先读输出文件（避免 stdout 编码问题），失败则解析 stdout
        try {
            if (fs.existsSync(outPath)) data = JSON.parse(fs.readFileSync(outPath, 'utf8'));
        } catch (e) {}
        if (!data) {
            try { data = JSON.parse(stdout); } catch (e) {
                setStatus('引擎输出解析失败' + (stderr ? '：' + stderr.slice(0, 200) : ''), 'err');
                return;
            }
        }

        if (!data.ok) {
            var extra = data.availableEpisodes ? '（可用集数：' + data.availableEpisodes.join('、') + '）' : '';
            setStatus(data.error + extra, 'err');
            return;
        }

        issues = data.issues || [];
        fixedSubs = null;
        checked = {};
        // 默认全不勾（用户先看再打勾）
        resultJsonPath = outPath;
        currentEpisode = data.episode || el.inpEpisode.value.trim() || '';
        saveMemory();
        renderIssues();
        el.applyRow.style.display = issues.length > 0 ? '' : 'none';

        var typeCount = { replace: 0, insert: 0, delete: 0 };
        issues.forEach(function (it) { typeCount[it.type] = (typeCount[it.type] || 0) + 1; });
        setStatus(currentEpisode + ' · 台词 ' + data.dialogueCount + ' 句，字幕 ' + data.srtCount +
            ' 条，发现 ' + issues.length + ' 处差异（替换 ' + (typeCount.replace || 0) +
            ' / 漏词 ' + (typeCount.insert || 0) + ' / 多余 ' + (typeCount.delete || 0) + '）',
            issues.length > 0 ? 'warn' : 'ok');
    }

    // ---------- 渲染差异清单 ----------
    function typeLabel(t) {
        if (t === 'replace') return '听错';
        if (t === 'insert') return '漏词';
        if (t === 'delete') return '多余';
        // AI 复核补充的类型
        if (t === 'ai-asr') return 'AI·听错';
        if (t === 'ai-fluency') return 'AI·不通顺';
        if (t === 'ai-split') return 'AI·断句';
        return t;
    }

    function renderIssues() {
        el.list.innerHTML = '';
        document.getElementById('ckResultCard').hidden = false;
        if (issues.length === 0) {
            el.typeRow.style.display = 'none';
            el.list.innerHTML = '<div class="hint" style="padding:10px;">没有发现差异，字幕与剧本一致 🎉</div>';
            return;
        }
        issues.forEach(function (it, i) {
            var row = document.createElement('div');
            row.className = 'ck-issue ck-' + it.type;
            row.dataset.idx = i;

            var chk = document.createElement('input');
            chk.type = 'checkbox';
            chk.className = 'ck-chk';
            chk.checked = !!checked[i];
            chk.addEventListener('change', function () {
                checked[i] = chk.checked;
                updateApplyBtn();
            });

            var head = document.createElement('div');
            head.className = 'ck-issue-head';
            var tag = document.createElement('span');
            tag.className = 'ck-tag ck-tag-' + it.type;
            tag.textContent = typeLabel(it.type);
            var time = document.createElement('span');
            time.className = 'ck-time';
            time.textContent = (typeof it.subStart === 'number' ? formatTime(it.subStart) : it.subStart || '') +
                ' → ' + (typeof it.subEnd === 'number' ? formatTime(it.subEnd) : it.subEnd || '');
            head.appendChild(chk);
            head.appendChild(tag);
            head.appendChild(time);
            // 定位按钮：跳到 PR 时间轴对应位置（仅从识别板块联动时有 seqId）
            if ((it.subStart || it.subStart === 0) && linkedResult) {
                var seekBtn = document.createElement('button');
                seekBtn.className = 'ck-seek';
                seekBtn.textContent = '▶ 定位';
                seekBtn.title = '跳到时间轴该句位置';
                seekBtn.addEventListener('click', function (ev) {
                    ev.stopPropagation();
                    seekToIssue(i);
                });
                head.appendChild(seekBtn);
            }

            var detail = document.createElement('div');
            detail.className = 'ck-detail';
            detail.textContent = it.detail || '';

            var body = document.createElement('div');
            body.className = 'ck-issue-body';
            // 原文（当前字幕）
            var cur = document.createElement('div');
            cur.className = 'ck-cur';
            cur.innerHTML = '<span class="ck-lbl">当前</span>' + escapeHtml(it.subText || '');
            body.appendChild(cur);

            // AI 判断理由（仅 AI 复核条目有）
            if (it.aiReason) {
                var why = document.createElement('div');
                why.className = 'ck-ai-reason';
                why.textContent = it.aiReason;
                body.appendChild(why);
            }

            // 修正后（仅 replace / insert 有 fixedText）
            if (it.fixedText) {
                var fix = document.createElement('div');
                fix.className = 'ck-fix';
                fix.innerHTML = '<span class="ck-lbl">应为</span>' + escapeHtml(it.fixedText || '');
                body.appendChild(fix);
            } else if (it.type === 'delete') {
                var del = document.createElement('div');
                del.className = 'ck-fix ck-del';
                del.innerHTML = '<span class="ck-lbl">处理</span>删除以上多余字幕条目';
                body.appendChild(del);
            }

            row.appendChild(head);
            row.appendChild(detail);
            row.appendChild(body);
            el.list.appendChild(row);
        });
        // 分类全选按钮：只对存在对应类型的差异显示
        var hasType = { replace: false, insert: false, delete: false };
        issues.forEach(function (it) { if (hasType[it.type] !== undefined) hasType[it.type] = true; });
        el.typeRow.style.display = (hasType.replace || hasType.insert || hasType.delete) ? '' : 'none';
        if (el.btnSelReplace) el.btnSelReplace.style.display = hasType.replace ? '' : 'none';
        if (el.btnSelInsert) el.btnSelInsert.style.display = hasType.insert ? '' : 'none';
        if (el.btnSelDelete) el.btnSelDelete.style.display = hasType.delete ? '' : 'none';
        updateApplyBtn();
    }

    // 分类全选：勾选某一类型的所有差异
    function selectByType(type) {
        issues.forEach(function (it, i) {
            if (it.type === type) checked[i] = true;
        });
        renderIssues();
    }

    // 定位到 PR 时间轴：把播放头跳到该差异项对应字幕的开头
    function seekToIssue(idx) {
        var it = issues[idx];
        if (!it || (!it.subStart && it.subStart !== 0)) return;
        // 拿序列 ID：优先从识别板块联动；否则从记忆/项目面板选中的 srt 无法定位到时间轴
        var seqId = linkedResult && linkedResult.seqId;
        if (!seqId) {
            setStatus('无法定位：请先从「字幕识别」板块联动带入字幕（项目面板选中的 srt 不在时间轴上）', 'warn');
            return;
        }
        var sec = typeof it.subStart === 'number' ? it.subStart : parseTime(it.subStart);
        if (isNaN(sec)) { setStatus('时间解析失败: ' + it.subStart, 'err'); return; }
        csInterface.evalScript('ckSeekToStr(' + JSON.stringify(seqId) + ', ' + sec + ', ' + JSON.stringify(linkedResult.projectPath||'') + ')', function (result) {
            try {
                var data = JSON.parse(result);
                if (data.ok) {
                    setStatus('已跳到时间轴 ' + it.subStart + '（' + sec.toFixed(2) + ' 秒）', 'ok');
                } else {
                    setStatus('定位失败: ' + (data.error || result), 'err');
                }
            } catch (e) {
                setStatus('定位失败: ' + result, 'err');
            }
        });
    }

    function updateApplyBtn() {
        var n = 0;
        Object.keys(checked).forEach(function (k) { if (checked[k]) n++; });
        el.btnApply.textContent = '应用修正 (' + n + ')';
        el.btnSelectAll.textContent = n && n === issues.length ? '取消全选' : '全选';
        el.btnApply.disabled = n === 0;
    }

    // ---------- 计算修正后的字幕（纯函数：不改状态、不写回）----------
    // 返回 { subs: 修正后字幕数组, deletedCount, editCount, baseName }
    function computeFixedSubs() {
        var picked = [];
        Object.keys(checked).forEach(function (k) {
            if (checked[k]) picked.push(parseInt(k, 10));
        });
        if (picked.length === 0) return null;

        var cur = selectedResult();
        var subs = null;
        if (cur && cur.subtitles && cur.subtitles.length > 0) {
            subs = cur.subtitles.map(function (s) { return { start: s.start, end: s.end, text: s.text }; });
        } else {
            try { subs = parseSRT(fs.readFileSync(srtPath, 'utf8')); }
            catch (e) { return { error: '读取字幕失败：' + e.message }; }
        }
        if (!subs || subs.length === 0) return { error: '没有可用的字幕数据' };

        var deletes = {};
        var edits = {};
        picked.forEach(function (idx) {
            var it = issues[idx];
            if (!it) return;
            if (it.type === 'delete') {
                (it.subIdxs || [it.subIdx]).forEach(function (si) { deletes[si] = true; });
            } else if (it.fixedText) {
                edits[it.subIdx] = it.fixedText;
            }
        });

        var newSubs = [];
        subs.forEach(function (s, i) {
            if (deletes[i]) return;
            var copy = { start: s.start, end: s.end, text: s.text };
            if (edits[i] !== undefined) copy.text = edits[i];
            newSubs.push(copy);
        });
        if (dict.length > 0) {
            newSubs.forEach(function (s) { s.text = applyDictToText(s.text); });
        }
        var seqName = (cur && cur.seqName) ? cur.seqName : '';
        return {
            subs: newSubs,
            deletedCount: subs.length - newSubs.length,
            editCount: Object.keys(edits).length,
            seqName: seqName,
            projectPath: cur && cur.projectPath || '',
            seqId: cur ? cur.seqId : ''
        };
    }

    // ---------- 应用修正：修改内存字幕 + 生成新 SRT + 回写 ----------
    function applyChecked() {
        var r = computeFixedSubs();
        if (!r) { setStatus('请先勾选要应用的差异', 'err'); return; }
        if (r.error) { setStatus(r.error, 'err'); return; }
        var newSubs = r.subs;

        fixedSubs = newSubs;

        // 生成新 SRT 并回写激活序列（传正确的 seqId，避免写到别的序列）
        var srtContent = toSRT(newSubs);
        var payloadJson = JSON.stringify({ outputDir: window.__vhAudioOut ? window.__vhAudioOut.getDir('sub') : '', projectPath:r.projectPath, srt: srtContent, seqName: r.seqName, nameSuffix: '修正' });
        var setScript = 'wsWriteBackPayload = ' + payloadJson + ';';

        setStatus('正在回写字幕轨...', '');
        var revision = sourceRevision;
        csInterface.evalScript(setScript + 'wsWriteBackStr(' + JSON.stringify(r.seqId) + ')', function (result) {
                if (revision !== sourceRevision) return;
                try {
                    var data = JSON.parse(result);
                    if (data.ok) {
                        syncLinkedResult(linkedResult, newSubs);
                        setStatus('已应用 ' + r.deletedCount + ' 处删除 + ' + r.editCount + ' 处改写，回写完成（' + data.fileName + '）', 'ok');
                        clearAfterApply();
                    } else {
                        setStatus('回写失败，可导出修正 SRT：' + (data.error || result), 'err');
                    }
                } catch (e) {
                    setStatus('回写解析失败: ' + result, 'err');
                }
        });
    }

    // 应用/导出后清理：清差异清单、复位按钮，方便进下一集
    function clearAfterApply() {
        document.getElementById('ckResultCard').hidden = true;
        issues = [];
        checked = {};
        fixedSubs = null;
        el.list.innerHTML = '';
        el.summary.textContent = '';
        el.applyRow.style.display = 'none';
        el.typeRow.style.display = 'none';
        el.btnApply.textContent = '应用选中的修正';
        el.btnApply.disabled = true;
        el.btnSelectAll.textContent = '全选';
    }

    // ---------- 导出修正后的 SRT（不写回 PR，只出文件）----------
    function exportFixedSrt() {
        // 优先用最近一次应用修正后的结果；否则按当前勾选计算
        var subs = fixedSubs;
        var deletedCount = 0, editCount = 0;
        if (!subs) {
            var r = computeFixedSubs();
            if (!r) { setStatus('请先勾选要导出的差异', 'err'); return; }
            if (r.error) { setStatus(r.error, 'err'); return; }
            subs = r.subs;
            deletedCount = r.deletedCount;
            editCount = r.editCount;
        }
        var content = toSRT(subs);
        var base = (currentEpisode || '字幕') + '_修正';
        var result;
        try {
            result = window.cep.fs.showSaveDialogEx('导出修正后的字幕', '', ['.srt'], base, '', '保存', '文件名');
        } catch (e) {
            setStatus('打开保存对话框失败: ' + e.message, 'err');
            return;
        }
        var p = result && result.data;
        if (p) {
            try {
                fs.writeFileSync(p, content, 'utf8');
                setStatus('已导出修正 SRT：' + p + (deletedCount || editCount ? '（删 ' + deletedCount + ' / 改 ' + editCount + '）' : ''), 'ok');
            } catch (e) {
                setStatus('导出失败: ' + e.message, 'err');
            }
        }
    }

    // ---------- 只套用字典（不校对，仅敏感词替换）----------
    function applyDictOnly() {
        if (dict.length === 0) { setStatus('字典为空，请先添加替换规则', 'err'); return; }
        var cur = selectedResult();
        var subs = null;
        var seqName = '';
        var seqId = '';
        if (cur && cur.subtitles && cur.subtitles.length > 0) {
            subs = cur.subtitles.map(function (s) { return { start: s.start, end: s.end, text: s.text }; });
            seqName = cur.seqName || '';
            seqId = cur.seqId || '';
        } else if (srtPath) {
            try { subs = parseSRT(fs.readFileSync(srtPath, 'utf8')); }
            catch (e) { setStatus('读取字幕失败：' + e.message, 'err'); return; }
        }
        if (!subs || subs.length === 0) { setStatus('没有可用的字幕数据', 'err'); return; }
        var newSubs = subs.map(function (s) { return { start: s.start, end: s.end, text: applyDictToText(s.text) }; });
        // 回写 PR
        var srtContent = toSRT(newSubs);
        var payloadJson = JSON.stringify({ outputDir: window.__vhAudioOut ? window.__vhAudioOut.getDir('sub') : '', projectPath:(cur&&cur.projectPath)||'', srt: srtContent, seqName: seqName, nameSuffix: '字典' });
        var setScript = 'wsWriteBackPayload = ' + payloadJson + ';';
        setStatus('正在套用字典并回写...', '');
        var revision = sourceRevision;
        csInterface.evalScript(setScript + 'wsWriteBackStr(' + JSON.stringify(seqId) + ')', function (result) {
                if (revision !== sourceRevision) return;
                try {
                    var data = JSON.parse(result);
                    if (data.ok) {
                        syncLinkedResult(cur, newSubs);
                        fixedSubs = newSubs;
                        setStatus('已套用 ' + dict.length + ' 条替换规则并回写（' + data.fileName + '）', 'ok');
                    } else {
                        setStatus('字典已套用但回写失败: ' + (data.error || result), 'err');
                    }
                } catch (e) {
                    setStatus('回写解析失败: ' + result, 'err');
                }
        });
    }

    // ---------- 英译中（剧情参考）：调共享的本地翻译引擎 translate.js----------
    var transBusy = false;

    function translateToChinese() {
        runTranslate('zh');
    }

    function importBilingual() {
        runTranslate('bilingual');
    }

    // mode: 'zh' 只中文 | 'bilingual' 中英双语（同一字幕条，英文在上中文在下）
    function runTranslate(mode) {
        if (transBusy) { setStatus('翻译进行中，请稍候…', 'warn'); return; }
        var trans = window.__translateBridge;
        if (!trans) { setStatus('翻译引擎未加载（translate.js）', 'err'); return; }

        var cur = selectedResult();
        var subs = null;
        var seqId = '';
        var seqName = '';
        if (cur && cur.subtitles && cur.subtitles.length > 0) {
            subs = cur.subtitles.map(function (s) { return { start: s.start, end: s.end, text: s.text }; });
            seqId = cur.seqId || '';
            seqName = cur.seqName || '';
        } else if (fixedSubs && fixedSubs.length > 0) {
            subs = fixedSubs.map(function (s) { return { start: s.start, end: s.end, text: s.text }; });
            seqName = currentEpisode || '';
        } else if (srtPath) {
            try {
                subs = parseSRT(fs.readFileSync(srtPath, 'utf8'));
            } catch (e) {
                setStatus('读取 srt 失败: ' + e.message, 'err');
                return;
            }
            seqName = currentEpisode || '';
        }
        if (!subs || subs.length === 0) { setStatus('没有可翻译的字幕（先选字幕或完成校对）', 'err'); return; }
        if (!seqName) seqName = '字幕';

        var targetBtn = mode === 'bilingual' ? el.btnBilingual : el.btnTranslate;
        var suffix = mode === 'bilingual' ? '双语' : '中文';
        var label = targetBtn.textContent;
        var revision = sourceRevision;

        transBusy = true;
        targetBtn.disabled = true;
        targetBtn.textContent = '翻译中 0/' + subs.length + '…';

        trans.runTranslate(subs, mode, function (done, total) {
            targetBtn.textContent = '本机翻译 ' + done + '/' + total + '…';
        }, function (err, res) {
            if (err || revision !== sourceRevision) {
                transBusy = false;
                targetBtn.disabled = false;
                targetBtn.textContent = label;
                if (revision !== sourceRevision) return;
                setStatus('翻译失败: ' + err.message, 'err');
                return;
            }
            var outSubs = res.outSubs;
            var failCount = res.failCount;

            var srtContent = toSRT(outSubs);
            var payloadJson = JSON.stringify({ outputDir: window.__vhAudioOut ? window.__vhAudioOut.getDir('sub') : '', projectPath:(cur&&cur.projectPath)||'', srt: srtContent, seqName: seqName, nameSuffix: suffix });
            var setScript = 'wsWriteBackPayload = ' + payloadJson + ';';
            setStatus('正在回写' + suffix + '轨...', '');
            csInterface.evalScript(setScript + 'wsWriteBackStr(' + JSON.stringify(seqId) + ')', function (result) {
                    transBusy = false;
                    targetBtn.disabled = false;
                    targetBtn.textContent = label;
                    if (revision !== sourceRevision) return;
                    try {
                        var data = JSON.parse(result);
                        if (data.ok) {
                            var note = failCount > 0 ? '（' + failCount + ' 条失败保留英文）' : '';
                            setStatus('已翻译 ' + outSubs.length + ' 条并回写' + suffix + '轨（' + data.fileName + '）' + note, 'ok');
                        } else {
                            setStatus('翻译完成但回写失败: ' + (data.error || result), 'err');
                        }
                    } catch (e) {
                        setStatus('回写解析失败: ' + result, 'err');
                    }
            });
        });
    }

    // ---------- 事件 ----------
    // 环境不完整时给出明确提示，而不是让按钮点了没反应
    if (nodeMissing) {
        try { setStatus('当前环境缺少 Node 支持，字幕校对不可用（请从 PR 里打开插件）', 'err'); } catch (e3) {}
    }

    el.btnPickSelected.addEventListener('click', pickSelectedSrt);
    document.getElementById('ckFromResult').addEventListener('click', ingestFromSubtitle);

    el.btnPickSrt.addEventListener('click', function () {
        pickFile('srt').then(function (p) {
            if (p) {
                var name = path.basename(p);
                chooseSource(p, name);
                var inferred = inferEpisodeFromName(name);
                if (inferred) el.inpEpisode.value = inferred;
                saveMemory();
                setStatus('已选择 ' + name + (inferred ? ' · ' + inferred : ''), 'ok');
            }
        });
    });

    el.btnPickDocx.addEventListener('click', function () {
        renderScriptPicker();
    });
    // 手动找文件（保留原目录扫描能力，作为兜底）
    var browseLink = document.getElementById('ckDocxBrowse');
    if (browseLink) {
        browseLink.addEventListener('click', function () {
            pickDocxDir();
        });
    }

    el.btnCheck.addEventListener('click', runCheck);
    if (el.btnAICheck) el.btnAICheck.addEventListener('click', runAICheck);
    if (el.aiStop) el.aiStop.addEventListener('click', function () {
        if (window.__vhAICheck && window.__vhAICheck.stop) window.__vhAICheck.stop();
        el.aiProgress.textContent = '已停止';
        el.btnAICheck.disabled = false;
        el.btnRun.disabled = false;
        el.aiStop.style.display = 'none';
    });
    el.btnApply.addEventListener('click', applyChecked);
    el.btnDictOnly.addEventListener('click', applyDictOnly);
    el.btnExportFixed.addEventListener('click', exportFixedSrt);
    el.btnTranslate.addEventListener('click', translateToChinese);
    el.btnBilingual.addEventListener('click', importBilingual);
    el.btnSelReplace.addEventListener('click', function () { selectByType('replace'); });
    el.btnSelInsert.addEventListener('click', function () { selectByType('insert'); });
    el.btnSelDelete.addEventListener('click', function () { selectByType('delete'); });

    // 替换字典：添加
    el.dictAdd.addEventListener('click', function () {
        var from = el.dictFrom.value.trim();
        var to = el.dictTo.value.trim();
        if (!from) { setStatus('请填写「原词」', 'warn'); return; }
        if (!to) { setStatus('请填写「替换为」', 'warn'); return; }
        // 去重（同 from 覆盖）
        var existed = false;
        dict.forEach(function (d) {
            if (d.from.toLowerCase() === from.toLowerCase()) { d.to = to; existed = true; }
        });
        if (!existed) dict.push({ from: from, to: to });
        saveDict();
        renderDict();
        el.dictFrom.value = '';
        el.dictTo.value = '';
        setStatus('已添加替换规则：' + from + ' → ' + to, 'ok');
    });

    // 打开字典文件（用系统默认程序，方便批量编辑）
    el.dictOpen.addEventListener('click', function () {
        try {
            saveDict();
            child_process.exec('start "" "' + dictFile + '"');
        } catch (e) {
            setStatus('打开字典文件失败: ' + e.message, 'err');
        }
    });
    // 重新加载（外部编辑后重新读入）
    el.dictReload.addEventListener('click', function () {
        loadDict();
        renderDict();
        setStatus('已重新加载字典（' + dict.length + ' 条）', 'ok');
    });
    // 折叠/展开列表
    el.dictToggle.addEventListener('click', function () {
        dictCollapsed = !dictCollapsed;
        renderDict();
    });
    // 搜索（实时过滤）
    el.dictSearch.addEventListener('input', function () {
        dictSearchKey = el.dictSearch.value.trim();
        renderDict();
    });

    el.btnSelectAll.addEventListener('click', function () {
        var all = issues.some(function (_, i) { return !checked[i]; });
        checked = {};
        if (all) issues.forEach(function (_, i) { checked[i] = true; });
        renderIssues();
        el.btnSelectAll.textContent = all ? '取消全选' : '全选';
    });

    // 初始化
    setStatus('选好字幕和剧本，输入集数后按回车校对。', '');
    document.getElementById('ckResultCard').hidden = true;
    el.applyRow.style.display = 'none';
    if (el.typeRow) el.typeRow.style.display = 'none';
    loadDict();
    renderDict();
    loadMemory();
    refreshBadges();
    // 集数输入时记忆
    el.inpEpisode.addEventListener('input', function () {
        invalidateCheck();
        saveMemory();
        setStatus('按回车校对当前集。', '');
    });
    el.inpEpisode.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || event.repeat) return;
        event.preventDefault();
        event.stopPropagation();
        el.btnCheck.click();
    });

    // 暴露给「字幕识别」板块联动调用：接收识别字幕并切到校对 tab
    window.__checkIngest = function () {
        ingestFromSubtitle();
        if (window.__atSwitchTab) window.__atSwitchTab('check');
    };
    // 暴露给「字幕识别」板块：字典高亮预览（屏蔽词命中标红）
    window.__dictBridge = {
        highlight: highlightDict
    };
})();
