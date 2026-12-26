// vh-Atelier 板块三：音效库（本地素材浏览器）
// 功能：选目录 → 扫描音频 → 虚拟列表 + 波形懒加载 → 搜索/收藏/子目录过滤 → 点击导入 / 拖拽到时间轴
// 性能：本地索引缓存 + 列表虚拟化（只渲染可视区），几千上万文件不卡
(function () {
    var csInterface = new CSInterface();
    var fs = require('fs');
    var path = require('path');
    var childProcess = require('child_process');

    var extRoot = csInterface.getSystemPath(SystemPath.EXTENSION);
    var collectDir = path.join(extRoot, 'collect');
    var favsFile = path.join(collectDir, 'favs.json');
    var cacheFile = path.join(collectDir, 'index.json');

    // 排除目录：右键子文件夹可排除，扫描时跳过（存 collect/，升级不丢）
    var excl = (window.__vhExclude && window.__vhExclude.mount)
        ? window.__vhExclude.mount({ scope: 'sfx', collectDir: collectDir }) : null;

    var AUDIO_EXTS = ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'aiff', 'aif', 'wma'];
    var MAX_FILES = 100000;
    var ITEM_H = 44;          // 每条高度，须与 CSS .sfx-item 一致
    var WINDOW_PAD = 12;      // 可视区上下多渲染的条数

    // 状态
    var allFiles = [];        // 扫描到的全部文件 [{ name, dir, fullPath, ext, topSub }]
    var fileByPath = {};      // fullPath -> file
    var visibleFiles = [];    // 过滤后的有序列表（虚拟化数据源）
    var visibleIdx = {};      // fullPath -> 在 visibleFiles 中的下标
    var renderedMap = {};     // fullPath -> 已挂载的 DOM item
    var favSet = {};          // fullPath -> true
    var searchTimer = null;
    var composing = false;
    var playingPath = null;
    var busy = false;
    var rangeButton=document.getElementById('btnSfxRange');
    function armed(){return rangeButton.getAttribute('aria-pressed')==='true';}
    function arm(value){
        rangeButton.setAttribute('aria-pressed',String(value));
        rangeButton.classList.toggle('on',value);
        document.getElementById('sfxList').classList.toggle('selecting',value);
        if(value)setStatus('在波形上横向划选一次 · Esc 取消 · 拖名称始终使用整条','');
        else setStatus('拖动整条 · Shift + 拖动波形选段','');
    }
    rangeButton.onclick=function(){arm(!armed());};
    document.addEventListener('vh:panelchange',function(){if(armed())arm(false);});
    document.addEventListener('keydown',function(e){if(e.key==='Escape'&&!e.isComposing&&armed())arm(false);});
    var SFX_MEM_KEY = 'vh_sfx_lastplay';   // {path,name,dir,sec,dirOf}
    var _memTimer = 0;
    var _memSec = 0;
    var _memPath = null;
    var _memDirOf = '';
    var rootDir = '';
    // ---- 目录树浏览状态 ----
    var sfxTreeRoot = null;   // 目录树根 {abs,name,depth,children,music[],files}
    var curSfxDir = '';       // 当前选中目录（绝对路径）；'' = 浏览根全部
    var inDirectory = false;
    var sfxViewMode = 'tree'; // 'tree' | 'fav'，两种视图都可搜索

    var el = {
        dir: document.getElementById('sfxDir'),
        browse: document.getElementById('btnSfxBrowse'),
        scan: document.getElementById('btnSfxScan'),
        search: document.getElementById('sfxSearch'),
        tree: document.getElementById('sfxTree'),
        btnAll: document.getElementById('btnSfxAll'),
        btnFav: document.getElementById('btnSfxFav'),
        count: document.getElementById('sfxCount'),
        list: document.getElementById('sfxList'),
        spacer: document.getElementById('sfxSpacer'),
        empty: document.getElementById('sfxEmpty'),
        status: document.getElementById('sfxStatus'),
        ctxMenu: document.getElementById('sfxContextMenu'),
        player: document.getElementById('sfxPlayerBar'),
        playBtn: document.getElementById('btnSfxPlay'),
        prevBtn: document.getElementById('btnSfxPrev'),
        nextBtn: document.getElementById('btnSfxNext'),
        volBtn: document.getElementById('btnSfxVol'),
        volSlider: document.getElementById('sfxVol'),
        seek: document.getElementById('sfxSeek'),
        seekFill: document.getElementById('sfxSeekFill'),
        curT: document.getElementById('sfxCur'),
        durT: document.getElementById('sfxDur'),
        pTitle: document.getElementById('sfxPlayerTitle'),
        pSub: document.getElementById('sfxPlayerSub')
    };

    // 统一播放状态（单活动实例模型，同音乐库）
    var curWs = null;        // 当前活动 wavesurfer
    var curWsPath = null;
    var muted = false;
    var pendingPlay = null;  // 只保留最后一次等待解码的试听
    var activeItem = null;
    var progressTimer = null;

    function log(msg) {
        try {
            console.log('[vh-sfx] ' + msg);
            var logFile = path.join(collectDir, 'sfx.log');
            if (!fs.existsSync(path.dirname(logFile))) { try { fs.mkdirSync(path.dirname(logFile), { recursive: true }); } catch (e) {} }
            var stamp = new Date().toISOString();
            fs.appendFileSync(logFile, stamp + ' ' + msg + '\n', 'utf8');
        } catch (e) {}
    }

    function setStatus(msg, type) {
        el.status.textContent = msg || '';
        el.status.className = type || '';
    }

    function formatDur(sec) {
        if (!isFinite(sec) || sec < 0) return '';
        var m = Math.floor(sec / 60);
        var s = Math.floor(sec % 60);
        return m + ':' + (s < 10 ? '0' + s : s);
    }

    // ---------- 收藏读写 ----------
    function loadFavs() {
        try {
            if (fs.existsSync(favsFile)) {
                var arr = JSON.parse(fs.readFileSync(favsFile, 'utf8').replace(/^\uFEFF/,''));
                if (Array.isArray(arr)) {
                    favSet = {};
                    arr.forEach(function (p) { favSet[p] = true; });
                }
            }
        } catch (e) { favSet = {}; }
    }

    function refreshStars(){
        loadFavs();
        if(sfxViewMode==='fav'){applyView();return;}
        Object.keys(renderedMap).forEach(function(p){
            var star=renderedMap[p].querySelector('.star');
            if(star){star.classList.toggle('on',isFav(p));star.textContent=isFav(p)?'★':'☆';}
        });
    }

    function isFav(p) { return !!favSet[p]; }
    function toggleFav(p) {
        try {
            window.VHKeys.setFavorite(p);
            loadFavs();
            window.VHKeys.notify('libraryStars',{});
        }catch(e){setStatus('收藏保存失败，请检查收藏文件或稍后重试','err');}
    }

    // ---------- 本地索引缓存 ----------
    function loadCache(root) {
        try {
            if (!fs.existsSync(cacheFile)) return null;
            var c = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
            if (c.root === root && Array.isArray(c.files)) return c.files;
        } catch (e) {}
        return null;
    }

    function saveCache(root, files) {
        try {
            if (!fs.existsSync(collectDir)) fs.mkdirSync(collectDir, { recursive: true });
            var payload = { root: root, files: files, updatedAt: Date.now() };
            if (window.VHLibraryRefresh) window.VHLibraryRefresh.save(cacheFile,payload);
            else fs.writeFileSync(cacheFile, JSON.stringify(payload), 'utf8');
        } catch (e) {}
    }

    // ---------- 递归扫描 ----------
    var scanVersion = 0;
    function* scanDir(dirPath, root, out, refreshing) {
        yield;
        if (out.length >= MAX_FILES) return;
        var items;
        try { items = fs.readdirSync(dirPath, {withFileTypes:true}); } catch (e) { if (dirPath === root || refreshing) throw e; return; }
        for (var i = 0; i < items.length; i++) {
            if (out.length >= MAX_FILES) return;
            if (i % 256 === 255) yield;
            var st = items[i];
            var item = typeof st === 'string' ? st : st.name;
            var full = path.join(dirPath, item);
            if (typeof st === 'string') {
                try { st = fs.lstatSync(full); } catch (e) { continue; }
            }
            if (st.isSymbolicLink && st.isSymbolicLink()) continue;
            if (st.isDirectory()) {
                // 被排除的目录：不递归，其下文件不计入扫描结果
                if (excl && excl.isDirectly(full)) continue;
                yield* scanDir(full, root, out, refreshing);
            } else {
                var ext = path.extname(item).replace('.', '').toLowerCase();
                if (AUDIO_EXTS.indexOf(ext) >= 0) {
                    var rel = path.relative(root, dirPath);
                    var topSub = rel ? rel.split(path.sep)[0] : '';
                    out.push({ name: item, dir: dirPath, fullPath: full, ext: ext, topSub: topSub });
                }
            }
        }
    }

    // 从 allFiles 构建目录树（文件夹结构 + 每层直接音乐文件）
    function buildSfxTree() {
        // 统一路径分隔符：rootDir 可能是用户填的正斜杠 D:/...，而 scanDir 产出的 f.dir 是反斜杠 D:\...
        // 不统一会导致 ensureNode 回溯永远到不了根 → 树只剩空根。用 path.normalize 统一为系统风格
        var normRoot = path.normalize(rootDir);
        var rootNode = { abs: normRoot, name: path.basename(normRoot) || normRoot, depth: 0, children: [], music: [], parent: null, files: 0, dirs: 0 };
        var nodeByDir = {};
        nodeByDir[normRoot] = rootNode;
        function ensureNode(dirAbs) {
            var d = path.normalize(dirAbs);
            if (nodeByDir[d]) return nodeByDir[d];
            var parentAbs = path.dirname(d);
            var parent = parentAbs === d ? rootNode : ensureNode(parentAbs);
            var n = { abs: d, name: path.basename(d), depth: parent.depth + 1, children: [], music: [], parent: parent, files: 0, dirs: 0 };
            nodeByDir[d] = n;
            parent.children.push(n);
            return n;
        }
        // 注入被排除的目录：它们不在扫描结果里，但要可见才能右键取消排除
        try {
            if (excl) {
                excl.list().forEach(function (p) {
                    var np = path.normalize(p);
                    if (excl.isUnder(np, normRoot)) ensureNode(np);
                });
            }
        } catch (e) {}
        allFiles.forEach(function (f) {
            var node = ensureNode(f.dir);
            node.music.push(f);
        });
        // 应用「排除目录」：清空被排除节点的子树与文件（节点本身保留）
        try { if (excl) excl.applyToTree(rootNode); } catch (e) {}
        function recount(n) {
            n.files = (n.music || []).length;
            n.dirs = 0;
            n.children.forEach(function (c) { recount(c); n.dirs += c.dirs + 1; n.files += c.files; });
        }
        recount(rootNode);
        return rootNode;
    }

    // 恢复上次浏览的子目录：大小写不敏感匹配 + 找不到时逐级向上找最近存在的祖先
    function restoreSfxCurDir() {
        var savedCurSfx = '';
        try { savedCurSfx = localStorage.getItem('sfxCurDir') || ''; } catch (e) {}
        if (!savedCurSfx || !rootDir) return;
        var normRoot = path.normalize(rootDir);
        var normSaved = path.normalize(savedCurSfx);
        // 大小写不敏感判断是否在根下
        if (normSaved.toLowerCase().indexOf(normRoot.toLowerCase()) !== 0) return;
        if (normSaved.toLowerCase() === normRoot.toLowerCase()) return;
        var node = null;
        var probe = normSaved;
        var tries = [];
        while (probe && probe.length >= normRoot.length) {
            tries.push(probe);
            var n = findSfxNode(probe);
            if (n) { node = n; break; }
            var parentDir = path.dirname(probe);
            if (parentDir === probe) break;
            probe = parentDir;
        }
        if (node) {
            curSfxDir = node.abs;
            var pp = node.parent;
            while (pp) { pp.__open = true; pp = pp.parent; }
            collapseSfxTree();
        } else {
            curSfxDir = '';
        }
    }

    // 渲染左目录树
    function renderSfxTree() {
        if (!el.tree) return;
        el.tree.innerHTML = '';
        if (!sfxTreeRoot) return;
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
            ico.textContent = n.__excluded ? '🚫' : (n.depth === 0 ? '🗂' : (hasKids ? '📁' : '📂'));
            var lbl = document.createElement('span');
            lbl.className = 'tlabel';
            lbl.textContent = n.depth === 0 ? (path.basename(n.abs) || n.abs) : n.name;
            lbl.title = n.abs;
            var cnt = document.createElement('span');
            cnt.className = 'tcnt';
            cnt.textContent = n.files > 0 ? String(n.files) : '';
            row.appendChild(caret); row.appendChild(ico); row.appendChild(lbl); row.appendChild(cnt);
            row.__node = n;
            row.addEventListener('click', function (ev) {
                ev.stopPropagation();
                if (ev.target && ev.target.classList && ev.target.classList.contains('caret')) {
                    n.__open = !n.__open;
                    collapseSfxTree();
                    return;
                }
                sfxViewMode = 'tree';
                curSfxDir = n.abs;
                try { localStorage.setItem('sfxCurDir', n.abs); } catch (e) {}
                syncSfxViewBtns();
                if (n.children.length && !n.__open) n.__open = true;
                collapseSfxTree();
                applyView();
            });
            // 右键：排除 / 取消排除该文件夹
            row.addEventListener('contextmenu', function (ev) {
                ev.preventDefault();
                ev.stopPropagation();
                showDirContextMenu(ev, n);
            });
            el.tree.appendChild(row);
            n.children.forEach(walk);
        })(sfxTreeRoot);
        collapseSfxTree();
    }

    function collapseSfxTree() {
        if (!el.tree || !sfxTreeRoot) return;
        if (sfxTreeRoot.__open !== false) sfxTreeRoot.__open = true;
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
            r.classList.toggle('sel', show && sfxViewMode === 'tree' && n.abs === curSfxDir);
        });
    }

    // 根据当前视图（目录/收藏/搜索）算出可见文件列表
    function applyView() {
        clearTimeout(searchTimer);
        var kw = (el.search.value || '').trim().toLowerCase().replace(/[\\/]/g, path.sep);
        var exact = path.isAbsolute(kw) ? path.normalize(kw) : '';
        var fav = sfxViewMode === 'fav';
        var list = [];
        if (fav || kw) {
            // 同一目录只匹配一次，避免为每个音效重复规范化路径。
            var parts = kw.split(/\s+/);
            var dirMatches = Object.create(null);
            var folder = inDirectory && curSfxDir ? path.normalize(curSfxDir).toLowerCase() : '';
            var childPrefix = folder && folder.slice(-1) !== path.sep ? folder + path.sep : folder;
            list = allFiles.filter(function (f) {
                if (fav && !isFav(f.fullPath)) return false;
                if (exact && !folder) return path.normalize(f.fullPath).toLowerCase() === exact;
                if (dirMatches[f.dir] === undefined) {
                    var dir = path.normalize(f.dir || '').toLowerCase();
                    dirMatches[f.dir] = folder && dir !== folder && dir.indexOf(childPrefix) !== 0 ? null : parts.filter(function (word) { return dir.indexOf(word) < 0; });
                }
                if (dirMatches[f.dir] === null) return false;
                if (!dirMatches[f.dir].length) return true;
                var name = path.basename(f.name, path.extname(f.name)).toLowerCase();
                return dirMatches[f.dir].every(function (word) { return name.indexOf(word) >= 0; });
            });
        } else if (curSfxDir) {
            // 目录视图：该目录 + 其所有子孙目录的音效（递归收集）
            var node = findSfxNode(curSfxDir);
            list = [];
            if (node) {
                (function collect(n2) {
                    (n2.music || []).forEach(function (m) { list.push(m); });
                    n2.children.forEach(collect);
                })(node);
            }
        } else {
            // 根视图：整个库（所有目录音效）
            list = [];
            if (sfxTreeRoot) {
                (function collect2(n3) {
                    (n3.music || []).forEach(function (m) { list.push(m); });
                    n3.children.forEach(collect2);
                })(sfxTreeRoot);
            }
        }
        setVisibleFiles(list);
        if (!list.length) {
            if (!allFiles.length) el.empty.textContent = '目录下没有音频文件';
            else if (kw) el.empty.textContent = (inDirectory ? '当前目录' : '全库') + (fav ? '收藏' : '') + '没有匹配的音效';
            else el.empty.textContent = fav ? '还没有收藏，点击音效旁的 ☆ 即可收藏' : '该目录下没有音效';
        }
    }

    function findSfxNode(abs) {
        if (!sfxTreeRoot) return null;
        var out = null;
        (function w(n) { if (n.abs === abs) { out = n; return; } n.children.forEach(function (c) { if (!out) w(c); }); })(sfxTreeRoot);
        return out;
    }

    function syncSfxViewBtns() {
        if (!el.btnAll || !el.btnFav) return;
        el.btnAll.classList.toggle('on', sfxViewMode === 'tree');
        el.btnFav.classList.toggle('on', sfxViewMode === 'fav');
        if (sfxViewMode === 'tree') { el.btnAll.textContent = '浏览'; el.btnFav.textContent = '★ 收藏'; }
        else if (sfxViewMode === 'fav') { el.btnAll.textContent = '浏览'; el.btnFav.textContent = '★ 收藏中'; }
    }

    // ---------- 扫描入口 ----------
    function doScan(useCache) {
        if (busy) return;
        var dirPath = el.dir.value.trim();
        if (!dirPath) { setStatus('请先输入或浏览选择音效库目录', 'warn'); return; }
        if (!fs.existsSync(dirPath)) { setStatus('目录不存在: ' + dirPath, 'err'); return; }
        if (!fs.statSync(dirPath).isDirectory()) { setStatus('路径不是文件夹: ' + dirPath, 'err'); return; }

        rootDir = dirPath;
        try { localStorage.setItem('sfxDir', dirPath); } catch (e) {}

        // 先用缓存秒开，再后台刷新
        var cached = useCache ? loadCache(dirPath) : null;
        if (cached && cached.length > 0) {
            applyFiles(cached);
            setStatus('已加载缓存 ' + cached.length + ' 个音频，后台刷新中...', 'ok');
            var checkVersion = ++scanVersion;
            var current = function () { return checkVersion === scanVersion && dirPath === rootDir; };
            setTimeout(function () {
                if (!current()) return;
                if (!window.VHLibraryRefresh) return fullScan(dirPath);
                window.VHLibraryRefresh.verify(dirPath,cached,null,AUDIO_EXTS,excl,current).then(function (state) {
                    if (!current()) return;
                    if (state === 'changed') fullScan(dirPath, true);
                    else if (state === 'offline') setStatus('目录暂时不可读，已保留上次索引','warn');
                    else if (state === 'same') setStatus('已核对 ' + cached.length + ' 个音效','ok');
                });
            }, 240);
            return;
        }
        fullScan(dirPath);
    }

    function fullScan(dirPath, refreshing) {
        if (dirPath !== rootDir) return;
        stopPlayback();
        setStatus('正在扫描 ' + dirPath + ' ...', '');
        var ticket = ++scanVersion, out = [], walk = scanDir(dirPath, dirPath, out, refreshing);
        function advance() {
            if (ticket !== scanVersion || dirPath !== rootDir) return;
            try {
                var end = Date.now() + 12, step;
                do { step = walk.next(); } while (!step.done && Date.now() < end);
                if (!step.done) { setTimeout(advance, 5); return; }
                applyFiles(out);
                saveCache(dirPath, out);
                if (out.length >= MAX_FILES) setStatus('已达扫描上限，只加载前 ' + MAX_FILES + ' 个音频文件', 'warn');
                else setStatus('扫描完成，找到 ' + out.length + ' 个音频文件', 'ok');
            } catch (e) { setStatus('扫描出错: ' + e.message, 'err'); }
        }
        advance();
    }

    function applyFiles(files) {
        allFiles = files;
        fileByPath = {};
        allFiles.forEach(function (f) { fileByPath[f.fullPath] = f; });
        // 构建目录树 + 重置浏览视图到根
        sfxTreeRoot = buildSfxTree();
        curSfxDir = '';
        sfxViewMode = 'tree';
        syncSfxViewBtns();
        renderSfxTree();
        // 恢复上次左侧选中的子目录（若是当前根目录下的子级）
        try {
            restoreSfxCurDir();
        } catch (e) {}
        applyView();
        // 扫描/重建完成后：重标上次播放的文件（切 tab 回来也不丢标记）
        try { tryRestoreAfterScan(); } catch (e) {}
    }

    // ---------- 虚拟列表渲染 ----------
    function setVisibleFiles(list) {
        visibleFiles = list;
        visibleIdx = {};
        visibleFiles.forEach(function (f, i) { visibleIdx[f.fullPath] = i; });
        // 卸载所有已挂载项
        unmountAll();
        // 设定滚动高度
        el.spacer.style.height = (visibleFiles.length * ITEM_H) + 'px';
        el.empty.style.display = visibleFiles.length === 0 ? '' : 'none';
        if (el.empty && !el.empty.textContent) el.empty.textContent = '没有匹配的结果';
        // 计数显示（工具栏上）：当前视图/总数
        var scope = '';
        if (sfxViewMode === 'fav') scope = inDirectory ? '目录收藏 ' : '全库收藏 ';
        else if (el.search.value.trim()) scope = inDirectory ? '目录搜索 ' : '全库搜索 ';
        else if (curSfxDir) scope = path.basename(curSfxDir) + ' ';
        else scope = '根目录 ';
        el.count.textContent = scope + visibleFiles.length + ' / ' + allFiles.length + ' 个';
        el.list.scrollTop = 0;
        renderWindow();
    }

    function renderWindow() {
        // 根据真正的列表宽度切换单行 / 双行。保留滚动锚点和已加载的播放器。
        var width = el.list.clientWidth;
        if (width) {
            var compact = width<490;
            var rowHeight = compact ? 62 : 44;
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
        var viewH = el.list.clientHeight || 400;
        var start = Math.max(0, Math.floor(st / ITEM_H) - WINDOW_PAD);
        var end = Math.min(visibleFiles.length, Math.ceil((st + viewH) / ITEM_H) + WINDOW_PAD);

        // 卸载窗口外的项
        Object.keys(renderedMap).forEach(function (p) {
            var idx = visibleIdx[p];
            if (idx === undefined || idx < start || idx >= end) unmountItem(p);
        });

        // 挂载窗口内的项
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

    function buildItem(f) {
        var item = document.createElement('div');
        item.className = 'sfx-item';
        item.dataset.path = f.fullPath;
        // 明确指定拖动源，避免浏览器把波形、按钮和文件名归到同一拖动行。
        item.draggable = false;

        var playBtn = document.createElement('button');
        playBtn.className = 'playbtn';
        playBtn.textContent = '▶';
        playBtn.title = '播放 / 暂停';
        playBtn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            if (playingPath === f.fullPath && curPlaying()) { pausePlayback(); }
            else {
                // 若该文件是上次播放记忆且之前听到一半，从记忆位置续播
                var m0 = sfxLoadMem();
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
        nm.title = f.name + ' · 拖动整条音效 · 点击导入项目面板';
        nm.draggable = true;
        waveEl.draggable = true;
        waveEl.title = '点击定位试听 · 拖动整条 · Shift + 横向拖动选段';
        nm.addEventListener('click', function (ev) {
            ev.stopPropagation();
            importToPR(f);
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
            if (sfxViewMode === 'fav' && !isFav(f.fullPath)) applyView();
        });

        dur.draggable = ext.draggable = true;
        item.appendChild(nm);
        item.appendChild(playBtn);
        item.appendChild(waveEl);
        item.appendChild(dur);
        item.appendChild(ext);
        item.appendChild(star);

        // 拖拽到 PR 时间轴/项目：CEP 官方 DnD API
        item.addEventListener('dragstart', function (ev) {
            var t = ev.target;
            if (t!==nm && t!==waveEl && t!==dur && t!==ext) {ev.preventDefault();return;}
            if(t===waveEl && (armed()||ev.shiftKey)){ev.preventDefault();return;}
            ev.dataTransfer.setData('com.adobe.cep.dnd.file.0', f.fullPath);
            ev.dataTransfer.setData('text/plain', f.fullPath);
            ev.dataTransfer.effectAllowed = 'copy';
        });
        // 拖拽结束（放下/取消）：停止当前播放
        item.addEventListener('dragend', function (ev) {
            stopPlayback();
        });

        // 右键弹出菜单
        item.addEventListener('contextmenu', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            showContextMenu(ev, f);
        });

        return item;
    }

    // ---------- 波形懒加载 ----------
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
                waveColor: '#8ab0ff',
                progressColor: '#4f8bff',
                cursorColor: '#ffffff',
                height: 32,
                barWidth: 1,
                barGap: 1,
                barMinHeight: 1,
                cursorWidth: 1,
                interact: false,   // 点击统一走我们的 handler（点波形从指针处播放）
                hideScrollbar: true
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
                    source: f.fullPath, sourceRange: true, armed:armed,
                    disarm:function(){if(armed())arm(false);setStatus('已选段 · 拖动名称仍使用完整音效','ok');},
                    tracks:function(done){
                        csInterface.evalScript('sfxRangeTracksStr()',function(raw){
                            try{done(JSON.parse(raw));}catch(e){done(null);}
                        });
                    },
                    getDuration: function () {
                        try { return item.__wsReady ? (item.__ws.getDuration() || 0) : 0; } catch (e) { return 0; }
                    },
                    title: f.name,
                    onPreview: function (a, b) { playFrom(f, a, null, b); },
                    onSend: function (a, b, target) { insertToTimeline(f, a, b, target); },
                    onChange: function (a, b) {
                        setStatus('已选区 ' + formatDur(a) + ' → ' + formatDur(b) +
                            '（' + (b - a).toFixed(2) + 's），可在下方试听和微调', '');
                    },
                    onClear: function () { setStatus('已清除选区', ''); }
                });
            }
        } catch (e) {}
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
        });
        ws.on('finish', function () {
            if (ws.__previewEnd != null) { ws.__previewEnd = null; return; }
            if (curWs === ws) onTrackEnd();
        });

        // 点波形从指针处播放（Resonic 手感）；行内 ws 默认 interact:true 会自带 seek，这里统一走我们的 handler
        waveEl.addEventListener('click', function (ev) {
            ev.stopPropagation();
            var rect = waveEl.getBoundingClientRect();
            if (!rect.width) return;
            var ratio = (ev.clientX - rect.left) / rect.width;
            if (ratio < 0) ratio = 0; if (ratio > 1) ratio = 1;
            playFrom(f, 0, ratio);
        });

        readAsBlob(f.fullPath, function (err, blob) {
            if (item.__ws !== ws) return;
            if (err) {
                waveEl.innerHTML = '<span style="font-size:10px;color:var(--err);">加载失败</span>';
                return;
            }
            try { ws.loadBlob(blob); } catch (e) {}
        });
    }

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
        } catch (e) {
            cb(e, null);
        }
    }

    // ---------- 统一播放（单活动实例，点波形从指针处播） ----------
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

    function applyVolume() {
        if (!curWs) return;
        try {
            var v = parseFloat(el.volSlider.value);
            if (!isFinite(v)) v = 0.8;
            curWs.setVolume(muted ? 0 : v);
        } catch (e) {}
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
            rememberPlay(f, sec || 0);
        });
    }

    function stopPlayback() {
        cancelPendingPlay();
        if (curWs) {
            try {
                var t0 = curWs.getCurrentTime ? curWs.getCurrentTime() : 0;
                if (playingPath && t0 >= 0) savePlayMem(playingPath, t0, curWsPathDir() || '');
            } catch (e) {}
            try { curWs.pause(); curWs.seekTo(0); } catch (e) {}
        }
        curWs = null;
        curWsPath = null;
        playingPath = null;
        activeItem = null;
        updatePlayState();
        setPlayerUI();
    }
    function pausePlayback() {
        if (curWs) {
            try {
                curWs.pause();
                var t = curWs.getCurrentTime ? curWs.getCurrentTime() : 0;
                if (playingPath && t >= 0) savePlayMem(playingPath, t, curWsPathDir() || '');
            } catch (e) {}
        }
        updatePlayState();
        setPlayerUI();
    }

    function syncPlayUI(f) {
        playingPath = f.fullPath;
        activeItem = renderedMap[f.fullPath] || null;
        if (el.player) el.player.style.display = '';
        if (el.pTitle) el.pTitle.textContent = f.name;
        if (el.pSub) el.pSub.textContent = f.dir + ' · ' + f.ext.toUpperCase();
        updatePlayState();
        setPlayerUI();
        setProgressUI();
    }

    function onTrackEnd() {
        // 音效：播完即停，不自动连播下一段（音效短又多，自动续播会烦）
        // 保留播放条，进度和续播记忆都归零，避免下一次从旧的试听位置开始。
        if (curWs) {
            try { curWs.pause(); curWs.seekTo(0); } catch (e) {}
            if (playingPath) savePlayMem(playingPath, 0, curWsPathDir());
        }
        setProgressUI();
        updatePlayState();
    }

    function nextTrack(dir) {
        if (!visibleFiles.length) return;
        var idx = playingPath ? visibleIdx[playingPath] : -1;
        if (idx === undefined || idx < 0) idx = -1;
        var ni = idx + dir;
        if (ni < 0) ni = visibleFiles.length - 1;
        if (ni >= visibleFiles.length) ni = 0;
        playFrom(visibleFiles[ni], 0);
    }

    function updatePlayState() {
        Object.keys(renderedMap).forEach(function (p) {
            var item = renderedMap[p];
            if (!item) return;
            var playing = playingPath === p && curPlaying();
            item.classList.toggle('playing', !!playing);
            var btn = item.querySelector('.playbtn');
            if (btn) btn.textContent = playing ? '⏸' : '▶';
        });
        var playing = curPlaying();
        if (el.playBtn) {
            var icp = el.playBtn.querySelector('.ic-play');
            var icp2 = el.playBtn.querySelector('.ic-pause');
            if (icp) icp.style.display = playing ? 'none' : '';
            if (icp2) icp2.style.display = playing ? '' : 'none';
        }
    }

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
    }

    function startProgressTick() {
        clearInterval(progressTimer);
        progressTimer = setInterval(function () {
            if (playingPath && curWs && curPlaying()) {
                setProgressUI();
                // 每 ~2s 存一次位置（节流）
                _memTimer++;
                if (_memTimer % 8 === 0) {
                    try {
                        var t = curWs.getCurrentTime ? curWs.getCurrentTime() : 0;
                        if (t >= 0 && playingPath) {
                            savePlayMem(playingPath, t, curWsPathDir() || _memDirOf);
                        }
                    } catch (e) {}
                }
            }
        }, 250);
    }

    // 当前播放文件的所属目录（列表文件的 dir 字段；wav 在本地根时用空）
    function curWsPathDir() {
        try {
            var f = fileByPath[playingPath];
            return f ? (f.dir || '') : '';
        } catch (e) { return ''; }
    }

    function savePlayMem(pathStr, sec, dirOf) {
        try {
            var f = fileByPath[pathStr] || {};
            var mem = { path: pathStr, name: f.name || path.basename(pathStr || ''), dir: f.dir || '', sec: Math.round(sec), dirOf: dirOf || '' };
            localStorage.setItem(SFX_MEM_KEY, JSON.stringify(mem));
        } catch (e) {}
    }
    function rememberPlay(f, sec) {
        try { localStorage.setItem(SFX_MEM_KEY, JSON.stringify({ path: f.fullPath, name: f.name, dir: f.dir || '', sec: Math.round(sec || 0), dirOf: '' })); } catch (e) {}
    }
    function sfxLoadMem() { return loadPlayMem(); }
    function loadPlayMem() {
        try {
            var raw = localStorage.getItem(SFX_MEM_KEY);
            if (!raw) return null;
            var m = JSON.parse(raw);
            if (!m || !m.path) return null;
            return m;
        } catch (e) { return null; }
    }

    // ---------- 导入 PR 项目面板 ----------
    function importToPR(f) {
        if (busy) return;
        busy = true;
        setStatus('正在导入: ' + f.name + ' ...', '');
        csInterface.evalScript('sfxImportPayload = ' + JSON.stringify([f.fullPath]) + ';', function () {
            csInterface.evalScript('sfxImportToBinStr()', function (result) {
                busy = false;
                try {
                    var data = JSON.parse(result);
                    if (data.ok) setStatus('已导入「音效库」素材箱：' + data.imported.join('、'), 'ok');
                    else setStatus(data.error || '导入失败', 'err');
                } catch (e) {
                    setStatus('导入解析失败: ' + result, 'err');
                }
            });
        });
    }

    // ---------- 右键菜单 ----------
    function showContextMenu(ev, f) {
        var menu = el.ctxMenu;
        menu.innerHTML = '';

        var favItem = document.createElement('div');
        favItem.className = 'ctx-item';
        favItem.textContent = isFav(f.fullPath) ? '☆ 取消收藏' : '★ 收藏';
        favItem.addEventListener('click', function () {
            toggleFav(f.fullPath);
            var item = renderedMap[f.fullPath];
            if (item) {
                var starEl = item.querySelector('.star');
                if (starEl) {
                    starEl.className = 'star' + (isFav(f.fullPath) ? ' on' : '');
                    starEl.textContent = isFav(f.fullPath) ? '★' : '☆';
                }
            }
            if (sfxViewMode === 'fav' && !isFav(f.fullPath)) applyView();
            hideContextMenu();
        });

        var showItem = document.createElement('div');
        showItem.className = 'ctx-item';
        showItem.textContent = '在资源管理器中显示';
        showItem.addEventListener('click', function () {
            showInExplorer(f);
            hideContextMenu();
        });

        var insItem = document.createElement('div');
        insItem.className = 'ctx-item';
        insItem.textContent = '⏱ 插入到时间线（播放头处）';
        insItem.addEventListener('click', function () {
            insertToTimeline(f);
            hideContextMenu();
        });

        var sep = document.createElement('div');
        sep.className = 'ctx-sep';

        var pathItem = document.createElement('div');
        pathItem.className = 'ctx-item';
        pathItem.style.color = 'var(--muted)';
        pathItem.style.cursor = 'default';
        pathItem.style.fontSize = '10px';
        pathItem.textContent = f.fullPath;

        menu.appendChild(favItem);
        menu.appendChild(insItem);
        menu.appendChild(showItem);
        menu.appendChild(sep);
        menu.appendChild(pathItem);

        menu.style.display = 'block';
        var mw = menu.offsetWidth;
        var mh = menu.offsetHeight;
        var x = ev.clientX;
        var y = ev.clientY;
        if (x + mw > window.innerWidth) x = window.innerWidth - mw - 8;
        if (y + mh > window.innerHeight) y = window.innerHeight - mh - 8;
        menu.style.left = x + 'px';
        menu.style.top = y + 'px';
    }

    // 目录右键菜单：排除 / 取消排除该文件夹（扫描时跳过）
    function showDirContextMenu(ev, node) {
        if (!excl) return;
        var menu = el.ctxMenu;
        excl.buildMenu(menu, node.abs, function (nowExcluded) {
            hideContextMenu();
            try {
                // 音效库的树由扫描结果构建，这里直接重建（含注入的排除项）
                sfxTreeRoot = buildSfxTree();
                renderSfxTree();
                if (curSfxDir && excl.isExcluded(curSfxDir)) curSfxDir = '';
                applyView();
            } catch (e) {}
            setStatus(nowExcluded
                ? ('已排除：' + node.abs + '（重新扫描后不再包含）')
                : ('已取消排除：' + node.abs), 'ok');
            if (rootDir) setTimeout(function () { fullScan(rootDir); }, 60);
        });
        menu.style.display = 'block';
        var mw = menu.offsetWidth, mh = menu.offsetHeight;
        var x = ev.clientX, y = ev.clientY;
        if (x + mw > window.innerWidth) x = window.innerWidth - mw - 8;
        if (y + mh > window.innerHeight) y = window.innerHeight - mh - 8;
        menu.style.left = x + 'px'; menu.style.top = y + 'px';
    }

    function hideContextMenu() {
        el.ctxMenu.style.display = 'none';
    }

    // 在系统资源管理器中定位到该文件并选中（spawn 数组传参，避开 shell 转义）
    function showInExplorer(f) {
        setStatus('正在打开资源管理器...', '');
        try {
            childProcess.spawn('explorer.exe', ['/select,' + f.fullPath]);
        } catch (e) {
            setStatus('打开资源管理器失败: ' + e.message, 'err');
        }
    }

    // 插入到时间线（播放头处，插入语义不覆盖）
    function insertToTimeline(f, inSec, outSec, target) {
        if (busy) return;
        busy = true;
        if (window.VHTrackChoice) window.VHTrackChoice();
        setStatus('正在插入 ' + f.name + '…', '');
        window.VHKeys.insert(csInterface, 'sfx', f.fullPath, inSec, outSec, function (data) {
            busy = false;
            if (!data.ok) {
                setStatus(data.error || '插入失败', 'err');
                if (window.VHTrackChoice) window.VHTrackChoice(el.status,f.name,data,function (chosen) {
                    insertToTimeline(f,inSec,outSec,chosen);
                });
                return;
            }
            if(data.opened){setStatus('选段已在源监视器打开，可从那里拖到时间线','ok');return;}
            setStatus('已插入 A' + (data.trackIndex + 1) + ' · ' + formatDur(data.positionSec) +
                (data.ranged ? ' · 选段 ' + data.durationSec.toFixed(2) + ' 秒' : '') + ' · ' + f.name, 'ok');
        }, target);
    }

    // ---------- 浏览目录（CEP 原生对话框）----------
    function browseDir() {
        if (busy) return;
        var initial = el.dir.value.trim();
        if (!initial) { try { initial = localStorage.getItem('sfxDir') || ''; } catch (e) {} }
        setStatus('正在打开文件夹选择器...', '');
        var result;
        try {
            result = window.cep.fs.showOpenDialogEx(true, true, '选择音效文件夹', initial, []);
        } catch (e) {
            setStatus('打开对话框失败: ' + e.message, 'err');
            return;
        }
        if (!result) { setStatus('未选择目录（已取消）', ''); return; }
        if (result.err && result.err !== 0) {
            setStatus('打开对话框失败: ' + result.err, 'err');
            return;
        }
        var chosen = (result.data && result.data.length) ? result.data[0] : null;
        if (!chosen) { setStatus('未选择目录（已取消）', ''); return; }
        el.dir.value = chosen;
        try { localStorage.setItem('sfxDir', chosen); } catch (e) {}
        setStatus('已选择目录: ' + chosen, 'ok');
        doScan(false);
    }

    // ---------- 快捷键 ----------
    function focusSearch() {
        el.search.focus();
        try { el.search.select(); } catch (e) {}
    }

    // ---------- 事件绑定 ----------
    el.browse.addEventListener('click', browseDir);
    el.scan.addEventListener('click', function () { doScan(false); });
    function queueSearch(ev) {
        clearTimeout(searchTimer);
        if (composing || ev.isComposing) return;
        if (!el.search.value) applyView();
        else searchTimer = setTimeout(applyView, 140);
    }
    el.search.addEventListener('compositionstart', function () { composing = true; clearTimeout(searchTimer); });
    el.search.addEventListener('compositionend', function (ev) { composing = false; queueSearch(ev); });
    el.search.addEventListener('input', queueSearch);
    el.list.addEventListener('scroll', renderWindow);
    if (window.ResizeObserver) new ResizeObserver(function () {
        if (el.list.clientHeight) renderWindow();
    }).observe(el.list);
    var localButton = document.getElementById('btnSfxLocal');
    el.search.addEventListener('vh:libraryFind', function (event) {
        sfxViewMode = 'tree'; inDirectory = false;
        localButton.setAttribute('aria-pressed','false');
        el.search.placeholder = '全库搜索音效或目录';
        el.search.value = event.detail;
        syncSfxViewBtns(); applyView(); el.search.select();
    });
    localButton.addEventListener('click', function () {
        inDirectory = !inDirectory;
        localButton.setAttribute('aria-pressed', String(inDirectory));
        el.search.placeholder = inDirectory ? '搜索当前目录及子目录' : '全库搜索音效或目录';
        applyView();
    });
    el.btnAll.addEventListener('click', function () {
        sfxViewMode = 'tree';
        syncSfxViewBtns();
        collapseSfxTree();
        applyView();
    });
    el.btnFav.addEventListener('click', function () {
        sfxViewMode = 'fav';
        syncSfxViewBtns();
        applyView();
    });

    // 播放条事件（单活动实例控制）
    if (el.playBtn) el.playBtn.addEventListener('click', function () {
        if (curPlaying()) pausePlayback();
        else if (playingPath && curWs) { try { curWs.play(); } catch (e) {} updatePlayState(); }
        else if (visibleFiles.length) playFrom(visibleFiles[0], 0);
    });
    if (el.prevBtn) el.prevBtn.addEventListener('click', function () { nextTrack(-1); });
    if (el.nextBtn) el.nextBtn.addEventListener('click', function () { nextTrack(1); });
    if (el.seek) el.seek.addEventListener('click', function (ev) {
        if (!curWs) return;
        var rect = el.seek.getBoundingClientRect();
        if (!rect.width) return;
        var ratio = (ev.clientX - rect.left) / rect.width;
        if (ratio < 0) ratio = 0; if (ratio > 1) ratio = 1;
        curWs.seekTo(ratio);
        if (!curPlaying()) { try { curWs.play(); } catch (e) {} updatePlayState(); }
        setProgressUI();
    });
    if (el.volSlider) el.volSlider.addEventListener('input', applyVolume);
    if (el.volBtn) el.volBtn.addEventListener('click', function () {
        muted = !muted;
        applyVolume();
        el.volBtn.title = muted ? '取消静音' : '静音';
        el.volBtn.setAttribute('aria-pressed', String(muted));
        var iconOn = el.volBtn.querySelector('.ic-vol-on');
        var iconOff = el.volBtn.querySelector('.ic-vol-off');
        if (iconOn) iconOn.style.display = muted ? 'none' : '';
        if (iconOff) iconOff.style.display = muted ? '' : 'none';
    });

    // 面板内快捷键
    document.addEventListener('keydown', function (ev) {
        var find = (ev.ctrlKey || ev.metaKey) && (ev.key === 'f' || ev.key === 'F');
        if (!find && ev.key !== '/' && ev.key !== 'Escape') return;
        if (!el.search.offsetParent || ev.defaultPrevented || composing || ev.isComposing || ev.keyCode === 229) return;
        var tag = (ev.target && ev.target.tagName) ? ev.target.tagName.toLowerCase() : '';
        var isInput = tag === 'input' || tag === 'textarea' || tag === 'select' || (ev.target && ev.target.isContentEditable);
        if (find || (ev.key === '/' && !isInput)) {
            ev.preventDefault();
            focusSearch();
            return;
        }
        // Esc 关闭右键菜单 / 清空搜索
        if (ev.key === 'Escape') {
            if (el.ctxMenu.style.display === 'block') hideContextMenu();
            else if (ev.target === el.search && el.search.value) {
                ev.preventDefault();
                el.search.value = '';
                applyView();
            }
        }
    });

    // 点击面板空白处关闭右键菜单
    document.addEventListener('click', function (ev) {
        if (el.ctxMenu.style.display === 'block' && !el.ctxMenu.contains(ev.target)) {
            hideContextMenu();
        }
    });

    // 页面就绪后尝试标记上次播放（若初始目录已扫出）
    setTimeout(function () { try { window.__sfxRestorePlay && window.__sfxRestorePlay(); } catch (e) {} }, 1500);

    // 切到音效库 tab 时（由 main.js lazyInit 调用）：目录树/列表已就绪时重新标记上次播放位置
    window.__sfxOnShow = function () {
        try { tryRestoreAfterScan(); } catch (e) {}
    };

    // 重新扫描当前目录（供「从时间轴采集音效」导出后刷新列表用）
    window.__sfxRescan = function () {
        try {
            if (!rootDir) return;
            doScan(false);
        } catch (e) {}
    };

    // 切到音效库 tab 时自动聚焦搜索框
    var sfxTab = document.querySelector('.tab[data-tab="sfx"]');
    if (sfxTab) {
        sfxTab.addEventListener('click', function () {
            setTimeout(focusSearch, 60);
        });
    }

    // 扫描/刷新完成后尝试恢复上次播放位置（仅标记，不自动播放）
    function tryRestoreAfterScan() {
        try {
            var mem = loadPlayMem();
            if (!mem || !mem.path) return;
            // 若文件在当前可见列表，仅做标记
            var item = renderedMap[mem.path];
            if (!item) return;
            markPlayedItem(item, mem);
        } catch (e) {}
    }
    function markPlayedItem(item, mem) {
        try {
            var nm = item.querySelector('.nm') || item.querySelector('.sfx-name');
            if (nm) {
                nm.textContent = (nm.textContent || '').replace(/^\u25b6\s*/, '') + (mem.sec > 0 ? ' ▶' + mem.sec + 's' : ' ▶');
                nm.title = (nm.title || '') + '\n上次播放位置 ' + mem.sec + 's';
            }
        } catch (e) {}
    }

    // ---------- 初始化 ----------
    loadFavs();
    if(window.VHKeys)window.VHKeys.listen('quickStars',refreshStars);
    startProgressTick();
    // 恢复播放记忆提示（放在 doScan 完成后，由扫描回调调用 tryRestoreAfterScan）
    window.__sfxRestorePlay = tryRestoreAfterScan;
    // 自动续播：重进面板时若有记忆且文件存在 → 从记忆位置播放
    window.__sfxAutoResume = function () {
        try {
            var mm = sfxLoadMem();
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
    try {
        var savedDir = localStorage.getItem('sfxDir');
        if (savedDir) {
            el.dir.value = savedDir;
            if (fs.existsSync(savedDir)) doScan(true);   // 用缓存秒开 + 后台刷新
        }
    } catch (e) {}
})();
