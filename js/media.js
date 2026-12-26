// vh-Atelier 素材库：浏览素材目录 → 导入 PR 项目（支持多选/文件夹/进度/防误导入）
(function () {
  var fs, os, path;
  try {
    fs = require('fs');
    os = require('os');
    path = require('path');
  } catch (e) { return; }
  var csInterface = new CSInterface();
  function evalHost(s) { return new Promise(function (r) { csInterface.evalScript(s, r); }); }

  var el = {
    rootSel: document.getElementById('mdRootSel'),
    addRoot: document.getElementById('mdAddRoot'),
    addSubRoot: document.getElementById('mdAddSubRoot'),
    refresh: document.getElementById('mdRefresh'),
    binName: document.getElementById('mdBinName'),
    projInfo: document.getElementById('mdProjInfo'),
    selAll: null,
    selNone: null,
    impSel: document.getElementById('mdImpSel'),
    impFolder: document.getElementById('mdImpFolder'),
    progWrap: null,
    progFill: null,
    progText: null,
    progPct: null,
    tree: document.getElementById('mdTree'),
    files: document.getElementById('mdDetail'),
    detail: document.getElementById('mdDetail'),
    fhead: document.getElementById('mdFHead'),
    flist: document.getElementById('mdFList')
  };
  el.files = el.detail;
  if (!el.tree) return;

  var ROOTS_KEY = 'vh_media_roots';
  var CUR_KEY = 'vh_media_cur';
  var PROJ_KEY = 'vh_media_lastproj';
  var MEDIA_EXT = /\.(mp4|mov|mxf|avi|m4v|webm|mts|m2ts|wav|aiff|mp3|aac|flac|png|jpg|jpeg|webp|gif|bmp|srt)$/i;
  var DOC_EXT = /\.(prproj|docx|pdf|epr|prel|psd|txt|json|aep|pproj|aepx|mogrt|prfpset)$/i;   // 文档/工程/预设类（提供打开动作）
  function fileKind(name) {
    var e = path.extname(name || '').toLowerCase().slice(1);
    if (/^(mp4|mov|mxf|avi|m4v|webm|mts|m2ts)$/i.test(e)) return 'video';
    if (/^(wav|mp3|aiff|aac|flac)$/i.test(e)) return 'audio';
    if (/^(png|jpg|jpeg|webp|gif|bmp)$/i.test(e)) return 'image';
    if (/^(prproj|pproj)$/i.test(e)) return 'prproj';
    if (/^docx$/i.test(e)) return 'docx';
    if (/^pdf$/i.test(e)) return 'pdf';
    if (/^(epr|prel|prfpset|mogrt)$/i.test(e)) return 'preset';
    if (/^(aep|aepx)$/i.test(e)) return 'ae';
    if (/^psd$/i.test(e)) return 'psd';
    if (/^(srt|txt|json)$/i.test(e)) return 'text';
    return '';
  }

  var currentRoot = '';
  var browseDir = '';
  var selFiles = {};       // 全路径 -> true 勾选
  var importing = false;

  function loadJSON(key, def) { try { return JSON.parse(localStorage.getItem(key) || def); } catch (e) { return JSON.parse(def); } }
  function saveJSON(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} }
  function loadRoots() { var a = loadJSON(ROOTS_KEY, '[]'); return Array.isArray(a) ? a : []; }
  function saveRoots(a) { saveJSON(ROOTS_KEY, a); }
  function loadCur() { try { return localStorage.getItem(CUR_KEY) || ''; } catch (e) { return ''; } }
  function saveCur(p) { try { localStorage.setItem(CUR_KEY, p); } catch (e) {} }

  function flash(msg) { try { window.__copyFlash(msg); } catch (e) {} }

  // ===== 目录选择（folderpicker.ps1 浏览对话框）=====
  function locateExtRoot() {
    var r = '';
    try { r = csInterface.getSystemPath('extension'); } catch (_) {}
    if (r && fs.existsSync(path.join(r, 'jsx', 'folderpicker.ps1'))) return r;
    try {
      var d = (typeof __dirname !== 'undefined') ? __dirname : '';
      if (d) {
        var root2 = (path.basename(d).toLowerCase() === 'js') ? path.dirname(d) : d;
        if (fs.existsSync(path.join(root2, 'jsx', 'folderpicker.ps1'))) return root2;
      }
    } catch (_) {}
    return '';
  }
  function pickFolder(initial, title, cb) {
    var last = '';
    try { last = localStorage.getItem('vh_media_lastdir') || ''; } catch (e) {}
    var init = '';
    if (last && fs.existsSync(last)) init = last;
    else if (initial && fs.existsSync(initial)) init = initial;
    else if (initial) { var par = path.dirname(initial); if (fs.existsSync(par)) init = par; }

    var inFile = path.join(os.tmpdir(), 'cep_dir_in_' + Date.now() + '_' + Math.floor(Math.random() * 1e6) + '.txt');
    var outFile = path.join(os.tmpdir(), 'cep_dir_out_' + Date.now() + '_' + Math.floor(Math.random() * 1e6) + '.txt');
    fs.writeFileSync(inFile, JSON.stringify({ path: init, title: title || '选择文件夹' }), 'utf8');
    var extRoot = locateExtRoot();
    var psPath = path.join(extRoot || '', 'jsx', 'folderpicker.ps1');
    if (!fs.existsSync(psPath)) { cb(''); return; }
    var cmd = 'powershell -NoProfile -STA -ExecutionPolicy Bypass -File "' + psPath + '" -Ini "' + inFile + '" -Out "' + outFile + '"';
    require('child_process').exec(cmd, { windowsHide: true }, function (err) {
      try { fs.unlinkSync(inFile); } catch (_) {}
      if (err) { try { fs.unlinkSync(outFile); } catch (_) {} cb(''); return; }
      var p2 = '';
      try { if (fs.existsSync(outFile)) { p2 = fs.readFileSync(outFile, 'utf8').trim(); fs.unlinkSync(outFile); } } catch (e) {}
      if (p2) { try { localStorage.setItem('vh_media_lastdir', p2); } catch (e) {} }
      cb(p2);
    });
  }

  // ===== 工程信息 & 防误导入 =====
  var curProj = null;   // {name, dir, saved, seq}
  async function refreshProjInfo() {
    try {
      var r = await evalHost('meProjectInfo()');
      if (!r) return;
      var j = JSON.parse(r);
      if (j && !j.error) {
        curProj = j;
        el.projInfo.textContent = '🎬 ' + (j.name || '(未命名工程)') + (j.saved ? '' : ' ⚠未保存');
        el.projInfo.title = (j.dir || '') + (j.seq ? '\n序列: ' + j.seq : '');
      } else { el.projInfo.textContent = '⚠ ' + (j && j.error || '检测工程失败'); }
    } catch (e) { el.projInfo.textContent = '⚠ 工程检测失败'; }
  }
  // 导入前确认目标工程：与上次不同则询问
  function confirmProject() {
    if (!curProj) return false;
    if (!curProj.name) return true;
    var last = loadJSON(PROJ_KEY, '{}');
    if (last.name && last.name !== curProj.name) {
      var ok = window.confirm('检测到当前导入目标是工程「' + curProj.name + '」\n上次导入到「' + last.name + '」\n\n确认导入到当前工程吗？');
      if (!ok) return false;
    }
    saveJSON(PROJ_KEY, { name: curProj.name, dir: curProj.dir, t: Date.now() });
    return true;
  }

  // ===== 根路径 =====
  function renderRootSel() {
    var roots = loadRoots();
    el.rootSel.innerHTML = '';
    var oPC = document.createElement('option');
    oPC.value = 'COMPUTER';
    oPC.textContent = '💻 我的电脑（全部磁盘）';
    el.rootSel.appendChild(oPC);
    roots.forEach(function (r) {
      var o = document.createElement('option');
      o.value = r;
      o.textContent = r;
      el.rootSel.appendChild(o);
    });
    var cur = loadCur();
    if (cur === 'COMPUTER' || !cur || roots.indexOf(cur) < 0) el.rootSel.value = 'COMPUTER';
    else el.rootSel.value = cur;
    currentRoot = el.rootSel.value || 'COMPUTER';
    if (currentRoot === 'COMPUTER') { browseDir = 'COMPUTER'; curDirPath = 'COMPUTER'; renderNav(); }
    else { browseDir = currentRoot; renderNav(); }
  }
  function setRoot(p) {
    if (!p || p === 'COMPUTER') return;
    if (!fs.existsSync(p)) return;
    var roots = loadRoots();
    if (roots.indexOf(p) < 0) roots.push(p);
    saveRoots(roots);
    currentRoot = p;
    browseDir = p;
    saveCur(p);
    renderRootSel();
    el.rootSel.value = p;
  }

  // 递归清空目录树的子节点缓存（保留展开状态），刷新时用
  function invalidateTree(node) {
    if (!node) return;
    if (node.children) {
      node.children.forEach(invalidateTree);
      node.children = null;
    }
  }
  // 刷新：重扫当前目录与左侧树（外部新增的文件/文件夹立刻可见）
  function refreshMedia() {
    try { invalidateTree(treeModel); } catch (e) {}
    try { renderNav(); } catch (e) {}
    flash('已刷新：' + (browseDir === 'COMPUTER' ? '我的电脑' : (dirName(browseDir) || browseDir)));
  }

  el.addRoot.addEventListener('click', function () {
    pickFolder(el.rootSel.value || '', '选择素材根目录', function (p) { if (p) setRoot(p); });
  });
  el.addSubRoot.addEventListener('click', function () {
    if (browseDir && fs.existsSync(browseDir)) setRoot(browseDir);
    else flash('当前无浏览目录');
  });
  if (el.refresh) el.refresh.addEventListener('click', refreshMedia);
  el.rootSel.addEventListener('change', function () {
    currentRoot = el.rootSel.value || 'COMPUTER';
    saveCur(currentRoot);
    if (currentRoot === 'COMPUTER') {
      browseDir = 'COMPUTER';
      renderNav();
      // 注意：el.detail 是 mdFHead + mdFList 的父容器，直接写它的 innerHTML 会把
      // 这两个子元素一起销毁，导致后续 renderFilePanel 因找不到元素而永久返回，
      // 右侧列表就再也不显示了。所以只更新 mdFHead，保留 mdFList 结构。
      if (el.fhead) {
        el.fhead.innerHTML = '<span class="hint" style="padding:6px 4px;">← 选择左侧磁盘或文件夹查看内容</span>';
      }
      if (el.flist) el.flist.innerHTML = '';
    }
    else if (currentRoot) { browseDir = currentRoot; renderNav(); }
  });

  // ===== 目录 =====
  // 自然排序：1.mp4 < 2.mp4 < 10.mp4（数字段按数值比较，其余按字符）
  function natCmp(a, b) {
    var ra = String(a).split(/(\d+)/);
    var rb = String(b).split(/(\d+)/);
    var n = Math.max(ra.length, rb.length);
    for (var i = 0; i < n; i++) {
      var x = ra[i], y = rb[i];
      if (x === undefined) return -1;
      if (y === undefined) return 1;
      var nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
      if (nx && ny) {
        var diff = parseInt(x, 10) - parseInt(y, 10);
        if (diff !== 0) return diff;
        if (x.length !== y.length) return x.length - y.length;
      } else if (nx !== ny) {
        return nx ? -1 : 1;
      } else {
        var c = x.localeCompare(y, 'zh-CN');
        if (c !== 0) return c;
      }
    }
    return 0;
  }
  function listDirs(p) {
    try {
      return fs.readdirSync(p, { withFileTypes: true })
        .filter(function (e) { return e.isDirectory(); })
        .map(function (e) { return e.name; })
        .filter(function (n) { return n.charAt(0) !== '.'; })
        .sort(natCmp);
    } catch (e) { return []; }
  }
  // 一次异步遍历得到两份列表，网络盘读取期间仍可切目录。
  function readMediaDir(p) {
    return new Promise(function (resolve) {
      fs.readdir(p, {withFileTypes:true}, function (err, entries) {
        var dirs=[], files=[];
        (entries||[]).forEach(function(e){
          if(e.isDirectory() && e.name.charAt(0)!=='.') dirs.push(e.name);
          else if(e.isFile() && (MEDIA_EXT.test(e.name)||DOC_EXT.test(e.name))) files.push(e.name);
        });
        resolve({dirs:dirs.sort(natCmp), files:files.sort(natCmp), error:err});
      });
    });
  }
  function renderRows(items, seq, rowForItem) {
    var index=0;
    function batch(){
      if(seq!==searchSeq)return;
      var frag=document.createDocumentFragment(), stop=Math.min(items.length,index+80);
      for(;index<stop;index++){
        var itemRow=rowForItem(items[index]);
        if(itemRow)frag.appendChild(itemRow);
      }
      el.flist.appendChild(frag);
      if(index<items.length)requestAnimationFrame(batch);
    }
    batch();
  }
  function dirName(p) {
    var b = path.basename(p);
    return b || p;
  }

  function renderNav() {
    var dir = browseDir;
    el.tree.innerHTML = '';
    if (dir === 'COMPUTER') { renderComputerNav(); renderFilePanel(dir); return; }
    if (dir) { try { localStorage.setItem('mdCurDir', dir); } catch (e) {} }
    // 面包屑
    var crumb = document.createElement('div');
    crumb.className = 'md-crumb';
    function pushCrumb(label, full, isLast) {
      var sp = document.createElement('span');
      sp.className = 'md-crumb-item' + (isLast ? ' cur' : '');
      sp.textContent = label;
      sp.title = full;
      if (!isLast) sp.addEventListener('click', function () { browseDir = full; renderNav(); });
      crumb.appendChild(sp);
      if (!isLast) { var sep = document.createElement('span'); sep.textContent = ' › '; crumb.appendChild(sep); }
    }
    if (dir === currentRoot) {
      pushCrumb(dirName(currentRoot) || currentRoot, currentRoot, true);
    } else if (currentRoot === 'COMPUTER') {
      // 从「我的电脑」进入盘/目录：面包屑 = 我的电脑 › 盘符 › 逐级真实目录
      pushCrumb('我的电脑', 'COMPUTER', false);
      var driveM = /^([A-Za-z]):[\\/]?/.exec(dir);
      if (driveM) {
        var driveRoot = driveM[1].toUpperCase() + ':/';
        var restPath = dir.slice(driveM[0].length).replace(/[\\/]+$/, '');
        if (!restPath) {
          pushCrumb(driveRoot, driveRoot, true);
        } else {
          pushCrumb(driveRoot, driveRoot, false);
          var acc2 = driveRoot;
          var parts2 = restPath.split(/[\\/]+/);
          parts2.forEach(function (pp, idx) {
            acc2 = path.join(acc2, pp);
            pushCrumb(pp, acc2, idx === parts2.length - 1);
          });
        }
      } else {
        pushCrumb(dirName(dir) || dir, dir, true);
      }
    } else {
      pushCrumb(dirName(currentRoot), currentRoot, false);
      var rel = path.relative(currentRoot, dir);
      var parts = rel.split(path.sep);
      var acc = currentRoot;
      parts.forEach(function (pp, idx) {
        acc = path.join(acc, pp);
        pushCrumb(pp, acc, idx === parts.length - 1);
      });
    }
    el.tree.appendChild(crumb);

    if (dir !== currentRoot) {
      var parent = path.dirname(dir);
      var upRow = document.createElement('div');
      upRow.className = 'md-tree-item md-up';
      upRow.textContent = '⬆ 上级目录';
      upRow.title = parent;
      upRow.addEventListener('click', function () { if (fs.existsSync(parent)) { browseDir = parent; renderNav(); } });
      el.tree.appendChild(upRow);
    }
    // 目录树：以 currentRoot 为根，只放文件夹（文件在右侧列表）
    if (!treeModel || treeModel.abs !== currentRoot) {
      treeModel = makeNode(currentRoot, dirName(currentRoot) || currentRoot, 0);
      if (browseDir && browseDir !== currentRoot) expandAncestors(browseDir);
    }
    renderTree();
    renderFilePanel(browseDir);
  }

  // ===== 目录树（纯文件夹，数据驱动）=====
  var treeModel = null;      // { abs, name, depth, children: [] | null }
  var expandedSet = {};      // abs -> true
  var curDirPath = '';       // 当前选中目录（用于行高亮）

  function makeNode(abs, name, depth) {
    return { abs: abs, name: name || dirName(abs), depth: depth, children: null };
  }
  // 懒加载子目录（只目录，不含文件）
  function ensureChildren(node) {
    if (node.children) return node.children;
    var kids = [];
    if (node.abs === 'COMPUTER') {
      listDrives().forEach(function (d) { kids.push(makeNode(d, d, node.depth + 1)); });
    } else {
      listDirs(node.abs).forEach(function (s) { kids.push(makeNode(path.join(node.abs, s), s, node.depth + 1)); });
    }
    node.children = kids;
    return kids;
  }
  // 子目录数量（不展开也能显示箭头）
  function subCount(node) {
    if (node.children) return node.children.length;
    if (node.abs === 'COMPUTER') return listDrives().length;
    return 1;  // 未展开时先显示箭头，避免为每个子目录同步读盘。
  }
  // 把 target 路径的祖先链全部展开（用于恢复上次位置 / 搜索定位 / 面包屑跳转）
  // 关键：chain 是从根往下排的「逐级路径」，但不一定包含根本身，
  //      所以循环里必须「每一轮先在当前节点的子级里找 chain[i]」，
  //      找不到时才跳过（而当 chain[i] 就是当前节点本身时直接前进到下一轮）。
  //      旧实现在第一轮就 break，导致整条链从来展开不出来。
  function expandAncestors(target) {
    if (!treeModel || !target || target === 'COMPUTER') return;
    // 统一分隔符（path.dirname 在 Windows 会产出反斜杠，直接比较会不相等）
    var norm = function (p) { return String(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase(); };
    var rootLen = treeModel.abs.length;
    var chain = [];
    var probe = String(target);
    while (probe && probe.length >= rootLen) {
      chain.unshift(probe);
      var p2 = path.dirname(probe);
      if (p2 === probe) break;
      probe = p2;
    }
    // 根自身永远展开
    var node = treeModel;
    expandedSet[node.abs] = true;

    for (var i = 0; i < chain.length; i++) {
      var want = norm(chain[i]);
      // 情况 A：chain[i] 就是当前节点 → 直接前进（不需要匹配）
      if (want === norm(node.abs)) continue;
      // 情况 B：在当前节点的子级里找
      var kids = ensureChildren(node);
      var hit = null;
      for (var k = 0; k < kids.length; k++) {
        if (norm(kids[k].abs) === want) { hit = kids[k]; break; }
      }
      if (!hit) {
        // 找不到说明这条路径不在当前树里（比如被跳过/权限不足），停止下钻
        // 但已展开的部分保留，用户至少能看到最近的可见祖先
        break;
      }
      node = hit;
      expandedSet[node.abs] = true;   // 途经的每一级都展开
    }
  }

  function renderTree() {
    if (!el.tree) return;
    // 保留面包屑等已插入的前置节点，只重建树本体
    var oldWrap = el.tree.querySelector('.md-tree-body');
    if (oldWrap) oldWrap.parentNode.removeChild(oldWrap);
    var wrap = document.createElement('div');
    wrap.className = 'md-subwrap md-tree-body';
    if (!treeModel) { el.tree.appendChild(wrap); return; }
    (function walk(node) {
      if (expandedSet[node.abs]) ensureChildren(node);
      wrap.appendChild(makeDirRow(node));
      if (expandedSet[node.abs]) {
        ensureChildren(node).forEach(walk);
      }
    })(treeModel);
    el.tree.appendChild(wrap);
  }

  // 目录行：单击 = 选中 + 自动展开下一层；点箭头只切换展开/收起
  function makeDirRow(node) {
    var abs = node.abs;
    var row = document.createElement('div');
    row.className = 'md-tree-item md-subdir' + (abs === curDirPath ? ' sel' : '');
    row.style.paddingLeft = (6 + node.depth * 12) + 'px';
    var kids = subCount(node);
    var caret = document.createElement('span');
    caret.className = 'caret';
    caret.textContent = kids ? (expandedSet[abs] ? '▾' : '▸') : '';
    caret.style.cssText = 'display:inline-block;width:22px;height:20px;line-height:18px;text-align:center;color:var(--accent);cursor:pointer;border-radius:4px;font-size:13px;flex:0 0 auto;';
    caret.title = kids ? '展开/收起' : '';
    var ico = document.createElement('span');
    ico.textContent = abs === 'COMPUTER' ? '💻 ' : '📁 ';
    var lbl = document.createElement('span');
    lbl.textContent = node.name;
    lbl.title = abs;
    lbl.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    row.appendChild(caret); row.appendChild(ico); row.appendChild(lbl);
    row.addEventListener('click', function (ev) {
      if (ev.target === caret) {
        if (expandedSet[abs]) delete expandedSet[abs]; else expandedSet[abs] = true;
        renderTree();
        return;
      }
      // 行身：选中该目录，并自动展开下一层（与音乐库一致）
      browseDir = curDirPath = abs;
      if (absentExpandedFallback(abs, node)) expandedSet[abs] = true;
      try { localStorage.setItem('mdCurDir', abs); } catch (e) {}
      renderTree();
      renderFilePanel(abs);
    });
    return row;
  }
  function absentExpandedFallback(abs, node) {
    if (expandedSet[abs]) return false;
    try { return subCount(node) > 0; } catch (e) { return false; }
  }
  // 「我的电脑」虚拟浏览：列本机盘符
  function listDrives() {
    var out = [];
    for (var i = 0; i < 26; i++) {
      var d = String.fromCharCode(65 + i) + ':/';
      try { if (fs.existsSync(d)) out.push(d); } catch (e) {}
    }
    return out;
  }
  function renderComputerNav() {
    if (!el.tree) return;
    // 统一走树模型：把「我的电脑」当作根节点，盘符是一级子节点。
    // 旧实现只画盘符那一层，expandedSet 设了也不渲染子级，所以永远"进不去"。
    el.tree.innerHTML = '';
    var crumb = document.createElement('div');
    crumb.className = 'md-crumb';
    var sp = document.createElement('span');
    sp.className = 'md-crumb-item cur';
    sp.textContent = '💻 我的电脑';
    crumb.appendChild(sp);
    el.tree.appendChild(crumb);

    // 树根 = COMPUTER；盘符由 ensureChildren 提供（见该函数）
    treeModel = makeNode('COMPUTER', '我的电脑', 0);
    expandedSet['COMPUTER'] = true;
    var wrap = document.createElement('div');
    wrap.className = 'md-subwrap md-tree-body';

    // 盘符行（自己实现，因为要显示卷标与 💽 图标）
    var driveRows = [];
    (function walk(node) {
      var abs = node.abs;
      if (abs === 'COMPUTER') {
        // 根节点不显示行，直接展开它的孩子
        ensureChildren(node).forEach(walk);
        return;
      }
      var row = document.createElement('div');
      var isDrive = /^[A-Za-z]:[\\/]?$/.test(abs);
      row.className = 'md-tree-item md-subdir' + (abs === curDirPath ? ' sel' : '');
      row.style.paddingLeft = (6 + node.depth * 12) + 'px';
      row.dataset.drive = isDrive ? abs : '';
      row.dataset.path = abs;
      if (expandedSet[abs]) ensureChildren(node);
      var kids = subCount(node);
      var caret = document.createElement('span');
      caret.className = 'caret';
      caret.textContent = (kids || !node.children) ? (expandedSet[abs] ? '▾' : '▸') : '';
      caret.style.cssText = 'display:inline-block;width:22px;height:20px;line-height:18px;text-align:center;color:var(--accent);cursor:pointer;border-radius:4px;font-size:13px;flex:0 0 auto;';
      var ico = document.createElement('span');
      ico.textContent = isDrive ? '💽 ' : '📁 ';
      var lbl = document.createElement('span');
      lbl.className = isDrive ? 'dlbl' : '';
      lbl.textContent = isDrive ? (abs + '（读取卷标…）') : node.name;
      lbl.title = abs;
      row.appendChild(caret); row.appendChild(ico); row.appendChild(lbl);
      row.__node = node;

      row.addEventListener('click', function (ev) {
        if (ev.target === caret) {
          if (expandedSet[abs]) delete expandedSet[abs];
          else expandedSet[abs] = true;
          renderComputerNav();
          return;
        }
        // 行身：选中 + 展开下一层 + 更新右侧
        browseDir = curDirPath = abs;
        expandedSet[abs] = true;
        try { localStorage.setItem('mdCurDir', abs); } catch (e) {}
        renderComputerNav();
        renderFilePanel(abs);
      });
      wrap.appendChild(row);
      if (isDrive) driveRows.push(row);

      if (expandedSet[abs]) {
        ensureChildren(node).forEach(walk);
      }
    })(treeModel);

    el.tree.appendChild(wrap);
    // 卷标只读一次（缓存），不再每次点击都等 PowerShell
    loadDriveLabels(driveRows);
  }
  // 盘符卷标缓存（避免每次点击盘符都重启 PowerShell 等 1 秒）
  var _driveLabelsCache = null;      // { 'C:': '系统', ... }  null = 尚未读取
  var _driveLabelsPending = false;
  var _driveLabelWaiters = [];       // 等待卷标结果的渲染批次

  // 用 PowerShell 临时脚本一次拿全部盘符卷标（内联引号易碎，写 ps1 文件最稳）；拿不到就保留盘符
  function loadDriveLabels(rows) {
    try {
      // 已缓存 → 直接套用，不再跑 PowerShell
      if (_driveLabelsCache) { applyDriveLabels(rows); return; }
      // 正在读取 → 先挂上，读完会统一重绘（避免并发起一堆 PowerShell）
      if (_driveLabelsPending) {
        _driveLabelWaiters.push(rows);
        return;
      }
      _driveLabelsPending = true;
      _driveLabelWaiters.push(rows);
      var os = require('os');
      var stamp = Date.now();
      var tmpPs = path.join(os.tmpdir(), 'vh_drivelabel_' + stamp + '.ps1');
      var tmpOut = path.join(os.tmpdir(), 'vh_drivelabel_' + stamp + '.txt');
      var script = [
        '$out = @()',
        '$fso = New-Object -ComObject Scripting.FileSystemObject',
        'foreach ($drv in $fso.Drives) {',
        '  $v = ""',
        '  try { $v = $drv.VolumeName } catch { $v = "" }',
        '  $out += ($drv.DriveLetter + ":|" + $v)',
        '}',
        '[System.IO.File]::WriteAllLines("' + tmpOut + '", $out, [System.Text.Encoding]::UTF8)'
      ].join('\r\n');
      fs.writeFileSync(tmpPs, script, 'utf8');
      var cp = require('child_process');
      var ps = 'powershell -NoProfile -ExecutionPolicy Bypass -File "' + tmpPs + '"';
      cp.exec(ps, { windowsHide: true, timeout: 12000 }, function (err) {
        try { fs.unlinkSync(tmpPs); } catch (e) {}
        var map = {};
        try {
          var txt = fs.readFileSync(tmpOut, 'utf8');
          String(txt).split(/[\r\n]+/).forEach(function (line) {
            var p2 = line.indexOf('|');
            if (p2 > 0) { map[line.slice(0, p2).trim().toUpperCase()] = line.slice(p2 + 1).trim(); }
          });
        } catch (e) {}
        try { fs.unlinkSync(tmpOut); } catch (e) {}
        _driveLabelsCache = map;
        _driveLabelsPending = false;
        var waiters = _driveLabelWaiters.slice();
        _driveLabelWaiters.length = 0;
        waiters.forEach(function (rs) {
          try { applyDriveLabels(rs); } catch (e) {}
        });
      });
    } catch (e) {
      _driveLabelsPending = false;
    }
  }
  // 把缓存里的卷标套到盘符行上
  function applyDriveLabels(rows) {
    var map = _driveLabelsCache || {};
    rows.forEach(function (row) {
      var d = (row.dataset.drive || '').toUpperCase();
      var lbl = row.querySelector('.dlbl');
      if (!lbl) return;
      var vol = map[d];
      if (vol) {
        lbl.textContent = d + ' [' + vol + ']';
        row.title = d + '  (' + vol + ')';
      } else if (d) {
        lbl.textContent = d;
      }
    });
  }

  // ===== 右侧文件列表（支持多选）=====
  // 选中某个目录：右侧头部显示路径+统计，列表显示该目录文件
  function showDirDetail(dir) {
    renderFilePanel(dir);
  }
  async function renderFilePanel(dir) {
    var seq=++searchSeq;
    if(searchTimer){clearTimeout(searchTimer);searchTimer=null;}
    // 自愈：若 mdFHead/mdFList 曾被误抹掉（旧版 bug），重新取引用并重建结构
    if (!el.fhead || !el.fhead.parentNode) el.fhead = document.getElementById('mdFHead');
    if (!el.flist || !el.flist.parentNode) el.flist = document.getElementById('mdFList');
    if (el.detail && (!el.fhead || !el.flist)) {
      el.detail.innerHTML = '<div class="md-fhead" id="mdFHead"></div><div class="md-flist" id="mdFList"></div>';
      el.fhead = document.getElementById('mdFHead');
      el.flist = document.getElementById('mdFList');
    }
    if (!el.fhead || !el.flist) return;
    curDirPath = dir;
    el.fhead.innerHTML = '';
    el.flist.innerHTML = '';
    if (!dir || dir === 'COMPUTER') {
      var hint0 = document.createElement('div');
      hint0.className = 'hint';
      hint0.style.padding = '6px 4px';
      hint0.textContent = '← 选择左侧磁盘或文件夹查看内容';
      el.fhead.appendChild(hint0);
      return;
    }
    el.fhead.textContent='正在读取目录…';
    var contents=await readMediaDir(dir);
    if(seq!==searchSeq)return;
    if(contents.error){el.fhead.textContent='无法读取目录，请检查磁盘和权限';return;}
    el.fhead.textContent='';
    var files=contents.files, subs=contents.dirs;
    // 头部：目录名 + 统计 + 导入整个目录
    var ttl = document.createElement('div');
    ttl.className = 'md-fcap';
    ttl.textContent = dirName(dir) || dir;
    ttl.title = dir;
    el.fhead.appendChild(ttl);
    var info = document.createElement('div');
    info.className = 'md-finfo';
    info.textContent = (subs.length ? subs.length + ' 文件夹 · ' : '') + files.length + ' 文件';
    el.fhead.appendChild(info);
    var impBtn = document.createElement('button');
    impBtn.type = 'button';
    impBtn.textContent = '📁 导入整个目录';
    impBtn.className = 'secondary mini';
    impBtn.style.cssText = 'color:#7fd68b;border-color:#2a5a3a;margin-left:auto;flex:0 0 auto;';
    impBtn.addEventListener('click', function () {
      if (confirmProject()) importFolderTree(dir, (el.binName.value || '').trim() || '素材');
    });
    el.fhead.appendChild(impBtn);
    // 列表：文件项（复用 makeFileLeaf：拖拽/多选/预览/双击导入）
    if (!files.length) {
      var empty = document.createElement('div');
      empty.className = 'hint';
      empty.style.padding = '10px 4px';
      empty.textContent = subs.length ? '该目录没有直接包含的文件，展开左侧子文件夹看看' : '空目录';
      el.flist.appendChild(empty);
      return;
    }
    renderRows(files,seq,function (fn) {
      return makeFileLeaf(path.join(dir,fn), fn, dir);
    });
  }
  // 文件行：构建一个可拖拽/可点的文件项（用于右侧文件列表 el.flist）
  function makeFileLeaf(full, name, dir) {
    var ext = path.extname(name).toLowerCase().slice(1);
    var kind = fileKind(name);
    var icon = { mp4: '🎬', mov: '🎬', mxf: '🎬', avi: '🎬', m4v: '🎬', webm: '🎬', mts: '🎬', m2ts: '🎬', wav: '🔊', mp3: '🎵', aiff: '🔊', aac: '🎵', flac: '🎵', png: '🖼', jpg: '🖼', jpeg: '🖼', webp: '🖼', gif: '🖼', srt: '📝' }[ext] || (kind === 'prproj' ? '🎬PR' : kind === 'docx' ? '📄' : kind === 'pdf' ? '📕' : kind === 'preset' ? '⚙️' : kind === 'psd' ? '🎨' : kind === 'ae' ? '✨' : kind === 'text' ? '📝' : '📄');
    var isMedia = ['video', 'audio', 'image'].indexOf(kind) >= 0;
    var row = document.createElement('div');
    row.className = 'md-file md-leaf' + (selFiles[full] ? ' sel' : '');
    row.innerHTML = '<span class="md-ic">' + icon + '</span><span class="md-fn"></span>';
    row.querySelector('.md-fn').textContent = name;
    row.title = full;
    row.draggable = true;
    row.addEventListener('dragstart', function (ev) {
      try { ev.dataTransfer.setData('com.adobe.cep.dnd.file.0', full); ev.dataTransfer.setData('text/plain', full); ev.dataTransfer.effectAllowed = 'copy'; } catch (e) {}
    });
    row.addEventListener('dragend', function () { closePreview(); });
    row.addEventListener('click', function (ev) {
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey) {
        if (selFiles[full]) delete selFiles[full]; else selFiles[full] = true;
        row.classList.toggle('sel', !!selFiles[full]);
        updateSelCount();
        return;
      }
      Object.keys(selFiles).forEach(function (k) { delete selFiles[k]; });
      selFiles[full] = true;
      var all = (el.flist || el.tree).querySelectorAll('.md-file.sel');
      all.forEach(function (r) { r.classList.remove('sel'); });
      row.classList.add('sel');
      updateSelCount();
      showFileDetail(full, name, kind, isMedia);
      if (isMedia) openPreview(full, name);
    });
    row.addEventListener('dblclick', function () {
      if (isMedia) { var bin = (el.binName.value || '').trim() || '素材'; if (confirmProject()) importList([full], bin, '导入 ' + name); }
      else { openWithSystem(full); }
    });
    return row;
  }
  // 右侧：文件详情（显示在右栏头部，不破坏下方文件列表）
  function showFileDetail(full, name, kind, isMedia) {
    if (!el.fhead) return;
    el.fhead.innerHTML = '';
    var ttl = document.createElement('div');
    ttl.className = 'md-fcap';
    ttl.textContent = name;
    ttl.title = full;
    el.fhead.appendChild(ttl);
    try {
      var st = fs.statSync(full);
      var sz = st.size;
      var szTxt = sz < 1048576 ? Math.round(sz / 1024) + ' KB' : (sz / 1048576).toFixed(2) + ' MB';
      var meta = document.createElement('div');
      meta.className = 'md-finfo';
      meta.style.whiteSpace = 'pre-wrap';
      meta.textContent = (kind || '未知') + ' · ' + szTxt + ' · ' + (st.mtime ? st.mtime.toLocaleString() : '');
      el.fhead.appendChild(meta);
    } catch (e) {}
    var btns = document.createElement('div');
    btns.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;margin-top:4px;';
    if (isMedia) {
      var b1 = document.createElement('button'); b1.type='button'; b1.textContent='👁 预览'; b1.className='secondary mini';
      b1.addEventListener('click', function () { openPreview(full, name); }); btns.appendChild(b1);
      var b2 = document.createElement('button'); b2.type='button'; b2.textContent='⬇ 导入素材箱'; b2.className='secondary mini';
      b2.style.cssText='color:#7fd68b;border-color:#2a5a3a;';
      b2.addEventListener('click', function () { var bin=(el.binName.value||'').trim()||'素材'; if(confirmProject()) importList([full],bin,'导入 '+name); }); btns.appendChild(b2);
    } else if (kind === 'docx' || kind === 'pdf') {
      var bd = document.createElement('button'); bd.type='button'; bd.textContent='📖 剧本阅读'; bd.className='secondary mini';
      bd.addEventListener('click', function () { if (window.__openDocxByPath) window.__openDocxByPath(full); else openWithSystem(full); }); btns.appendChild(bd);
    } else {
      var bo = document.createElement('button'); bo.type='button'; bo.textContent='▶ 打开'; bo.className='secondary mini';
      bo.addEventListener('click', function () { openWithSystem(full); }); btns.appendChild(bo);
    }
    var b3 = document.createElement('button'); b3.type='button'; b3.textContent='📂 定位'; b3.className='secondary mini';
    b3.addEventListener('click', function () { try { require('child_process').exec('explorer /select,"' + full + '"', { windowsHide: true }); } catch (e) {} });
    btns.appendChild(b3);
    el.fhead.appendChild(btns);
  }
  // 兼容旧调用：renderFiles(dir) → 显示目录详情
  function renderFiles(dir) { showDirDetail(dir); }

  // ==================== 搜索 ====================
  // 需求：模糊搜索 + 能搜到文件夹 + 关键字实时高亮。
  // 设计要点：
  //   1. 默认只搜当前目录（快），可切「含子目录」递归
  //   2. 按相关度排序：完全等于 > 开头匹配 > 包含 > 子序列（模糊）
  //   3. 高亮不替换原文本：先 escapeHtml 再插入 <span class="md-hl">
  var searchQuery = '';
  var searchDeep = false;
  var searchTimer = null;
  var searchSeq = 0;

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // 把关键词在文本里的命中片段包成高亮标签。q 已是小写。
  function highlight(text, q) {
    var safe = escHtml(text);
    if (!q) return safe;
    var low = safe.toLowerCase();
    var out = '';
    var i = 0;
    var from = 0;
    while (i < low.length) {
      var at = low.indexOf(q, from);
      if (at < 0) break;
      out += safe.slice(from, at);
      out += '<span class="md-hl">' + safe.slice(at, at + q.length) + '</span>';
      from = at + q.length;
      i = from;
    }
    out += safe.slice(from);
    return out;
  }

  // 模糊打分：返回 0 表示不匹配；数字越大越相关
  function fuzzyScore(name, q) {
    if (!q) return 1;
    var n = String(name || '').toLowerCase();
    if (!n) return 0;
    if (n === q) return 1000;
    var idx = n.indexOf(q);
    if (idx === 0) return 800 - Math.min(200, n.length - q.length);
    if (idx > 0) return 600 - Math.min(200, idx) - Math.min(100, n.length - q.length);
    // 子序列匹配：关键字字符按顺序出现即算命中（模糊）
    var pi = 0;
    var hits = 0;
    var firstAt = -1;
    for (var i = 0; i < n.length && pi < q.length; i++) {
      if (n[i] === q[pi]) {
        if (firstAt < 0) firstAt = i;
        pi++;
        hits++;
      }
    }
    if (pi < q.length) return 0;
    // 命中密度越高、越靠前越相关
    return 300 + hits * 10 - Math.min(150, firstAt * 5);
  }

  // 递归收集目录下的条目。
  // 关键：必须有「扫描节点总数」硬上限，否则搜一个不存在的词会把整盘走完 → 界面卡死。
  // 之前 limit 只限制「推送结果数」，不限制「遍历量」，所以含子目录模式下必卡。
  var SCAN_MAX_DIRS = 2500;      // 最多遍历多少个目录
  var SCAN_MAX_MS = 4000;        // 最多扫多久（毫秒）
  var SCAN_MAX_DEPTH = 8;        // 最大递归深度
  // 这些目录平时不需要搜，跳过能省大量时间
  var SKIP_DIR_NAMES = {
    'node_modules': 1, '$recycle.bin': 1, 'system volume information': 1,
    'windows': 1, 'winsxs': 1, 'programdata': 1, '.git': 1, '__pycache__': 1,
    'appdata': 1, 'application data': 1, 'local settings': 1, 'temp': 1
  };

  async function collectEntries(root, q, deep, limit, seq) {
    limit = limit || 800;
    var out = [];
    var stack = [{ dir: root, rel: '', depth: 0 }];
    var dirsScanned = 0;
    var t0 = Date.now();
    var truncated = false;

    while (stack.length && out.length < limit) {
      // 三重刹车：目录数 / 耗时 / 深度
      if (dirsScanned >= SCAN_MAX_DIRS) { truncated = true; break; }
      if (Date.now() - t0 > SCAN_MAX_MS) { truncated = true; break; }

      var cur = stack.shift();
      dirsScanned++;

      var contents=await readMediaDir(cur.dir);
      if(seq!==searchSeq)return null;
      var subs=contents.dirs, files=contents.files;
      if(contents.error)truncated=true;

      // 文件夹：自身名字参与匹配
      for (var i = 0; i < subs.length; i++) {
        var dn = subs[i];
        var dsc = fuzzyScore(dn, q);
        var subRel = cur.rel ? (cur.rel + '/' + dn) : dn;
        if (dsc > 0) {
          out.push({
            kind: 'dir',
            name: dn,
            full: path.join(cur.dir, dn),
            rel: subRel,
            score: dsc
          });
        }
        if (deep && cur.depth < SCAN_MAX_DEPTH) {
          if (!SKIP_DIR_NAMES[String(dn).toLowerCase()]) {
            stack.push({ dir: path.join(cur.dir, dn), rel: subRel, depth: cur.depth + 1 });
          }
        }
      }

      // 文件
      for (var k = 0; k < files.length; k++) {
        var fn = files[k];
        var fsc = fuzzyScore(fn, q);
        if (fsc > 0) {
          out.push({
            kind: 'file',
            name: fn,
            full: path.join(cur.dir, fn),
            rel: cur.rel ? (cur.rel + '/' + fn) : fn,
            score: fsc
          });
        }
      }
    }
    if (stack.length) truncated = true;

    // 文件夹优先一点点，其次按分数
    out.sort(function (a, b) {
      if (a.score !== b.score) return b.score - a.score;
      if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name, 'zh');
    });
    if(out.length>limit){out.length=limit;truncated=true;}
    out.__truncated = truncated;
    out.__scanned = dirsScanned;
    return out;
  }

  // 渲染搜索结果到右侧列表
  async function renderSearchResults() {
    if (!el.fhead || !el.flist) return;
    el.fhead.innerHTML = '';
    el.flist.innerHTML = '';

    var q = String(searchQuery || '').trim().toLowerCase();
    if (!q) { renderFilePanel(curDirPath); return; }

    var base = curDirPath && curDirPath !== 'COMPUTER' ? curDirPath : '';
    if (!base) {
      var h0 = document.createElement('div');
      h0.className = 'hint';
      h0.style.padding = '6px 4px';
      h0.textContent = '先选一个文件夹，再搜索';
      el.fhead.appendChild(h0);
      return;
    }

    var seq = ++searchSeq;
    var entries = await collectEntries(base, q, searchDeep, 800, seq);
    if (seq !== searchSeq) return;   // 有更新的搜索，丢弃本次

    el.fhead.textContent='';
    // 头部统计
    var ttl = document.createElement('div');
    ttl.className = 'md-fcap';
    ttl.textContent = '搜索：' + searchQuery;
    el.fhead.appendChild(ttl);

    var info = document.createElement('div');
    info.className = 'md-finfo';
    var nDir = 0, nFile = 0;
    entries.forEach(function (e) { if (e.kind === 'dir') nDir++; else nFile++; });
    info.innerHTML = '<span class="md-search-hit">' + entries.length + '</span> 项'
      + (nDir ? ' · ' + nDir + ' 文件夹' : '')
      + (nFile ? ' · ' + nFile + ' 文件' : '')
      + (searchDeep ? ' · 含子目录' : ' · 仅当前层')
      + (entries.__truncated ? ' · <span style="color:#e0b96a;">已达扫描上限，结果可能不全</span>' : '');
    el.fhead.appendChild(info);

    if (!entries.length) {
      var empty = document.createElement('div');
      empty.className = 'hint';
      empty.style.padding = '12px 6px';
      empty.textContent = searchDeep
        ? '没找到匹配项。换个关键词试试。'
        : '当前层没找到。点右侧「仅当前层」可切换为搜索所有子目录。';
      el.flist.appendChild(empty);
      return;
    }

    renderRows(entries,seq,function (e) {
      var row;
      if (e.kind === 'dir') {
        row = document.createElement('div');
        row.className = 'md-file';
        row.innerHTML = '<span class="md-ic">📁</span><span class="md-fn"></span>';
        var fnEl = row.querySelector('.md-fn');
        fnEl.innerHTML = highlight(e.name, q);
        if (e.rel && e.rel !== e.name) {
          var sub = document.createElement('span');
          sub.style.cssText = 'font-size:9.5px;opacity:.45;margin-left:6px;';
          sub.textContent = e.rel;
          fnEl.appendChild(sub);
        }
        row.title = e.full;
        row.addEventListener('click', function () { gotoDirFromSearch(e.full); });
      } else {
        row = makeFileLeaf(e.full, e.name, path.dirname(e.full));
        if (row) {
          var fname = row.querySelector('.md-fn');
          if (fname) {
            fname.innerHTML = highlight(e.name, q);
            if (e.rel && e.rel !== e.name) {
              var sub2 = document.createElement('span');
              sub2.style.cssText = 'font-size:9.5px;opacity:.45;margin-left:6px;';
              sub2.textContent = path.dirname(e.rel) || '';
              fname.appendChild(sub2);
            }
          }
        }
      }
      return row;
    });
  }

  // 从搜索结果跳到某个文件夹：在左侧目录树里展开并高亮定位。
  // 之前这里调用了 openDir()，但这个函数根本不存在（原文件里从来没有），
  // 所以点文件夹结果完全没反应。正确做法是走现有的 browseDir + renderNav 机制。
  function gotoDirFromSearch(target) {
    if (!target) return;

    // 目标可能不在当前根下（比如搜索范围跨了根），这种情况先把根切过去
    // 统一分隔符（path.dirname 在 Windows 会产出反斜杠，直接比较会不相等）
    var norm = function (p) { return String(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase(); };
    var t = String(target);
    var rootAbs = currentRoot || '';
    var insideRoot = false;
    try {
      insideRoot = rootAbs && (norm(t) === norm(rootAbs) ||
                                norm(t).indexOf(norm(rootAbs) + '\\') === 0 ||
                                norm(t).indexOf(norm(rootAbs) + '/') === 0);
    } catch (e) { insideRoot = false; }

    if (!insideRoot && currentRoot !== 'COMPUTER') {
      // 不在当前根内：把该路径所在盘/目录设为根
      try {
        var driveM = /^([A-Za-z]):/.exec(t);
        if (driveM) setRoot(driveM[1].toUpperCase() + ':/');
      } catch (e) {}
    }

    // 清空搜索框：定位完成后用户通常是想浏览这个目录
    var inp = document.getElementById('mdSearch');
    if (inp) inp.value = '';
    searchQuery = '';
    var clr = document.getElementById('mdSearchClear');
    if (clr) clr.style.display = 'none';

    // 关键：browseDir 决定「当前选中目录」，treeModel/expandedSet 决定树的展开状态
    browseDir = t;
    curDirPath = t;
    try { localStorage.setItem('mdCurDir', t); } catch (e) {}

    // 重建树模型（根不变的情况下只需展开祖先链）
    if (!treeModel || treeModel.abs !== currentRoot) {
      treeModel = makeNode(currentRoot, dirName(currentRoot) || currentRoot, 0);
    }

    // 目标是根本身 → 根必须展开，否则用户点到根上会以为没反应
    if (norm(t) === norm(currentRoot)) {
      expandedSet[treeModel.abs] = true;
    } else {
      expandAncestors(t);
      // expandAncestors 只展开「祖先」，不含目标自身。
      // 用户点一个文件夹是想看它里面有什么，所以把目标自己也展开。
      // 这里通过重新走一遍祖先链拿到目标节点，确认它存在后展开。
      try {
        var normF = function (p) { return String(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase(); };
        var probeNode = treeModel;
        var chain2 = [];
        var pr = t;
        while (pr && pr.length >= treeModel.abs.length) {
          chain2.unshift(pr);
          var pp = path.dirname(pr);
          if (pp === pr) break;
          pr = pp;
        }
        var found = true;
        for (var ci = 0; ci < chain2.length; ci++) {
          if (normF(chain2[ci]) === normF(probeNode.abs)) continue;
          var kids2 = ensureChildren(probeNode);
          var hit2 = null;
          for (var ki = 0; ki < kids2.length; ki++) {
            if (normF(kids2[ki].abs) === normF(chain2[ci])) { hit2 = kids2[ki]; break; }
          }
          if (!hit2) { found = false; break; }
          probeNode = hit2;
        }
        if (found && probeNode) {
          expandedSet[probeNode.abs] = true;
          try { if (subCount(probeNode) > 0) ensureChildren(probeNode); } catch (e) {}
        }
      } catch (e) {}
    }

    // 高亮并滚动到该节点
    renderNav();
    setTimeout(function () { scrollTreeTo(t); }, 80);
  }

  // 把目录树里对应节点滚到可视区域并加高亮
  function scrollTreeTo(abs) {
    try {
      var nodes = el.tree ? el.tree.querySelectorAll('.md-tree-item') : [];
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        var nrm = function (p) { return String(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase(); };
        if (n.title && nrm(n.title) === nrm(abs)) {
          n.classList.add('sel');
          try { n.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
          // 短暂闪光提示
          n.style.transition = 'background .25s';
          n.style.background = 'rgba(127,214,139,.28)';
          setTimeout(function () { n.style.background = ''; }, 900);
          return;
        }
      }
    } catch (e) {}
  }

  function setSearchQuery(v) {
    searchSeq++;
    searchQuery = v || '';
    var clr = document.getElementById('mdSearchClear');
    if (clr) clr.style.display = searchQuery ? '' : 'none';
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
    // 防抖 160ms：输入过程中不卡
    searchTimer = setTimeout(function () {
      searchTimer = null;
      if (String(searchQuery).trim()) {
        if (searchDeep) {
          // 递归搜索可能稍慢，先给个提示
          if (el.fhead) {
            el.fhead.innerHTML = '<div class="hint" style="padding:6px 4px;">正在搜索子目录…</div>';
          }
        }
        renderSearchResults();
      } else {
        renderFilePanel(curDirPath);
      }
    }, 160);
  }

  function bindSearch() {
    var inp = document.getElementById('mdSearch');
    var deepBtn = document.getElementById('mdSearchDeep');
    var clrBtn = document.getElementById('mdSearchClear');

    if (inp) {
      inp.addEventListener('input', function () { setSearchQuery(inp.value); });
      inp.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape') {
          inp.value = '';
          setSearchQuery('');
          inp.blur();
        }
      });
    }

    if (deepBtn) {
      deepBtn.addEventListener('click', function () {
        searchDeep = !searchDeep;
        deepBtn.textContent = searchDeep ? '含子目录' : '仅当前层';
        deepBtn.classList.toggle('deep-on', searchDeep);
        if (String(searchQuery).trim()) setSearchQuery(searchQuery);
      });
    }

    if (clrBtn) {
      clrBtn.addEventListener('click', function () {
        if (inp) inp.value = '';
        setSearchQuery('');
        if (inp) inp.focus();
      });
    }
  }

  // 立即绑定（脚本在 body 末尾加载，DOM 已就绪）
  try {
    if (document.getElementById('mdSearch')) bindSearch();
    else if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bindSearch);
    }
  } catch (e) {
    if (window.__vhLog) { try { window.__vhLog.err('[media] 搜索绑定失败', e); } catch (_) {} }
  }


  function insertToTimeline(full, name) {
    try {
      csInterface.evalScript('sfxGetPlayerPosition()', function (posResult) {
        var posSec = 0;
        try { var pr = JSON.parse(posResult); posSec = pr.positionSec || 0; } catch (e) {}
        var payload = JSON.stringify({ path: full, positionSec: posSec });
        csInterface.evalScript('meInsertPayload = ' + payload + ';', function () {
          csInterface.evalScript('meInsertMediaToTimeline()', function (result) {
            try {
              var d = JSON.parse(result);
              if (d && d.ok) {
                var who = path.basename(full);
                flash('⏩ 已插入时间线 @ ' + Math.round(posSec) + 's：' + who);
                window.__copyFlash ? window.__copyFlash('已插入时间线：' + who) : null;
              } else {
                flash('插入失败：' + ((d && d.error) || result));
              }
            } catch (e) { flash('插入失败：' + result); }
          });
        });
      });
    } catch (e) { flash('插入异常：' + e.message); }
  }

  function openWithSystem(full) {
    try { require('child_process').exec('start "" "' + full + '"', { windowsHide: true }); }
    catch (e) { flash('打开失败'); }
  }

  function updateSelCount() {
    var n = Object.keys(selFiles).length;
    if (el.impSel) el.impSel.textContent = '⬇ 导入选中(' + n + ')';
  }
  function clearSel() {
    selFiles = {};
    var rows = el.files.querySelectorAll('.md-file');
    rows.forEach(function (r) { r.classList.remove('sel'); });
    updateSelCount();
  }

  // ===== 预览浮层（视频/音频/图片）=====
  var previewOverlay = null;
  function openPreview(full, name) {
    try {
      if (previewOverlay) closePreview();
      var ov = document.createElement('div');
      ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.82);z-index:10002;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:8px;';
      var box = document.createElement('div');
      box.style.cssText = 'background:#111;border:1px solid #333;border-radius:8px;padding:8px 10px;max-width:92%;';
      var ttl = document.createElement('div');
      ttl.style.cssText = 'font-size:11px;color:#ccc;margin-bottom:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:400px;';
      ttl.textContent = name;
      box.appendChild(ttl);
      var ext = path.extname(full).toLowerCase().slice(1);
      var fileUrl = 'file:///' + full.replace(/\\/g, '/');
      if (/^(png|jpg|jpeg|webp|gif|bmp)$/i.test(ext)) {
        var img = document.createElement('img');
        img.src = fileUrl;
        img.style.cssText = 'max-width:360px;max-height:60vh;border-radius:4px;';
        box.appendChild(img);
      } else if (/^(mp4|mov|m4v|webm)$/i.test(ext)) {
        var vd = document.createElement('video');
        vd.controls = true;
        vd.src = fileUrl;
        vd.style.cssText = 'max-width:420px;max-height:55vh;';
        box.appendChild(vd);
      } else if (/^(wav|mp3|aiff|aac|flac)$/i.test(ext)) {
        var ad = document.createElement('audio');
        ad.controls = true;
        ad.src = fileUrl;
        ad.style.cssText = 'width:360px;';
        box.appendChild(ad);
      } else {
        var tx = document.createElement('div');
        tx.textContent = full;
        tx.style.cssText = 'color:#999;font-size:12px;max-width:380px;word-break:break-all;';
        box.appendChild(tx);
      }
      var row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:8px;justify-content:center;margin-top:8px;';
      var openB = document.createElement('button');
      openB.type = 'button';
      openB.textContent = '📂 定位';
      openB.style.cssText = 'background:#2a4a2a;color:#7fd68b;border:none;border-radius:4px;padding:3px 12px;cursor:pointer;font-size:11px;';
      openB.addEventListener('click', function () { try { require('child_process').exec('explorer /select,"' + full + '"', { windowsHide: true }); } catch (e) {} });
      row.appendChild(openB);
      var impB = document.createElement('button');
      impB.type = 'button';
      impB.textContent = '⬇ 导入素材箱';
      impB.style.cssText = 'background:#3a2e52;color:#e6d9ff;border:none;border-radius:4px;padding:3px 12px;cursor:pointer;font-size:11px;';
      impB.addEventListener('click', function () {
        var bin = (el.binName.value || '').trim() || '素材';
        if (confirmProject()) { importList([full], bin, '导入 ' + path.basename(full)); closePreview(); }
      });
      row.appendChild(impB);
      var clB = document.createElement('button');
      clB.type = 'button';
      clB.textContent = '关闭';
      clB.style.cssText = 'background:#3a3a3a;color:#ccc;border:none;border-radius:4px;padding:3px 12px;cursor:pointer;font-size:11px;';
      clB.addEventListener('click', closePreview);
      row.appendChild(clB);
      box.appendChild(row);
      ov.appendChild(box);
      ov.addEventListener('mousedown', function (e) { if (e.target === ov) closePreview(); });
      document.body.appendChild(ov);
      previewOverlay = ov;
      // 自动播放（音视频）
      if (vd) { try { var pp = vd.play(); if (pp && pp.catch) pp.catch(function () {}); } catch (e) {} }
      if (ad) { try { var pp2 = ad.play(); if (pp2 && pp2.catch) pp2.catch(function () {}); } catch (e) {} }
    } catch (e) { flash('预览失败：' + e.message); }
  }
  function closePreview() {
    try {
      if (previewOverlay) {
        var ms = previewOverlay.querySelectorAll('video,audio');
        ms.forEach(function (m) { try { m.pause(); m.removeAttribute('src'); m.load(); } catch (e) {} });
        if (previewOverlay.parentNode) previewOverlay.parentNode.removeChild(previewOverlay);
      }
    } catch (e) {}
    previewOverlay = null;
  }

  // ===== 导入弹窗（进度模态 + 结果模态）=====
  var importModal = null;
  function showImportModal(title, showBar) {
    closeImportModal();
    var ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:10010;display:flex;align-items:center;justify-content:center;';
    var box = document.createElement('div');
    box.style.cssText = 'background:var(--panel,#242424);border:1px solid var(--border,#444);border-radius:10px;width:340px;max-width:90vw;padding:16px 18px;box-shadow:0 8px 30px rgba(0,0,0,.5);';
    var ttl = document.createElement('div');
    ttl.style.cssText = 'font-size:13px;font-weight:600;color:var(--text);margin-bottom:10px;';
    ttl.textContent = title || '';
    box.appendChild(ttl);
    var barWrap = document.createElement('div');
    if (showBar) {
      barWrap.style.cssText = 'height:10px;background:#1a1a1a;border-radius:5px;overflow:hidden;margin:6px 0;';
      var bar = document.createElement('div');
      bar.style.cssText = 'height:100%;width:0%;background:linear-gradient(90deg,#3d9a50,#7fd68b);border-radius:5px;transition:width .2s;';
      barWrap.appendChild(bar);
    }
    box.appendChild(barWrap);
    var txt = document.createElement('div');
    txt.style.cssText = 'font-size:12px;color:var(--muted);line-height:1.7;margin-top:6px;white-space:pre-wrap;word-break:break-all;max-height:200px;overflow-y:auto;user-select:text;';
    box.appendChild(txt);
    ov.appendChild(box);
    document.body.appendChild(ov);
    importModal = { ov: ov, box: box, bar: barWrap.firstChild, txt: txt };
    return importModal;
  }
  function setModalProgress(pct, text) {
    if (!importModal) return;
    try { if (importModal.bar) importModal.bar.style.width = Math.max(0, Math.min(100, pct)) + '%'; } catch (e) {}
    if (text) importModal.txt.textContent = text;
  }
  function showResultModal(title, detail) {
    // 导入失败同时落盘：这是个一次性弹窗，关掉就再没入口查原因了。
    if (title && title.indexOf('失败') >= 0) {
      try { if (window.__vhLog) window.__vhLog.err('[media] ' + title + '：' + String(detail || '').replace(/\n/g, ' | ')); } catch (e) {}
    }
    if (importModal) { try { importModal.ov.parentNode && importModal.ov.parentNode.removeChild(importModal.ov); } catch (e) {} importModal = null; }
    var ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:10011;display:flex;align-items:center;justify-content:center;';
    var box = document.createElement('div');
    box.style.cssText = 'background:var(--panel,#242424);border:1px solid var(--border,#444);border-radius:10px;width:360px;max-width:90vw;padding:16px 18px;box-shadow:0 8px 30px rgba(0,0,0,.5);';
    var ttl = document.createElement('div');
    ttl.style.cssText = 'font-size:13px;font-weight:600;color:var(--text);margin-bottom:8px;';
    ttl.textContent = title || '';
    box.appendChild(ttl);
    var txt = document.createElement('div');
    txt.style.cssText = 'font-size:12px;color:var(--muted);line-height:1.7;white-space:pre-wrap;word-break:break-all;max-height:220px;overflow-y:auto;user-select:text;';
    txt.textContent = detail || '';
    box.appendChild(txt);
    var okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.textContent = '知道了';
    okBtn.style.cssText = 'display:block;margin:12px auto 0;background:var(--accent,#7e57c2);color:#fff;border:none;border-radius:6px;padding:6px 26px;cursor:pointer;font-size:12px;';
    okBtn.addEventListener('click', function () { if (ov.parentNode) ov.parentNode.removeChild(ov); });
    box.appendChild(okBtn);
    ov.appendChild(box);
    ov.addEventListener('mousedown', function (e) { if (e.target === ov) { if (ov.parentNode) ov.parentNode.removeChild(ov); } });
    document.body.appendChild(ov);
  }
  function closeImportModal() {
    if (importModal) { try { if (importModal.ov.parentNode) importModal.ov.parentNode.removeChild(importModal.ov); } catch (e) {} importModal = null; }
  }
  // 共享给其它板块（progress 面板导入等）
  window.__vhImportModal = {
    progress: function (pct, text) { setModalProgress(pct, text); },
    open: function (title) { showImportModal(title, true); },
    result: function (title, detail) { showResultModal(title, detail); },
    close: function () { closeImportModal(); }
  };

  // 逐文件导入（分批调 host，模态进度）
  function importList(filePaths, binName, label) {
    if (importing) { flash('正在导入中…'); return; }
    if (!filePaths.length) return;
    importing = true;
    var md = showImportModal(label || '导入中…', true);
    var done = 0, okN = 0, failN = 0, fails = [];
    var BATCH = 20;
    setModalProgress(0, '准备中…');
    function nextBatch() {
      var batch = filePaths.slice(done, done + BATCH);
      if (!batch.length) { finish(); return; }
      var payload = JSON.stringify({ files: batch, binName: binName });
      csInterface.evalScript('meImportPayload = ' + payload + ';', function () {
        csInterface.evalScript('meImportFilesToBinStr()', function (r) {
          try {
            var j = JSON.parse(r);
            if (j && j.ok) {
              okN += (j.imported || []).length;
              (j.failed || []).forEach(function (x) { fails.push(x); failN++; });
            } else { failN += batch.length; fails.push((j && j.error) || '批失败'); }
          } catch (e) { failN += batch.length; fails.push('解析失败'); }
          done += batch.length;
          var pct = Math.min(100, Math.round(done / filePaths.length * 100));
          setModalProgress(pct, '已处理 ' + done + '/' + filePaths.length);
          setTimeout(nextBatch, 60);
        });
      });
    }
    function finish() {
      importing = false;
      closeImportModal();
      clearSel();
      var det = fails.length ? '失败明细：\n' + fails.slice(0, 10).join('\n') + (fails.length > 10 ? '\n…共 ' + fails.length + ' 个失败' : '') : '全部成功';
      showResultModal('✅ 导入完成', '成功 ' + okN + ' 个\n失败 ' + failN + ' 个\n\n' + det);
    }
    nextBatch();
  }

  // 文件夹递归导入（前端算 plan → host meImportTreePlanStr，保留 UTF-8 目录结构）
  function importFolderTree(folderPath, binName) {
    if (importing) { flash('正在导入中…'); return; }
    importing = true;
    var md = showImportModal('导入文件夹：' + path.basename(folderPath), true);
    setModalProgress(2, '扫描目录…');
    // 前端递归收集：groups = [{ relPath:[子目录...], files:[绝对路径] }]
    var groups = [];
    function walk(dir, relArr) {
      var files = [], subDirs = [];
      try {
        var ents = fs.readdirSync(dir, { withFileTypes: true });
        ents.forEach(function (en) {
          if (en.name.charAt(0) === '.') return;
          var full = path.join(dir, en.name);
          if (en.isDirectory()) subDirs.push(en.name);
          else if (MEDIA_EXT.test(en.name)) files.push(full);
        });
      } catch (e) {}
      if (files.length) groups.push({ relPath: relArr.slice(), files: files });
      subDirs.forEach(function (sd) { walk(path.join(dir, sd), relArr.concat([sd])); });
    }
    walk(folderPath, []);
    setModalProgress(8, '扫描完成，共 ' + groups.length + ' 组，开始导入…');
    if (!groups.length) { importing = false; closeImportModal(); showResultModal('导入完成', '该目录没有可导入的媒体文件'); return; }
    var totalFiles = 0;
    groups.forEach(function (g) { totalFiles += g.files.length; });
    var doneF = 0, okN = 0, failN = 0, fails = [];
    var BATCH = 15;
    function pushBatch() {
      // 组装 plan 中未处理的部分（分批太细会多次 host 调用建 bin 重复）
      // 简化：整个 plan 一次交给 host（目录/文件多时可分批按组）
      var payload = JSON.stringify({ binName: binName, groups: groups });
      csInterface.evalScript('meImportPayload = ' + payload + ';', function () {
        csInterface.evalScript('meImportTreePlanStr()', function (r) {
          importing = false;
          try {
            var j = JSON.parse(r);
            if (j && j.ok) {
              var s = j.stats || {};
              okN = s.ok || 0; failN = s.fail || 0; fails = j.failed || [];
              setModalProgress(100, '');
              setTimeout(function () {
                closeImportModal();
                var det = fails.length ? '失败明细：\n' + fails.slice(0, 10).join('\n') + (fails.length > 10 ? '\n…共 ' + fails.length + ' 个失败' : '') : '全部成功';
                showResultModal('✅ 文件夹导入完成', '成功 ' + okN + ' 个\n失败 ' + failN + ' 个\n\n' + det);
              }, 300);
            } else {
              closeImportModal();
              showResultModal('⚠ 导入失败', (j && j.error) || '未知错误');
            }
          } catch (e) {
            closeImportModal();
            showResultModal('⚠ 导入失败', e.message);
          }
        });
      });
    }
    pushBatch();
  }

  // ===== 事件 =====
  if (el.selAll) el.selAll.addEventListener('click', function () {
    var rows = el.files.querySelectorAll('.md-file');
    rows.forEach(function (row) { var full = row.title || ''; if (full) { selFiles[full] = true; row.classList.add('sel'); } });
    updateSelCount();
  });
  if (el.selNone) el.selNone.addEventListener('click', clearSel);
  el.impSel.addEventListener('click', function () {
    var paths = Object.keys(selFiles);
    if (!paths.length) { flash('请先勾选文件'); return; }
    if (!confirmProject()) return;
    var bin = (el.binName.value || '').trim() || '素材';
    importList(paths, bin, '导入 ' + paths.length + ' 个文件');
  });
  el.impFolder.addEventListener('click', function () {
    if (!browseDir) { flash('先在左侧选择目录'); return; }
    if (!confirmProject()) return;
    var bin = (el.binName.value || '').trim() || '素材';
    importFolderTree(browseDir, bin);
  });

  // 恢复上次浏览目录（切面板/重开后保持）
  function restoreLastDir() {
    try {
      var last = localStorage.getItem('mdCurDir') || '';
      if (last && last !== 'COMPUTER' && fs.existsSync(last)) { browseDir = last; renderNav(); }
      else if (browseDir && browseDir !== 'COMPUTER') { renderNav(); }
    } catch (e) {}
  }
  // ===== 初始化 =====
  window.__vhRefreshRoots = renderRootSel;
  window.__mediaOnShow = function () {
    refreshProjInfo();
    if (!el.tree.innerHTML.trim() || !currentRoot) renderRootSel();
    restoreLastDir();
    // 从别的面板切回来时，若搜索框有内容就重放搜索
    try {
      var si = document.getElementById('mdSearch');
      if (si && String(si.value || '').trim()) setSearchQuery(si.value);
    } catch (e) {}
  };

  // 供调试/外部调用
  // 仅用户主动点开本集素材时跳转，不在切集时改素材面板的当前目录。
  window.__vhEpisodeMedia = {
    current: function () { return browseDir && browseDir !== 'COMPUTER' ? browseDir : ''; },
    open: function (dir) { gotoDirFromSearch(dir); }
  };
  window.__mediaSearch = function (q) {
    var si = document.getElementById('mdSearch');
    if (si) si.value = q || '';
    setSearchQuery(q || '');
  };
  renderRootSel();
  refreshProjInfo();

    // ---------- 对外暴露（供网盘板块复用导入能力）----------
    // 说明：PR 的导入 API 只认本地文件路径，所以网盘板块先把文件下到本地，
    //       再调这里导入/插入。避免重复实现分批、进度、素材箱逻辑。
    window.__mediaImportList = function (filePaths, binName, label) {
        try { importList(filePaths, binName, label); } catch (e) { flash('导入失败：' + e.message); }
    };
    window.__mediaInsertToTimeline = function (full) {
        try { insertToTimeline(full, (full || '').split(/[\\/]/).pop()); } catch (e) { flash('插入失败：' + e.message); }
    };
    window.__mediaPickFolder = function (initial, title, cb) {
        try { pickFolder(initial, title, cb); } catch (e) { flash('选目录失败：' + e.message); }
    };

})();
