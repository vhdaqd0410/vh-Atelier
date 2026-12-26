// vh-Atelier 板块三.4：音乐库（Resonic 式本地音乐浏览器）
// 布局：左文件夹树(逐层展开) + 右列表(带波形) + 底部统一播放条
// 交互：点波形/行从指针处播放（Resonic 逻辑）；双击插入时间线；拖拽到 PR；点歌名导入素材箱
// 性能：目录结构缓存 + 波形 peaks 本地索引缓存（避免重复解码整曲）
(function () {
    var csInterface = new CSInterface();
    var fs = require('fs');
    var path = require('path');
    var childProcess = require('child_process');

    var extRoot = csInterface.getSystemPath(SystemPath.EXTENSION);
    var collectDir = path.join(extRoot, 'collect');
    var favsFile = path.join(collectDir, 'musiclib_favs.json');
    var treeCacheFile = path.join(collectDir, 'musiclib_tree.json');   // 目录结构+文件列表

    // 排除目录：右键子文件夹可排除，扫描时跳过（存 collect/，升级不丢）
    var excl = (window.__vhExclude && window.__vhExclude.mount)
        ? window.__vhExclude.mount({ scope: 'musiclib', collectDir: collectDir }) : null;
    var peaksFile = path.join(collectDir, 'musiclib_peaks.json');      // 波形峰值索引 {path: {dur, peaks, ext, mtime}}

    var AUDIO_EXTS = ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'aiff', 'aif', 'wma'];
    var ITEM_H = 56;          // 须与 CSS .mllib-item height 一致
    var WINDOW_PAD = 10;
    var PEAKS_SAMPLES = 1200;  // 波形峰值采样点数（每条）
    var PEAKS_CACHE_MAX = 600; // peaks 缓存文件数上限（超出丢最旧的，防无限膨胀）

    // ---------- 状态 ----------
    var fileByPath = {};      // fullPath -> file
    var visibleFiles = [];    // 当前目录下过滤后的文件
    var visibleIdx = {};
    var renderedMap = {};
    var favSet = {};
    var playingPath = null;
    var ML_MEM_KEY = 'vh_musiclib_lastplay';   // {path,name,dir,sec}
    var _mlTick = 0;   // 当前播放文件 fullPath
    var curWs = null;         // 当前活动 wavesurfer（只在播放项上建）
    var curWsPath = null;
    var muted = false;
    var pendingPlay = null;  // 只保留最后一次等待解码的试听
    var activeItem = null;    // 当前播放对应的行 DOM
    var curDir = '';          // 树当前选中目录（绝对路径）
    var allDirs = [];         // 全部目录树节点 {abs, name, rel, depth, parent}
    var dirChildren = {};     // absDir -> 直接子目录数组
    var dirMusic = {};        // absDir -> 该目录下(仅直接层)音乐文件
    var busy = false;
    var rootDir = '';
    var treeRoot = null;
    var favFilter = false;
    var searchWholeLibrary = false;
    var searchTimer = null;
    var composing = false;
    var sortKey = 'ctime';     // ctime/name/mtime/size/type
    var sortAsc = false;       // 默认降序（ctime 降序 = 新创建的在前）

    var el = {
        dir: document.getElementById('mllibDir'),
        browse: document.getElementById('btnMllibBrowse'),
        scan: document.getElementById('btnMllibScan'),
        search: document.getElementById('mllibSearch'),
        sort: document.getElementById('mllibSort'),
        sortDir: document.getElementById('btnMllibSortDir'),
        tree: document.getElementById('mllibTree'),
        list: document.getElementById('mllibList'),
        spacer: document.getElementById('mllibSpacer'),
        empty: document.getElementById('mllibEmpty'),
        count: document.getElementById('mllibCount'),
        status: document.getElementById('mllibStatus'),
        player: document.getElementById('mllibPlayer'),
        playBtn: document.getElementById('btnMlPlay'),
        prevBtn: document.getElementById('btnMlPrev'),
        nextBtn: document.getElementById('btnMlNext'),
        volBtn: document.getElementById('btnMlVol'),
        volSlider: document.getElementById('mlpVol'),
        seek: document.getElementById('mlpSeek'),
        seekFill: document.getElementById('mlpSeekFill'),
        curT: document.getElementById('mlpCur'),
        durT: document.getElementById('mlpDur'),
        pTitle: document.getElementById('mlpTitle'),
        pSub: document.getElementById('mlpSub'),
        ctxMenu: document.getElementById('mllibContextMenu')
    };

    // ================= 基础工具 =================
    function log(msg) {
        try {
            console.log('[vh-musiclib] ' + msg);
            var logFile = path.join(collectDir, 'musiclib.log');
            if (!fs.existsSync(path.dirname(logFile))) { try { fs.mkdirSync(path.dirname(logFile), { recursive: true }); } catch (e) {} }
            fs.appendFileSync(logFile, new Date().toISOString() + ' ' + msg + '\n', 'utf8');
        } catch (e) {}
    }
    function setStatus(msg, type) {
        if (!el.status) return;
        el.status.textContent = msg || '';
        el.status.className = type || '';
    }
    function formatDur(sec) {
        if (!isFinite(sec) || sec < 0) return '0:00';
        var m = Math.floor(sec / 60);
        var s = Math.floor(sec % 60);
        return m + ':' + (s < 10 ? '0' + s : s);
    }
    function isMusicFile(name) {
        var ext = path.extname(name).replace('.', '').toLowerCase();
        return AUDIO_EXTS.indexOf(ext) >= 0;
    }

    // ================= 收藏 =================
    function loadFavs() {
        try {
            if (fs.existsSync(favsFile)) {
                var arr = JSON.parse(fs.readFileSync(favsFile, 'utf8'));
                if (Array.isArray(arr)) { favSet = {}; arr.forEach(function (p) { favSet[p] = true; }); }
            }
        } catch (e) { favSet = {}; }
    }
    function saveFavs() {
        try {
            if (!fs.existsSync(collectDir)) fs.mkdirSync(collectDir, { recursive: true });
            fs.writeFileSync(favsFile, JSON.stringify(Object.keys(favSet), null, 2), 'utf8');
        } catch (e) { setStatus('收藏保存失败: ' + e.message, 'err'); }
    }
    function isFav(p) { return !!favSet[p]; }
    function toggleFav(p) {
        if (favSet[p]) delete favSet[p]; else favSet[p] = true;
        saveFavs();
    }

    // ================= 扫描构建目录树 =================
    var scanVersion = 0;
    function* buildTree(root, refreshing) {
        var rootNode = { abs: root, name: path.basename(root) || root, depth: 0, children: [], parent: null, dirs: 0, files: 0 };
        var stack = [rootNode];
        while (stack.length) {
            var node = stack.pop();
            yield;
            var items;
            try { items = fs.readdirSync(node.abs, { withFileTypes: true }); }
            catch (e) { if (node === rootNode || refreshing) throw e; continue; }
            var music = [];
            for (var i = 0; i < items.length; i++) {
                if (i % 64 === 63) yield;
                var it = items[i];
                if (it.isDirectory()) {
                    var dn = path.join(node.abs, it.name);
                    var child = { abs: dn, name: it.name, depth: node.depth + 1, children: [], parent: node, dirs: 0, files: 0 };
                    node.children.push(child);
                    // 被排除的目录：保留节点可见（便于右键取消排除），但不递归、不计文件
                    if (excl && excl.isDirectly(dn)) child.__excluded = true;
                    else stack.push(child);
                } else if (it.isFile() && isMusicFile(it.name)) {
                    var fp = path.join(node.abs, it.name);
                    var st = null;
                    try { st = fs.statSync(fp); } catch (e) {}
                    music.push({
                        name: it.name,
                        fullPath: fp,
                        ext: path.extname(it.name).replace('.', '').toLowerCase(),
                        dir: node.abs,
                        ctime: st ? (st.birthtimeMs || st.ctimeMs || 0) : 0,
                        mtime: st ? (st.mtimeMs || 0) : 0,
                        size: st ? (st.size || 0) : 0
                    });
                }
            }
            node.music = music;
            node.files = music.length;
        }
        // 回填 dirs/files 计数
        (function count(n) {
            for (var i = 0; i < n.children.length; i++) { count(n.children[i]); n.dirs += n.children[i].dirs + 1; n.files += n.children[i].files; }
        })(rootNode);
        return rootNode;
    }

    function scanAndCache(dirPath, refreshing) {
        if (dirPath !== rootDir) return;
        var ticket = ++scanVersion, walk = buildTree(dirPath, refreshing), t0 = Date.now();
        setStatus('正在扫描 ' + dirPath + ' ...', '');
        setTimeout(function advance() {
            if (ticket !== scanVersion || dirPath !== rootDir) return;
            try {
                var end = Date.now() + 12, step;
                do { step = walk.next(); } while (!step.done && Date.now() < end);
                if (!step.done) { setTimeout(advance, 5); return; }
                var root = step.value;
                rootDir = dirPath;
                treeRoot = root;
                flattenTree(root);
                // 写缓存 v3：dirs 全量 + music 用 dirs 下标(di)引用父目录，避免重复 6 万次全路径
                // 结构: { v:3, root, dirs:[{a,n,d,p}...], music:[{di,n,c,t,s}...] }  e 由文件名后缀推
                var slim = { v: 3, root: dirPath, dirs: [], music: [] };
                var dirIdx = {};
                allDirs.forEach(function (d, i) {
                    dirIdx[d.abs] = i;
                    slim.dirs.push({ a: d.abs, n: d.name, d: d.depth, p: d.parent ? d.parent.abs : null });
                });
                allDirs.forEach(function (d) {
                    var di = dirIdx[d.abs];
                    (d.music || []).forEach(function (m) {
                        slim.music.push({ di: di, n: m.name, c: Math.round(m.ctime || 0), t: Math.round(m.mtime || 0), s: m.size || 0 });
                    });
                });
                try {
                    if (!fs.existsSync(collectDir)) fs.mkdirSync(collectDir, { recursive: true });
                    if (window.VHLibraryRefresh) window.VHLibraryRefresh.save(treeCacheFile,slim);
                    else fs.writeFileSync(treeCacheFile, JSON.stringify(slim), 'utf8');
                } catch (e) {}
                log('scan done ' + dirPath + ' dirs=' + allDirs.length + ' music=' + slim.music.length + ' in ' + (Date.now() - t0) + 'ms');
                renderTree();
                // selectDir 会写入偏好，先选根目录会覆盖原子目录。
                if (!restoreMlCurDir()) selectDir(dirPath);
                setStatus('扫描完成：' + allDirs.length + ' 个文件夹，' + slim.music.length + ' 首音乐', 'ok');
            } catch (e) {
                setStatus('扫描出错: ' + e.message, 'err');
                log('scan error ' + e.message);
            }
        }, 30);
    }

    function loadTreeCache(dirPath) {
        try {
            if (!fs.existsSync(treeCacheFile)) return false;
            var c = JSON.parse(fs.readFileSync(treeCacheFile, 'utf8'));
            if (!c || c.v !== 3 || c.root !== dirPath || !Array.isArray(c.dirs)) return false;
            // 重建树节点
            var nodeByAbs = {};
            var rootNode = null;
            c.dirs.forEach(function (d) {
                var n = { abs: d.a, name: d.n, depth: d.d, parent: null, children: [], music: [], dirs: 0, files: 0 };
                nodeByAbs[d.a] = n;
                if (!rootNode || d.d === 0) rootNode = n;
            });
            if (!rootNode) return false;
            // 重建父子
            c.dirs.forEach(function (d) {
                var n = nodeByAbs[d.a];
                if (d.p && nodeByAbs[d.p]) { n.parent = nodeByAbs[d.p]; nodeByAbs[d.p].children.push(n); }
            });
            // 挂音乐：music.di 是 dirs 数组下标（v3），父目录 = c.dirs[di].a
            var byPath = {};
            c.music.forEach(function (m) {
                var dd = c.dirs[m.di];
                if (!dd) return;
                var n = nodeByAbs[dd.a];
                if (!n) return;
                var full = path.join(dd.a, m.n);
                var f = { name: m.n, fullPath: full, ext: path.extname(m.n).replace('.', '').toLowerCase(), dir: dd.a, ctime: m.c || 0, mtime: m.t || 0, size: m.s || 0 };
                if (!n.music) n.music = [];
                n.music.push(f);
                byPath[full] = f;
            });
            // 应用「排除目录」：缓存可能是排除之前生成的，这里清空被排除的子树
            try { if (excl) excl.applyToTree(rootNode); } catch (e) {}
            // 计数
            (function count(n) {
                n.files = (n.music || []).length;
                for (var i = 0; i < n.children.length; i++) { count(n.children[i]); n.dirs += n.children[i].dirs + 1; n.files += n.children[i].files; }
            })(rootNode);
            // 检查根目录还在
            if (!fs.existsSync(rootNode.abs)) return false;
            rootDir = dirPath;
            treeRoot = rootNode;
            flattenTree(rootNode);
            return true;
        } catch (e) { return false; }
    }

    function flattenTree(root) {
        allDirs = [];
        dirChildren = {};
        fileByPath = Object.create(null);
        (function walk(n) {
            allDirs.push(n);
            (n.music || []).forEach(function (file) { fileByPath[file.fullPath] = file; });
            if (!dirChildren[n.abs]) dirChildren[n.abs] = [];
            n.children.forEach(function (c) { dirChildren[n.abs].push(c); walk(c); });
        })(root);
    }

    // ================= 文件夹树渲染 =================
    function renderTree() {
        el.tree.innerHTML = '';
        if (!treeRoot) return;
        (function walk(n) {
            var row = document.createElement('div');
            row.className = 'tnode' + (n.__excluded ? ' excluded' : '');
            row.style.paddingLeft = (6 + n.depth * 14) + 'px';
            var hasKids = n.children.length > 0;
            var caret = document.createElement('span');
            caret.className = 'caret';
            caret.textContent = hasKids ? '▶' : '';
            var ico = document.createElement('span');
            ico.className = 'tico';
            ico.textContent = n.__excluded ? '🚫' : (n.depth === 0 ? '📀' : (hasKids ? '📁' : '📂'));
            var lbl = document.createElement('span');
            lbl.className = 'tlabel';
            lbl.textContent = n.depth === 0 ? (path.basename(n.abs) || n.abs) : n.name;
            lbl.title = n.abs;
            var cnt = document.createElement('span');
            cnt.className = 'tcnt';
            cnt.textContent = n.files > 0 ? String(n.files) : '';
            row.appendChild(caret); row.appendChild(ico); row.appendChild(lbl); row.appendChild(cnt);
            row.__node = n;
            // 行点击：选中目录并自动展开其子层；若点在 caret 上则只切换展开/收起
            row.addEventListener('click', function (ev) {
                ev.stopPropagation();
                if (ev.target && ev.target.classList && ev.target.classList.contains('caret')) {
                    n.__open = !n.__open;
                    collapseRender();
                    return;
                }
                // 选中 + 若含子目录且未展开则展开一层
                if (n.children.length && !n.__open) n.__open = true;
                collapseRender();
                selectDir(n.abs);
            });
            // 右键：排除 / 取消排除该文件夹
            row.addEventListener('contextmenu', function (ev) {
                ev.preventDefault();
                ev.stopPropagation();
                showDirContextMenu(ev, n);
            });
            el.tree.appendChild(row);
            n.children.forEach(walk);
        })(treeRoot);
        collapseRender();
    }

    function collapseRender() {
        if (!treeRoot) return;
        if (treeRoot.__open !== false) treeRoot.__open = true;
        var rows = Array.prototype.slice.call(el.tree.querySelectorAll('.tnode'));
        rows.forEach(function (r) {
            var n = r.__node;
            if (!n) return;
            var show = true;
            var p = n.parent;
            while (p) { if (!p.__open) { show = false; break; } p = p.parent; }
            r.style.display = show ? '' : 'none';
            var caret = r.querySelector('.caret');
            if (caret) caret.textContent = (n.children.length && n.__open) ? '▼' : (n.children.length ? '▶' : '');
            r.classList.toggle('sel', show && n.abs === curDir);
        });
    }

    // ================= 目录选择 =================
    // 恢复上次浏览的目录（sfx 同款逻辑）：大小写不敏感 + 找不到时逐级向上找最近存在的祖先
    function restoreMlCurDir() {
        var savedCur = '';
        try { savedCur = localStorage.getItem('mllibCurDir') || ''; } catch (e) {}
        if (!savedCur || !rootDir) return;
        var normRoot = path.normalize(rootDir).toLowerCase();
        var probe = path.normalize(savedCur);
        if (probe.toLowerCase().indexOf(normRoot) !== 0) return;
        if (probe.toLowerCase() === normRoot) return;
        var node = null;
        while (probe && probe.length >= path.normalize(rootDir).length) {
            var n = findNode(probe) || allDirs.find(function (entry) {
                return path.normalize(entry.abs).toLowerCase() === probe.toLowerCase();
            });
            if (n) { node = n; break; }
            var parentDir = path.dirname(probe);
            if (parentDir === probe) break;
            probe = parentDir;
        }
        if (node && !node.__excluded) {
            selectDir(node.abs);
            return true;
        }
    }
    // 分类目录本身没放音频时，直接浏览其子目录；有直属曲目时保留原有单层浏览。
    var includesChildren = false;
    function filesForNode(node) {
        includesChildren=false;
        if (!node || node.__excluded) return [];
        var list=(node.music || []).slice();
        if (!list.length) {
            (function walkChildren(parent) {
                (parent.children || []).forEach(function (child) {
                    if (child.__excluded) return;
                    (child.music || []).forEach(function (file) {list.push(file);});
                    walkChildren(child);
                });
            })(node);
            includesChildren=!!list.length;
        }
        return list;
    }
    function selectDir(abs) {
        if (!abs) return;
        curDir = abs;
        try { localStorage.setItem('mllibCurDir', abs); } catch (e) {}
        // 展开祖先
        var n = findNode(abs);
        if (n) { var p = n.parent; while (p) { p.__open = true; p = p.parent; } }
        collapseRender();
        // 载入选中目录的音乐，保留真实路径供波形、拖动和插入使用。
        var files = [];
        if (n) {
            files = filesForNode(n);
            files.forEach(function (m) { fileByPath[m.fullPath] = m; });
        }
        visibleDirFiles = files;
        setVisibleFiles(currentFiltered(files));
    }

    var visibleDirFiles = [];

    function findNode(abs) {
        if (!treeRoot) return null;
        var out = null;
        (function w(n) { if (n.abs === abs) { out = n; return; } for (var i = 0; i < n.children.length && !out; i++) w(n.children[i]); })(treeRoot);
        return out;
    }

    // ================= 列表过滤 =================
    function sortFiles(files) {
        var key = sortKey;
        var dirMul = sortAsc ? 1 : -1;
        files = files.slice().sort(function (a, b) {
            var r = 0;
            if (key === 'name') {
                r = a.name.toLowerCase() < b.name.toLowerCase() ? -1 : (a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0);
            } else if (key === 'type') {
                r = (a.ext < b.ext ? -1 : (a.ext > b.ext ? 1 : 0)) || (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1);
            } else {
                var va = key === 'size' ? (a.size || 0) : (a.ctime || a.mtime || 0);
                var vb = key === 'size' ? (b.size || 0) : (b.ctime || b.mtime || 0);
                if (key === 'mtime') { va = a.mtime || 0; vb = b.mtime || 0; }
                r = (va < vb) ? -1 : (va > vb ? 1 : 0);
                if (r === 0) r = a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1;
            }
            return r * dirMul;
        });
        return files;
    }

    function currentFiltered(files) {
        var kw = el.search.value.trim().toLowerCase();
        if (searchWholeLibrary) {
            files = [];
            allDirs.forEach(function (dir) {
                if (!dir.__excluded && dir.music) dir.music.forEach(function (file) { files.push(file); });
            });
        }
        if (favFilter) files = files.filter(function (f) { return isFav(f.fullPath); });
        if (searchWholeLibrary && path.isAbsolute(kw)) {
            var exact = path.normalize(kw);
            return files.filter(function(f){return path.normalize(f.fullPath).toLowerCase()===exact;});
        }
        if (kw) {
            var parts = kw.replace(/[\\/]/g,path.sep).split(/\s+/);
            files = files.filter(function (f) {
                var text = (searchWholeLibrary || includesChildren ? f.dir + path.sep : '') + path.basename(f.name, path.extname(f.name));
                var lower = text.toLowerCase();
                return parts.every(function (word) { return lower.indexOf(word) >= 0; });
            });
        }
        return sortFiles(files);
    }

    function syncSortUI() {
        if (el.sort) el.sort.value = sortKey;
        if (el.sortDir) {
            var labels = { ctime: '新→旧', mtime: '新→旧', size: '大→小', name: 'Z→A', type: 'Z→A' };
            var ascLabels = { ctime: '旧→新', mtime: '旧→新', size: '小→大', name: 'A→Z', type: 'A→Z' };
            el.sortDir.textContent = (sortAsc ? '↑ ' : '↓ ') + (sortAsc ? (ascLabels[sortKey] || '升序') : (labels[sortKey] || '降序'));
        }
    }

    // ================= 虚拟列表 =================
    function setVisibleFiles(list) {
        clearTimeout(searchTimer);
        visibleFiles = list;
        visibleIdx = {};
        visibleFiles.forEach(function (f, i) { visibleIdx[f.fullPath] = i; });
        unmountAll();
        el.spacer.style.height = (visibleFiles.length * ITEM_H) + 'px';
        el.empty.style.display = visibleFiles.length === 0 ? '' : 'none';
        var scope = searchWholeLibrary ? '全库' : includesChildren ? '含子目录' : '当前目录';
        el.search.placeholder = searchWholeLibrary ? '全库搜索音乐' : includesChildren ? '搜索当前目录及子目录' : '搜索当前目录';
        el.empty.textContent = !treeRoot ? '选取音乐文件夹并扫描，建立音乐库' :
            scope + (favFilter ? '的收藏' : '') + (el.search.value.trim() ? '没有匹配的音乐' : '中暂无音乐');
        el.count.textContent = scope + (favFilter ? '收藏' : '') + ' · ' + visibleFiles.length + ' 首';
        el.list.scrollTop = 0;
        renderWindow();
    }
    function renderWindow() {
        // 根据真正的列表宽度切换单行 / 双行。保留滚动锚点和已加载的播放器。
        var width = el.list.clientWidth;
        if (width) {
            var compact = width<490;
            var rowHeight = compact ? 70 : 56;
            if (ITEM_H!==rowHeight) {
                var firstRow=el.list.scrollTop/ITEM_H;
                ITEM_H=rowHeight;
                el.list.classList.toggle('vh-stacked',compact);
                el.spacer.style.height=(visibleFiles.length*ITEM_H)+'px';
                Object.keys(renderedMap).forEach(function (file) {
                    renderedMap[file].style.top=(visibleIdx[file]*ITEM_H)+'px';
                });
                el.list.scrollTop=firstRow*ITEM_H;
            }
        }
        var st = el.list.scrollTop;
        var viewH = el.list.clientHeight || 300;
        var start = Math.max(0, Math.floor(st / ITEM_H) - WINDOW_PAD);
        var end = Math.min(visibleFiles.length, Math.ceil((st + viewH) / ITEM_H) + WINDOW_PAD);
        Object.keys(renderedMap).forEach(function (p) {
            var idx = visibleIdx[p];
            if (idx === undefined || idx < start || idx >= end) unmountItem(p);
        });
        for (var i = start; i < end; i++) {
            var f = visibleFiles[i];
            if (!renderedMap[f.fullPath]) mountItem(f, i);
        }
    }
    function mountItem(f, idx) {
        var item;
        try {
            item = buildItem(f);
        } catch (e) {
            log('buildItem 失败 ' + f.fullPath + ': ' + e.message);
            return;
        }
        item.style.top = (idx * ITEM_H) + 'px';
        el.list.appendChild(item);
        renderedMap[f.fullPath] = item;
        item.__idx = idx;
        try { ensureWave(item); } catch (e) { log('ensureWave 失败: ' + e.message); }
    }
    function unmountItem(p) {
        // 正在播放的行保持挂载（播放不中断，行 pin 在视口内）
        if (playingPath === p) return;
        var item = renderedMap[p];
        if (!item) return;
        if (pendingPlay && pendingPlay.item === item) cancelPendingPlay();
        if (item.__selection) item.__selection.dispose();
        if (item.__ws) { try { item.__ws.destroy(); } catch (e) {} item.__ws = null; }
        item.__waveDone = false;
        item.__wsReady = false;
        if (item.parentNode) item.parentNode.removeChild(item);
        delete renderedMap[p];
    }
    function unmountAll() {
        // 换目录/刷新列表：统一停播（播放行随列表重建，避免悬空 ws）
        stopPlayback();
        Object.keys(renderedMap).forEach(unmountItem);
    }

    // ================= 行构建 =================
    function buildItem(f) {
        var item = document.createElement('div');
        item.className = 'mllib-item' + (playingPath === f.fullPath ? ' playing' : '');
        item.dataset.path = f.fullPath;
        item.draggable = true;

        var playBtn = document.createElement('button');
        playBtn.className = 'playbtn';
        playBtn.textContent = (playingPath === f.fullPath && curPlaying() ? '⏸' : '▶');
        playBtn.title = '播放 / 暂停';
        playBtn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            if (playingPath === f.fullPath && curPlaying()) { pausePlayback(); }
            else {
                var m0 = mlLoad();
                var startSec = 0;
                if (m0 && m0.path === f.fullPath && m0.sec > 1) startSec = m0.sec;
                playFrom(f, startSec);
            }
        });

        var waveEl = document.createElement('div');
        waveEl.className = 'wave';

        var nm = document.createElement('button');
        nm.className = 'nm';
        nm.textContent = f.name;
        nm.title = f.name + ' · 点击导入 PR「音乐」素材箱';
        nm.addEventListener('click', function (ev) {
            ev.stopPropagation();
            importToBin(f);
        });

        var dur = document.createElement('span');
        dur.className = 'dur';
        dur.textContent = '';

        var ext = document.createElement('span');
        ext.className = 'ext';
        ext.textContent = f.ext.toUpperCase();

        var star = document.createElement('span');
        star.className = 'star' + (isFav(f.fullPath) ? ' on' : '');
        star.textContent = isFav(f.fullPath) ? '★' : '☆';
        star.title = '收藏 / 取消收藏';
        star.addEventListener('click', function (ev) {
            ev.stopPropagation();
            toggleFav(f.fullPath);
            star.className = 'star' + (isFav(f.fullPath) ? ' on' : '');
            star.textContent = isFav(f.fullPath) ? '★' : '☆';
            if (favFilter) setVisibleFiles(currentFiltered(visibleDirFiles));
        });

        item.appendChild(playBtn);
        item.appendChild(waveEl);
        item.appendChild(nm);
        item.appendChild(dur);
        item.appendChild(ext);
        item.appendChild(star);

        // 点击行（非按钮/波形）→ 播放
        item.addEventListener('click', function (ev) {
            var t = ev.target;
            if (t.closest && (t.closest('.nm') || t.closest('.playbtn') || t.closest('.star') || t.closest('.wave'))) return;
            playFrom(f, 0);
        });
        // 双击非控件 → 插入时间线
        item.addEventListener('dblclick', function (ev) {
            var t = ev.target;
            if (t.closest && (t.closest('.nm') || t.closest('.playbtn') || t.closest('.star') || t.closest('.wave'))) return;
            insertToTimeline(f);
        });

        // 拖拽到 PR
        item.addEventListener('dragstart', function (ev) {
            if(item.__selection&&item.__selection.drag(ev))return;
            ev.dataTransfer.setData('com.adobe.cep.dnd.file.0', f.fullPath);
            ev.dataTransfer.setData('text/plain', f.fullPath);
            ev.dataTransfer.effectAllowed = 'copy';
        });
        // 拖拽结束（放下/取消）：停止当前播放
        item.addEventListener('dragend', function (ev) {
            stopPlayback();
        });

        // 右键菜单
        item.addEventListener('contextmenu', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            showContextMenu(ev, f);
        });

        return item;
    }

    // ================= 波形（点波形从指针处播放） =================
    function ensureWave(item) {
        if (item.__waveDone) return;
        item.__waveDone = true;
        var f = fileByPath[item.dataset.path];
        if (!f) return;
        if (item.__ws) return;
        var waveEl = item.querySelector('.wave');
        var ws = null;
        try {
            if (typeof WaveSurfer === 'undefined') throw new Error('wavesurfer 未加载');
            ws = WaveSurfer.create({
                container: waveEl,
                waveColor: '#4d8f6a',
                progressColor: '#7fd68b',
                cursorColor: '#cfe9d8',
                height: 40,
                barWidth: 1,
                barGap: 1,
                barMinHeight: 1,
                cursorWidth: 1,
                interact: false,   // 点击统一走我们的 handler
                hideScrollbar: true,
                fillParent: true
            });
        } catch (e) {
            waveEl.innerHTML = '<span style="font-size:10px;color:var(--muted);">波形不可用</span>';
            return;
        }
        item.__ws = ws;
        // 安装片段选区：波形上拖选 → 「↧ 送入时间轴」只插这一段
        try {
            if (window.__vhClipSel) {
                item.__selection = window.__vhClipSel.attach({
                    waveEl: waveEl,
                    row: item, source: f.fullPath,
                    getDuration: function () {
                        try { return item.__wsReady ? (item.__ws.getDuration() || 0) : 0; } catch (e) { return 0; }
                    },
                    title: f.name,
                    onPreview: function (a, b) { playFrom(f, a, null, b); },
                    onSend: function (a, b) { insertToTimeline(f, a, b); },
                    onChange: function (a, b) {
                        setStatus('已选区 ' + formatDur(a) + ' → ' + formatDur(b) +
                            '（' + (b - a).toFixed(2) + 's），可在下方试听和微调', '');
                    },
                    onClear: function () { setStatus('已清除选区', ''); }
                });
            }
        } catch (e) {}
        // ready：唯一监听，负责 UI + 缓存 peaks
        ws.on('ready', function () {
            if (item.__ws !== ws) return;
            item.__wsReady = true;
            var d = ws.getDuration();
            var durEl = item.querySelector('.dur');
            if (durEl && isFinite(d)) durEl.textContent = formatDur(d);
            if (playingPath === f.fullPath) setProgressUI();
            if (pendingPlay && pendingPlay.item === item) {
                var start = pendingPlay.start;
                cancelPendingPlay();
                start(ws);
            }
            // 解码后写缓存（若是缓存加载则 no-op；loadBlob 才会触发 ready 后 exportPeaks）
            if (!ws.__peaksCached) {
                try {
                    var pk = ws.exportPeaks ? ws.exportPeaks() : null;
                    if (pk && pk.length) cachePeaks(f.fullPath, d, pk[0] || pk);
                    ws.__peaksCached = true;
                } catch (e) {}
            }
        });
        ws.on('finish', function () {
            if (ws.__previewEnd != null) { ws.__previewEnd = null; return; }
            if (curWs === ws) onTrackEnd();
        });

        // 波形容器点击：seek 并播放（Resonic：点哪从哪播）
        waveEl.addEventListener('click', function (ev) {
            ev.stopPropagation();
            var rect = waveEl.getBoundingClientRect();
            if (!rect.width) return;
            var ratio = (ev.clientX - rect.left) / rect.width;
            if (ratio < 0) ratio = 0; if (ratio > 1) ratio = 1;
            playFrom(f, 0, ratio);
        });

        // 从缓存 peaks 加载（快）或解码
        var cachedPeaks = getPeaksCache(f.fullPath);
        if (cachedPeaks) {
            try {
                ws.load('file:///' + f.fullPath.replace(/\\/g, '/'), cachedPeaks.peaks, false);
                ws.__peaksCached = true;
                var durEl = item.querySelector('.dur');
                if (durEl && cachedPeaks.dur) durEl.textContent = formatDur(cachedPeaks.dur);
            } catch (e) { loadDecode(ws, waveEl, f); }
        } else {
            loadDecode(ws, waveEl, f);
        }
    }

    function loadDecode(ws, waveEl, f) {
        readAsBlob(f.fullPath, function (err, blob) {
            if (!waveEl.parentNode || waveEl.parentNode.__ws !== ws) return;
            if (err) {
                waveEl.innerHTML = '<span style="font-size:10px;color:var(--err);">加载失败</span>';
                return;
            }
            try {
                ws.loadBlob(blob, null, false, PEAKS_SAMPLES);
            } catch (e) {}
        });
    }

    // 以 blob 方式读取本地音频文件（file:// XHR）
    function readAsBlob(filePath, cb) {
        try {
            var xhr = new XMLHttpRequest();
            xhr.open('GET', 'file:///' + filePath.replace(/\\/g, '/'), true);
            xhr.responseType = 'blob';
            xhr.onload = function () {
                if (xhr.status === 0 || xhr.status === 200) cb(null, xhr.response);
                else cb(new Error('读取失败 HTTP ' + xhr.status), null);
            };
            xhr.onerror = function () { cb(new Error('无法读取文件'), null); };
            xhr.send();
        } catch (e) { cb(e, null); }
    }

    // ================= 波形 peaks 本地缓存 =================
    function getPeaksCache(p) {
        try {
            if (!fs.existsSync(peaksFile)) return null;
            var all = JSON.parse(fs.readFileSync(peaksFile, 'utf8'));
            var e = all[p];
            if (!e) return null;
            // mtime 校验：文件变了就失效
            try {
                var st = fs.statSync(p);
                if (Math.floor(st.mtimeMs) !== e.mt) return null;
            } catch (err) { return null; }
            return e;
        } catch (e) { return null; }
    }
    function cachePeaks(p, dur, peaks) {
        try {
            var all = {};
            if (fs.existsSync(peaksFile)) { try { all = JSON.parse(fs.readFileSync(peaksFile, 'utf8')); } catch (e) { all = {}; } }
            var st;
            try { st = fs.statSync(p); } catch (e) { return; }
            // 简单 LRU：超限时清掉一半旧条目
            var keys = Object.keys(all);
            if (keys.length > PEAKS_CACHE_MAX) {
                var half = Math.floor(keys.length / 2);
                var sorted = keys.slice().sort(function (a, b) { return (all[a].t || 0) - (all[b].t || 0); });
                for (var i = 0; i < half; i++) delete all[sorted[i]];
            }
            all[p] = { dur: dur, peaks: peaks, mt: Math.floor(st.mtimeMs), t: Date.now() };
            if (!fs.existsSync(collectDir)) fs.mkdirSync(collectDir, { recursive: true });
            fs.writeFileSync(peaksFile, JSON.stringify(all), 'utf8');
        } catch (e) {}
    }

    // ================= 统一播放 =================
    function curPlaying() { return curWs && curWs.isPlaying && curWs.isPlaying(); }

    function cancelPendingPlay() {
        if (!pendingPlay) return;
        clearTimeout(pendingPlay.timer);
        pendingPlay = null;
    }

    function ensureReady(f, cb) {
        var item = renderedMap[f.fullPath];
        if (!item) { setStatus('该行未在列表中', 'err'); return; }
        if (!item.__ws) ensureWave(item);
        if (!item.__ws) { setStatus('波形不可用', 'err'); return; }
        if (item.__wsReady) { cb(item.__ws); return; }
        pendingPlay = { item: item, start: cb, timer: setTimeout(function () {
            pendingPlay = null;
            setStatus('音频加载超时', 'err');
        }, 12000) };
    }

    function playFrom(f, sec, ratio, endSec) {
        var item = renderedMap[f.fullPath];
        if (!item || !curWs || item.__ws !== curWs) stopPlayback();
        ensureReady(f, function (ws) {
            curWs = ws;
            curWsPath = f.fullPath;
            playingPath = f.fullPath;
            activeItem = item || renderedMap[f.fullPath] || null;
            try {
                applyVolume();
                var d = curWs.getDuration() || 1;
                if (ratio != null) sec = ratio * d;
                curWs.seekTo(Math.min(1, Math.max(0, (sec || 0) / d)));
                curWs.__previewEnd = endSec;
                if (endSec != null) curWs.play(sec, endSec);
                else curWs.play();
            } catch (e) {}
            syncPlayUI(f);
            mlRemember(f, sec || 0);
        });
    }

    function applyVolume() {
        if (!curWs) return;
        try {
            var v = parseFloat(el.volSlider.value);
            if (!isFinite(v)) v = 0.8;
            curWs.setVolume(muted ? 0 : v);
        } catch (e) {}
    }

    function stopPlayback() {
        cancelPendingPlay();
        if (curWs) {
            try {
                var t0 = curWs.getCurrentTime ? curWs.getCurrentTime() : 0;
                if (playingPath && t0 >= 0) mlSave(playingPath, t0);
            } catch (e) {}
            try { curWs.pause(); curWs.seekTo(0); } catch (e) {}
        }
        curWs = null;
        curWsPath = null;
        playingPath = null;
        activeItem = null;
        updatePlayStates();
        setPlayerUI();
    }
    function pausePlayback() {
        if (curWs) {
            try {
                curWs.pause();
                var t = curWs.getCurrentTime ? curWs.getCurrentTime() : 0;
                if (playingPath && t >= 0) mlSave(playingPath, t);
            } catch (e) {}
        }
        updatePlayStates();
        setPlayerUI();
    }

    function syncPlayUI(f) {
        playingPath = f.fullPath;
        activeItem = renderedMap[f.fullPath] || null;
        el.player.style.display = '';
        el.pTitle.textContent = f.name;
        el.pSub.textContent = f.dir + ' · ' + f.ext.toUpperCase();
        updatePlayStates();
        setPlayerUI();
        setProgressUI();
    }

    function onTrackEnd() {
        // 播完自动下一首（在当前可见列表内）
        var idx = visibleIdx[playingPath];
        if (idx !== undefined && idx < visibleFiles.length - 1) {
            var nx = visibleFiles[idx + 1];
            playFrom(nx, 0);
        } else {
            stopPlayback();
        }
    }

    function updatePlayStates() {
        Object.keys(renderedMap).forEach(function (p) {
            var item = renderedMap[p];
            if (!item) return;
            var on = playingPath === p && curPlaying();
            item.classList.toggle('playing', !!on);
            var b = item.querySelector('.playbtn');
            if (b) b.textContent = on ? '⏸' : '▶';
        });
        // 播放条按钮图标
        var playing = curPlaying();
        var icp = el.playBtn && el.playBtn.querySelector('.ic-play');
        var icp2 = el.playBtn && el.playBtn.querySelector('.ic-pause');
        if (icp) icp.style.display = playing ? 'none' : '';
        if (icp2) icp2.style.display = playing ? '' : 'none';
    }

    // ================= 播放条 UI =================
    var seekDrag = false;
    function setPlayerUI() {
        if (!el.player) return;
        var active = playingPath && curWs;
        el.player.style.display = active ? '' : 'none';
    }
    function setProgressUI() {
        if (!curWs || !playingPath) return;
        var d = curWs.getDuration() || 0;
        var t = curWs.getCurrentTime ? curWs.getCurrentTime() : 0;
        if (el.curT) el.curT.textContent = formatDur(t);
        if (el.durT) el.durT.textContent = formatDur(d);
        if (el.seekFill) el.seekFill.style.width = (d > 0 ? (t / d * 100) : 0) + '%';
        // 行内播放进度
        var item = activeItem || renderedMap[playingPath];
        if (item && item.__ws && item.__ws !== curWs) { /* noop */ }
    }
    function startProgressTick() {
        clearInterval(progressTimer);
        progressTimer = setInterval(function () {
            if (playingPath && curWs && curPlaying()) {
                setProgressUI();
                _mlTick++;
                if (_mlTick % 8 === 0) {
                    try {
                        var t = curWs.getCurrentTime ? curWs.getCurrentTime() : 0;
                        if (t >= 0 && playingPath) mlSave(playingPath, t);
                    } catch (e) {}
                }
            }
        }, 250);
    }

    function mlSave(pathStr, sec) {
        try {
            var f = fileByPath[pathStr] || {};
            localStorage.setItem(ML_MEM_KEY, JSON.stringify({ path: pathStr, name: f.name || path.basename(pathStr || ''), dir: f.dir || '', sec: Math.round(sec) }));
        } catch (e) {}
    }
    function mlRemember(f, sec) {
        try { localStorage.setItem(ML_MEM_KEY, JSON.stringify({ path: f.fullPath, name: f.name, dir: f.dir || '', sec: Math.round(sec || 0) })); } catch (e) {}
    }
    function mlLoad() {
        try {
            var raw = localStorage.getItem(ML_MEM_KEY);
            if (!raw) return null;
            var m = JSON.parse(raw);
            return (m && m.path) ? m : null;
        } catch (e) { return null; }
    }
    var progressTimer = null;

    function nextTrack(dir) {
        if (!visibleFiles.length) return;
        var idx = playingPath ? visibleIdx[playingPath] : -1;
        if (idx === undefined || idx < 0) idx = -1;
        var ni = idx + dir;
        if (ni < 0) ni = visibleFiles.length - 1;
        if (ni >= visibleFiles.length) ni = 0;
        playFrom(visibleFiles[ni], 0);
    }

    // ================= 导入 PR「音乐」素材箱 =================
    function importToBin(f) {
        if (busy) return;
        busy = true;
        setStatus('正在导入: ' + f.name + ' ...', '');
        csInterface.evalScript('musicImportPayload = ' + JSON.stringify([f.fullPath]) + ';', function () {
            csInterface.evalScript('musicImportToBinStr()', function (result) {
                busy = false;
                try {
                    var data = JSON.parse(result);
                    if (data.ok) setStatus('已导入「音乐」素材箱：' + data.imported.join('、'), 'ok');
                    else setStatus(data.error || '导入失败', 'err');
                } catch (e) { setStatus('导入解析失败: ' + result, 'err'); }
            });
        });
    }

    // ================= 插入时间线 =================
    function insertToTimeline(f, inSec, outSec, target) {
        if (busy) return;
        busy = true;
        if (window.VHTrackChoice) window.VHTrackChoice();
        setStatus('正在插入 ' + f.name + '…', '');
        window.VHKeys.insert(csInterface, 'musiclib', f.fullPath, inSec, outSec, function (data) {
            busy = false;
            if (!data.ok) {
                setStatus(data.error || '插入失败', 'err');
                if (window.VHTrackChoice) window.VHTrackChoice(el.status,f.name,data,function (chosen) {
                    insertToTimeline(f,inSec,outSec,chosen);
                });
                return;
            }
            setStatus('已插入 A' + (data.trackIndex + 1) + ' · ' + formatDur(data.positionSec) +
                (data.ranged ? ' · 选段 ' + data.durationSec.toFixed(2) + ' 秒' : '') + ' · ' + f.name, 'ok');
        }, target);
    }

    // ================= 右键菜单 =================
    function showContextMenu(ev, f) {
        var menu = el.ctxMenu;
        menu.innerHTML = '';
        function addItem(text, fn) {
            var d = document.createElement('div');
            d.className = 'ctx-item';
            d.textContent = text;
            d.addEventListener('click', function () { hideContextMenu(); fn(); });
            menu.appendChild(d);
        }
        addItem('▶ 播放', function () { playFrom(f, 0); });
        addItem('⏱ 插入到时间线（播放头处）', function () { insertToTimeline(f); });
        addItem(isFav(f.fullPath) ? '☆ 取消收藏' : '★ 收藏', function () {
            toggleFav(f.fullPath);
            if (favFilter) setVisibleFiles(currentFiltered(visibleDirFiles));
            else { var it = renderedMap[f.fullPath]; if (it) { var se = it.querySelector('.star'); if (se) { se.className = 'star' + (isFav(f.fullPath) ? ' on' : ''); se.textContent = isFav(f.fullPath) ? '★' : '☆'; } } }
        });
        addItem('📥 导入 PR「音乐」素材箱', function () { importToBin(f); });
        addItem('在资源管理器中显示', function () {
            setStatus('正在打开资源管理器...', '');
            try { childProcess.spawn('explorer.exe', ['/select,' + f.fullPath]); } catch (e) { setStatus('打开资源管理器失败: ' + e.message, 'err'); }
        });
        var sep = document.createElement('div'); sep.className = 'ctx-sep'; menu.appendChild(sep);
        var pathItem = document.createElement('div');
        pathItem.className = 'ctx-item';
        pathItem.style.cssText = 'color:var(--muted);cursor:default;font-size:10px;white-space:normal;word-break:break-all;';
        pathItem.textContent = f.fullPath;
        menu.appendChild(pathItem);
        menu.style.display = 'block';
        var mw = menu.offsetWidth, mh = menu.offsetHeight;
        var x = ev.clientX, y = ev.clientY;
        if (x + mw > window.innerWidth) x = window.innerWidth - mw - 8;
        if (y + mh > window.innerHeight) y = window.innerHeight - mh - 8;
        menu.style.left = x + 'px'; menu.style.top = y + 'px';
    }
    // 目录右键菜单：排除 / 取消排除该文件夹（扫描时跳过）
    function showDirContextMenu(ev, node) {
        if (!excl) return;
        var menu = el.ctxMenu;
        excl.buildMenu(menu, node.abs, function (nowExcluded) {
            hideContextMenu();
            try {
                excl.applyToTree(treeRoot);
                excl.recount(treeRoot);
                flattenTree(treeRoot);
                renderTree();
                // 若当前选中目录被排除，退回根目录
                if (curDir && excl.isExcluded(curDir)) selectDir(rootDir);
            } catch (e) {}
            setStatus(nowExcluded
                ? ('已排除：' + node.abs + '（重新扫描后不再包含）')
                : ('已取消排除：' + node.abs), 'ok');
            // 后台重扫，刷新计数与缓存
            if (rootDir) setTimeout(function () { scanAndCache(rootDir); }, 60);
        });
        menu.style.display = 'block';
        var mw = menu.offsetWidth, mh = menu.offsetHeight;
        var x = ev.clientX, y = ev.clientY;
        if (x + mw > window.innerWidth) x = window.innerWidth - mw - 8;
        if (y + mh > window.innerHeight) y = window.innerHeight - mh - 8;
        menu.style.left = x + 'px'; menu.style.top = y + 'px';
    }
    function hideContextMenu() { el.ctxMenu.style.display = 'none'; }

    // ================= 浏览目录 =================
    function browseDir() {
        if (busy) return;
        var initial = el.dir.value.trim();
        if (!initial) { try { initial = localStorage.getItem('mllibDir') || ''; } catch (e) {} }
        setStatus('正在打开文件夹选择器...', '');
        var result;
        try { result = window.cep.fs.showOpenDialogEx(true, true, '选择音乐文件夹', initial, []); }
        catch (e) { setStatus('打开对话框失败: ' + e.message, 'err'); return; }
        if (!result) { setStatus('', ''); return; }
        if (result.err && result.err !== 0) { setStatus('打开对话框失败: ' + result.err, 'err'); return; }
        var chosen = (result.data && result.data.length) ? result.data[0] : null;
        if (!chosen) { setStatus('', ''); return; }
        el.dir.value = chosen;
        setStatus('已选择目录: ' + chosen, 'ok');
        doLoad(chosen, true);
    }

    // ================= 加载入口（缓存优先） =================
    function doLoad(dirPath, forceScan) {
        if (!dirPath || busy) return;
        try {
            if (!fs.statSync(dirPath).isDirectory()) throw Error();
        } catch (err) { setStatus('目录不可访问，已保留原音乐库。请检查 ' + dirPath, 'err'); return; }
        rootDir = dirPath;
        try { localStorage.setItem('mllibDir', dirPath); } catch (e) {}
        el.dir.value = dirPath;

        // 尝试缓存
        if (!forceScan && loadTreeCache(dirPath)) {
            renderTree();
            if (!restoreMlCurDir()) selectDir(dirPath);
            setStatus('已加载缓存，后台刷新中...', 'ok');
            var checkVersion = ++scanVersion;
            var current = function () { return checkVersion === scanVersion && dirPath === rootDir; };
            setTimeout(function () {
                if (!current()) return;
                if (!window.VHLibraryRefresh) return scanAndCache(dirPath);
                window.VHLibraryRefresh.verify(dirPath,null,allDirs,AUDIO_EXTS,excl,current).then(function (state) {
                    if (!current()) return;
                    if (state === 'changed') scanAndCache(dirPath, true);
                    else if (state === 'offline') setStatus('目录暂时不可读，已保留上次索引', 'warn');
                    else if (state === 'same') setStatus('已核对 ' + treeRoot.files + ' 首音乐 · 同名替换后可重新扫描', 'ok');
                });
            }, 150);
            return;
        }
        scanAndCache(dirPath);
    }

    // ================= 事件 =================
    function bindEvents() {
        el.browse.addEventListener('click', browseDir);
        el.scan.addEventListener('click', function () {
            var d = el.dir.value.trim();
            if (!d) { setStatus('请先输入或浏览选择音乐目录', 'warn'); return; }
            doLoad(d, true);
        });
        function applySearch() {
            setVisibleFiles(currentFiltered(visibleDirFiles));
        }
        var scopeButton = document.getElementById('btnMllibScope');
        var starButton = document.getElementById('btnMllibFav');
        el.search.addEventListener('vh:libraryFind', function (event) {
            searchWholeLibrary = true; favFilter = false;
            scopeButton.setAttribute('aria-pressed','true');
            starButton.setAttribute('aria-pressed','false');
            el.search.placeholder = '全库搜索音乐';
            el.search.value = event.detail;
            applySearch(); el.search.select();
        });
        scopeButton.addEventListener('click', function () {
            searchWholeLibrary = !searchWholeLibrary;
            scopeButton.setAttribute('aria-pressed', String(searchWholeLibrary));
            el.search.placeholder = searchWholeLibrary ? '全库搜索音乐' : '搜索当前目录';
            applySearch();
        });
        starButton.addEventListener('click', function () {
            favFilter = !favFilter;
            starButton.setAttribute('aria-pressed', String(favFilter));
            applySearch();
        });
        function queueSearch(ev) {
            clearTimeout(searchTimer);
            if (composing || ev.isComposing) return;
            if (!el.search.value) applySearch();
            else searchTimer = setTimeout(applySearch, 140);
        }
        el.search.addEventListener('compositionstart', function () { composing = true; clearTimeout(searchTimer); });
        el.search.addEventListener('compositionend', function (ev) { composing = false; queueSearch(ev); });
        el.search.addEventListener('input', queueSearch);
        el.list.addEventListener('scroll', renderWindow);
        if (window.ResizeObserver) new ResizeObserver(function () {
            if (el.list.clientHeight) renderWindow();
        }).observe(el.list);

        // 排序控件
        if (el.sort) el.sort.addEventListener('change', function () {
            sortKey = el.sort.value;
            try { localStorage.setItem('mllibSort', sortKey); } catch (e) {}
            syncSortUI();
            setVisibleFiles(currentFiltered(visibleDirFiles));
        });
        if (el.sortDir) el.sortDir.addEventListener('click', function () {
            sortAsc = !sortAsc;
            try { localStorage.setItem('mllibSortAsc', sortAsc ? '1' : '0'); } catch (e) {}
            syncSortUI();
            setVisibleFiles(currentFiltered(visibleDirFiles));
        });

        // 播放条按钮
        el.playBtn.addEventListener('click', function () {
            if (curPlaying()) pausePlayback();
            else if (playingPath && curWs) { try { curWs.play(); } catch (e) {} updatePlayStates(); }
            else if (visibleFiles.length) playFrom(visibleFiles[0], 0);
        });
        el.prevBtn.addEventListener('click', function () { nextTrack(-1); });
        el.nextBtn.addEventListener('click', function () { nextTrack(1); });
        // 进度条点击 seek
        el.seek.addEventListener('click', function (ev) {
            if (!curWs) return;
            var rect = el.seek.getBoundingClientRect();
            if (!rect.width) return;
            var ratio = (ev.clientX - rect.left) / rect.width;
            if (ratio < 0) ratio = 0; if (ratio > 1) ratio = 1;
            var d = curWs.getDuration() || 1;
            curWs.seekTo(ratio);
            if (!curPlaying()) { try { curWs.play(); } catch (e) {} updatePlayStates(); }
            setProgressUI();
        });
        // 音量
        el.volSlider.addEventListener('input', applyVolume);
        el.volBtn.addEventListener('click', function () {
            muted = !muted;
            applyVolume();
            el.volBtn.title = muted ? '取消静音' : '静音';
            el.volBtn.setAttribute('aria-pressed', String(muted));
            var iconOn = el.volBtn.querySelector('.ic-vol-on');
            var iconOff = el.volBtn.querySelector('.ic-vol-off');
            if (iconOn) iconOn.style.display = muted ? 'none' : '';
            if (iconOff) iconOff.style.display = muted ? '' : 'none';
        });

        // Esc 优先关闭菜单，再清空当前搜索。
        document.addEventListener('keydown', function (ev) {
            if (ev.key !== 'Escape' || !el.search.offsetParent || ev.defaultPrevented || composing || ev.isComposing || ev.keyCode === 229) return;
            if (el.ctxMenu.style.display === 'block') hideContextMenu();
            else if (ev.target === el.search && el.search.value) {
                ev.preventDefault();
                el.search.value = '';
                applySearch();
            }
        });
        document.addEventListener('click', function (ev) {
            if (el.ctxMenu.style.display === 'block' && !el.ctxMenu.contains(ev.target)) hideContextMenu();
        });

        // 切到音乐库 tab 自动聚焦搜索
        var libTab = document.querySelector('.tab[data-tab="musiclib"]');
        if (libTab) libTab.addEventListener('click', function () { setTimeout(function () { try { el.search.focus(); } catch (e) {} }, 60); });
    }

    // ================= 初始化 =================
    loadFavs();
    bindEvents();
    startProgressTick();
    // 恢复排序偏好（默认：创建时间 新→旧）
    try {
        var sk = localStorage.getItem('mllibSort');
        if (sk && ['ctime', 'name', 'mtime', 'size', 'type'].indexOf(sk) >= 0) sortKey = sk;
        var sa = localStorage.getItem('mllibSortAsc');
        sortAsc = sa === '1';
        syncSortUI();
    } catch (e) {}
    try {
        var savedDir = localStorage.getItem('mllibDir');
        if (savedDir) el.dir.value = savedDir;
        if (savedDir && fs.existsSync(savedDir)) {
            doLoad(savedDir, false);   // 内部（缓存/全扫完成点）会恢复上次浏览子目录
        }
    } catch (e) {}

    // ================= 增量写入（供外部：网易云下载后把新文件塞进音乐库索引） =================
    // 不重扫全量：只把新增文件挂进内存树 + 追加到磁盘缓存。
    // files: [{ path: 绝对路径 }]
    window.__musiclibAddFiles = function (files) {
        try {
            if (!files || !files.length) return;
            var list = Array.isArray(files) ? files : [files];
            // 确保树已就绪：优先用当前 treeRoot；没加载则尝试 loadTreeCache；仍无则忽略（用户下次扫全量会带上）
            if (!treeRoot) {
                var saved = '';
                try { saved = localStorage.getItem('mllibDir') || ''; } catch (e) {}
                if (saved && fs.existsSync(saved)) {
                    if (!loadTreeCache(saved)) return; // 缓存也失效，等用户手动全扫
                } else {
                    return;
                }
            }
            var root = treeRoot;
            if (!root || !fs.existsSync(root.abs)) return;
            var addedAny = false;
            list.forEach(function (item) {
                var fp = item && item.path;
                if (!fp || !fs.existsSync(fp)) return;
                // 已在树中则跳过
                if (fileByPath[fp]) return;
                var dirAbs = path.dirname(fp);
                if (dirAbs.indexOf(root.abs) !== 0) return; // 不在音乐库根下
                var node = findNode(dirAbs);
                if (!node) {
                    // 目标目录可能不存在（子目录新建）——按相对根路径逐级建节点
                    var rel = path.relative(root.abs, dirAbs);
                    if (!rel || rel.indexOf('..') === 0) return;
                    var parts = rel.split(path.sep);
                    var cur = root;
                    var ok = true;
                    for (var pi = 0; pi < parts.length; pi++) {
                        var seg = parts[pi];
                        var next = null;
                        for (var ci = 0; ci < cur.children.length; ci++) {
                            if (cur.children[ci].name === seg) { next = cur.children[ci]; break; }
                        }
                        if (!next) {
                            var nabs = path.join(cur.abs, seg);
                            if (!fs.existsSync(nabs)) { ok = false; break; }
                            next = { abs: nabs, name: seg, depth: cur.depth + 1, children: [], parent: cur, music: [], dirs: 0, files: 0 };
                            cur.children.push(next);
                            if (!dirChildren[cur.abs]) dirChildren[cur.abs] = [];
                            dirChildren[cur.abs].push(next);
                            allDirs.push(next);
                        }
                        cur = next;
                    }
                    if (!ok) return;
                    node = cur;
                }
                var st = null;
                try { st = fs.statSync(fp); } catch (e) { return; }
                var mf = {
                    name: path.basename(fp),
                    fullPath: fp,
                    ext: path.extname(fp).replace('.', '').toLowerCase(),
                    dir: node.abs,
                    ctime: st ? (st.birthtimeMs || st.ctimeMs || 0) : 0,
                    mtime: st ? (st.mtimeMs || 0) : 0,
                    size: st ? (st.size || 0) : 0
                };
                if (!node.music) node.music = [];
                node.music.push(mf);
                fileByPath[fp] = mf;
                addedAny = true;
            });
            if (!addedAny) return;
            // 重算计数
            (function recount(n) {
                n.files = (n.music || []).length;
                n.dirs = 0;
                for (var i2 = 0; i2 < n.children.length; i2++) { recount(n.children[i2]); n.dirs += n.children[i2].dirs + 1; n.files += n.children[i2].files; }
            })(root);
            // 若正在浏览受影响的目录，刷新列表（新歌按当前排序可见）
            var curNode = curDir ? findNode(curDir) : null;
            if (curNode) {
                var cf = filesForNode(curNode);
                cf.forEach(function (mm) { fileByPath[mm.fullPath] = mm; });
                visibleDirFiles = cf;
                setVisibleFiles(currentFiltered(cf));
            }
            // 刷新树（保留展开状态：__open 存在节点上，renderTree 不重置它们，但 collapseRender 依赖 __open，重建 row 无妨）
            renderTree();
            // 增量写盘缓存：读现有 v3，追加上层新目录与音乐条目
            try {
                if (!fs.existsSync(collectDir)) fs.mkdirSync(collectDir, { recursive: true });
                if (fs.existsSync(treeCacheFile)) {
                    var slim = JSON.parse(fs.readFileSync(treeCacheFile, 'utf8'));
                    if (slim && slim.v === 3 && slim.root === root.abs) {
                        var dirIdx = {};
                        slim.dirs.forEach(function (d, i) { dirIdx[d.a] = i; });
                        // 新目录补齐
                        var added = false;
                        allDirs.forEach(function (d) {
                            if (dirIdx[d.abs] === undefined) {
                                dirIdx[d.abs] = slim.dirs.length;
                                slim.dirs.push({ a: d.abs, n: d.name, d: d.depth, p: d.parent ? d.parent.abs : null });
                                added = true;
                            }
                        });
                        list.forEach(function (item) {
                            var fp2 = item && item.path;
                            if (!fp2 || !fileByPath[fp2]) return;
                            var dir2 = path.dirname(fp2);
                            var di = dirIdx[dir2];
                            if (di === undefined) return;
                            var m2 = fileByPath[fp2];
                            slim.music.push({ di: di, n: m2.name, c: Math.round(m2.ctime || 0), t: Math.round(m2.mtime || 0), s: m2.size || 0 });
                        });
                        if (added || true) {
                            fs.writeFileSync(treeCacheFile, JSON.stringify(slim), 'utf8');
                        }
                    }
                }
            } catch (e) { log('增量写盘失败: ' + e.message); }
            log('musiclib 增量写入 ' + list.length + ' 首');
        } catch (e) {
            log('musiclibAddFiles 错误: ' + e.message);
        }
    };

    // 自动续播：重进面板时若有记忆且文件存在 → 从记忆位置播放
    window.__musiclibAutoResume = function () {
        try {
            var mm = mlLoad();
            if (!mm || !mm.path) return false;
            if (!fs.existsSync(mm.path)) return false;
            var f = fileByPath[mm.path];
            if (!f) {
                f = { fullPath: mm.path, name: mm.name || path.basename(mm.path), dir: mm.dir || path.dirname(mm.path), ext: path.extname(mm.path).slice(1).toLowerCase() };
            }
            playFrom(f, mm.sec || 0);
            return true;
        } catch (e) { return false; }
    };
})();
