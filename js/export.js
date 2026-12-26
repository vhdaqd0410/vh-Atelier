/* global require, CSInterface, console */
// vh-Atelier 板块四：多版本交付导出
// 从独立插件 com.delivery.multiexport 整合而来，仅做两处适配：
//   1. Node 环境检查失败时不再覆盖整个 body（否则会毁掉主面板其它板块）
//   2. getSystemPath('extension') 现在指向 vh-Atelier 根目录，jsx 路径不变
(function () {
  var fs, os, path;
  try {
    fs = require('fs');
    os = require('os');
    path = require('path');
  } catch (e) {
    return;
  }

  var csInterface = new CSInterface();
  function evalHost(s) { return new Promise(function (r) { csInterface.evalScript(s, r); }); }

  // ── UI 元素 ──────────────────────────────────
  var seqList = document.getElementById('seq-list');
  var seqSearch = document.getElementById('expSeqSearch');
  var seqCount = document.getElementById('expSeqCount');
  var filterHint = document.getElementById('expFilterHint');
  var jobCount = document.getElementById('expJobCount');
  var versionCount = document.getElementById('expVersionCount');
  var seqProject = null;
  var seqRequest = 0;
  var btnSelAll = document.getElementById('btn-sel-all');
  var btnSelNone = document.getElementById('btn-sel-none');
  var versionsWrap = document.getElementById('versions-wrap');
  var btnAddVersion = document.getElementById('btn-add-version');
  var log = document.getElementById('log');
  var btnGo = document.getElementById('btn-go');
  var btnStop = document.getElementById('btn-stop');
  var btnRefresh = document.getElementById('btn-refresh');
  var btnRefreshSeq = document.getElementById('btn-refresh-seq');
  var btnOpenOut = document.getElementById('btn-open-out');
  var statusDot = document.getElementById('status-dot');
  var progressArea = document.getElementById('progress-area');
  var progressFill = document.getElementById('progress-fill');
  var progressPct = document.getElementById('progress-pct');
  var progressTime = document.getElementById('progress-time');
  var progressState = document.getElementById('progress-state');
  var deliveryRoot = document.getElementById('delivery-root');
  var btnBrowseRoot = document.getElementById('btn-browse-root');
  var btnAutofill = document.getElementById('btn-autofill');
  var chkManifest = document.getElementById('chk-manifest');
  var chkSubtitle = document.getElementById('chk-subtitle');
  var subtitleDir = document.getElementById('subtitle-dir');
  var btnBrowseSubtitle = document.getElementById('btn-browse-subtitle');
  var tplSelect = document.getElementById('tpl-select');
  var btnTplSave = document.getElementById('btn-tpl-save');
  var btnTplRename = document.getElementById('btn-tpl-rename');
  var btnTplDelete = document.getElementById('btn-tpl-delete');
  var tplTip = document.getElementById('tpl-tip');
  var tplGroup = document.getElementById('tpl-group');
  var tplCurrent = document.getElementById('tpl-current');
  var rndCurrent = document.getElementById('rnd-current');
  var chkAutofill = document.getElementById('chk-autofill');
  var rndPr = document.getElementById('rnd-pr');
  var rndAme = document.getElementById('rnd-ame');
  var rndTip = document.getElementById('rnd-tip');
  // 渲染通道：'pr' = PR 直渲（前台占用）；'ame' = 交给 Media Encoder 后台渲染
  var CH_KEY = 'vh_export_channel';
  function getChannel() {
    // 默认走 AME（不占用 PR）；用户显式选过 PR 才用 PR
    try { return localStorage.getItem(CH_KEY) === 'pr' ? 'pr' : 'ame'; } catch (e) { return 'ame'; }
  }
  function setChannel(ch) {
    try { localStorage.setItem(CH_KEY, ch === 'ame' ? 'ame' : 'pr'); } catch (e) {}
    syncChannelUI();
  }
  function syncChannelUI() {
    var ch = getChannel();
    if (rndPr) rndPr.checked = (ch === 'pr');
    if (rndAme) rndAme.checked = (ch === 'ame');
    if (rndTip) {
      rndTip.textContent = (ch === 'ame')
        ? 'AME 队列：PR 只负责把任务排进 Media Encoder，渲染全在 ME 后台跑，导出期间可以正常剪片。首次会自动拉起 ME（约十几秒）。'
        : 'PR 直渲：渲染在 Premiere 前台进行，导出期间会占用 PR，不能同时编辑。';
      rndTip.className = 'rnd-tip' + (ch === 'ame' ? ' is-ame' : '');
    }
    // 折叠标题上直接显示当前通道，不展开也能看到
    var _rc = document.getElementById('rnd-current');
    if (_rc) _rc.textContent = (ch === 'pr') ? 'PR 直渲' : 'AME 队列';
  }

  // ── 全局状态 ──────────────────────────────────
  var stopRequested = false;
  var allSeqs = [];
  var audioTracks = [];
  var allPresets = [];
  var versions = [];     // 交付版本列表（每个版本独立配置）
  var uidSeq = 0;
  var manifest = [];    // 交付清单（运行期收集，导出完生成 CSV）  
  var lastOutputDir = '';  // 最近一次成功导出的输出目录（供「打开输出目录」按钮用）
  var preflightResult = null;   // 最近一次 AME 预检结果
  var _amePreflightDone = false; // 本轮预检是否已跑过（每个序列复用）
  var ameJobs = [];        // 本轮 AME 队列已入队任务 [{jobId, file, version, out}]
  var amePendings = [];    // 待渲染完成后收尾的版本（清单/字幕）
  // ── 交付模板状态 ──
  var templates = [];        // [{ id, name, updatedAt, snapshot }]  snapshot = { deliveryRoot, manifest, subtitleEnabled, subtitleDir, versions }
  var activeTplId = '';      // 当前套用的模板 id；'' = 自由配置
  var tplDirty = false;      // 当前配置相对模板是否有改动
  var lastSnapshot = null;   // 套用模板时的快照，用于 dirty 对比// ── 基础 UI 工具 ──────────────────────────────

  // ── 完成弹窗：任务跑完给一个明确结论 + 一键打开输出目录 ──
  // 用自定义弹层而非 alert：alert 会阻塞 PR，且没法放按钮回调。
  function showDoneDialog(opts) {
    opts = opts || {};
    var ok = opts.ok !== false;
    var old = document.getElementById('expDoneMask');
    if (old && old.dismiss) old.dismiss();
    else if (old && old.parentNode) old.parentNode.removeChild(old);

    var mask = document.createElement('div');
    mask.id = 'expDoneMask';
    mask.className = 'exp-done-mask';

    var box = document.createElement('div');
    box.className = 'exp-done-box';
    box.dataset.result = ok ? 'complete' : 'attention';
    box.setAttribute('role','dialog');
    box.setAttribute('aria-modal','true');

    var ic = document.createElement('div');
    ic.className = 'exp-done-ic';
    ic.textContent = ok ? '✓' : '!';
    box.appendChild(ic);

    var ttl = document.createElement('div');
    ttl.className = 'exp-done-title';
    ttl.textContent = opts.title || (ok ? '导出完成' : '导出结束（有未完成项）');
    box.appendChild(ttl);

    var desc = document.createElement('div');
    desc.className = 'exp-done-desc';
    desc.textContent = opts.desc || '';
    box.appendChild(desc);
    var notes = manifest.filter(function (row) {return row.status !== '成功';});
    if (notes.length) {
      var verified = manifest.length - notes.length;
      box.dataset.result = 'attention';ic.textContent = '!';
      ttl.textContent = notes.some(function (row) {return row.status==='失败';}) ? '导出结束，部分未完成' : '成品需要核对';
      desc.textContent = '已确认 '+verified+' 项 · 待处理 '+notes.length+' 项'+(deliveryBatch.skipped.length?' · 跳过 '+deliveryBatch.skipped.length+' 项':'');
      if (opts.queueNotice) { ttl.textContent=opts.title; desc.textContent=opts.desc; }
      var issues = document.createElement('div');
      issues.className = 'delivery-issues';
      notes.forEach(function (row) {
        var detail = document.createElement('p');
        detail.textContent = row.seq+' · '+row.version+' · '+row.status;
        detail.title = row.file;
        issues.appendChild(detail);
      });
      box.appendChild(issues);
    } else if (ok && deliveryBatch && deliveryBatch.skipped.length) {
      desc.textContent = '新导出 '+manifest.length+' 项，已跳过 '+deliveryBatch.skipped.length+' 项已有成品。';
    }

    var btns = document.createElement('div');
    btns.className = 'exp-done-btns';

    var outDir = (deliveryBatch && deliveryBatch.tasks[0] && deliveryBatch.tasks[0].out.dir) || opts.outDir || lastOutputDir || '';
    if (outDir) {
      var bOpen = document.createElement('button');
      bOpen.type = 'button';
      bOpen.className = 'primary';
      bOpen.textContent = '📂 打开输出目录';
      bOpen.addEventListener('click', function () {
        // 复用已有的打开目录能力
        try {
          if (window.__openFolder) { window.__openFolder(outDir); }
          else require('child_process').execFile('explorer.exe',[outDir],{windowsHide:true},function () {});
        } catch (e) {}
      });
      btns.appendChild(bOpen);
    }

    var bClose = document.createElement('button');
    bClose.type = 'button';
    bClose.textContent = '关闭';
    function dismiss() {
      document.removeEventListener('keydown',onKey);
      if (mask.parentNode) mask.parentNode.removeChild(mask);
    }
    mask.dismiss=dismiss;
    bClose.addEventListener('click',dismiss);
    btns.appendChild(bClose);

    box.appendChild(btns);
    mask.appendChild(box);
    document.body.appendChild(mask);

    // 点遮罩关闭
    mask.addEventListener('click', function (e) {
      if (e.target === mask) dismiss();
    });
    // Esc 关闭
    function onKey(e) {
      if (e.key === 'Escape') dismiss();
    }
    document.addEventListener('keydown', onKey);

    // 不自动收起失败和待核对项。
    if (!ok || notes.length) return;
    setTimeout(function () {
      if (mask.parentNode) {
        mask.style.transition = 'opacity .3s';
        mask.style.opacity = '0';
        setTimeout(dismiss, 320);
      }
    }, 12000);
  }

  function setLog(msg, level) {
    // level: 'info'(默认) | 'success' | 'warn' | 'error' | true(兼容旧代码=error)
    var lv = 'info';
    if (level === true || level === 'err' || level === 'error') lv = 'error';
    else if (level === 'warn' || level === 'warning') lv = 'warn';
    else if (level === 'success' || level === 'ok') lv = 'success';
    // 失败信息同时落盘到 collect/error.log：面板一关界面日志就没了，
    // 导出出问题时排障只能靠现象反推。只落 error/warn，避免正常流程刷满日志。
    try {
      if (lv === 'error' && window.__vhLog) window.__vhLog.err('[export] ' + msg);
      else if (lv === 'warn' && window.__vhLog) window.__vhLog.warn('[export] ' + msg);
    } catch (e) {}
    var line = document.createElement('div');
    line.className = 'log-line ' + lv;
    var ts = document.createElement('span');
    ts.className = 'log-ts';
    ts.textContent = '[' + new Date().toLocaleTimeString() + '] ';
    var body = document.createElement('span');
    body.className = 'log-body';
    body.textContent = msg;
    line.appendChild(ts);
    line.appendChild(body);
    log.appendChild(line);
    log.scrollTop = log.scrollHeight;
  }
  function setBusy(b) {
    btnGo.disabled = b;
    btnStop.disabled = !b;
    statusDot.className = b ? 'dot busy' : 'dot on';
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.round(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    function pad(x) { return x < 10 ? '0' + x : '' + x; }
    if (h > 0) return h + ':' + pad(m) + ':' + pad(s);
    return pad(m) + ':' + pad(s);
  }
  // 进度时间显示：单独抽出来，供 1 秒心跳复用
  function renderProgTime(elapsedSec, remainSec) {
    var t = '已用 ' + fmtTime(elapsedSec || 0);
    if (remainSec !== undefined && remainSec !== null) t += ' · 预计剩余 ' + fmtTime(remainSec);
    progressTime.textContent = t;
  }
  // 进度心跳：原来「已用时间」只在收到进度事件时才刷新，
  // 渲染阶段若回调稀疏，这个数字会长时间冻住，看起来像卡死。
  // 现在每秒自己走一遍，已用时间始终准确。
  var progTick = null;
  var progStartedAt = 0;
  var progLastRemain = null;
  function startProgTicker(startedAt) {
    stopProgTicker();
    progStartedAt = startedAt || Date.now();
    progTick = setInterval(function () {
      renderProgTime((Date.now() - progStartedAt) / 1000, progLastRemain);
    }, 1000);
  }
  function stopProgTicker() {
    if (progTick) { clearInterval(progTick); progTick = null; }
  }
  function setProgress(pct, stateText, elapsedSec, remainSec) {
    pct = Math.max(0, Math.min(100, pct));
    progressFill.style.width = pct + '%';
    progressPct.textContent = Math.round(pct) + '%';
    if (stateText) progressState.textContent = stateText;
    progLastRemain = (remainSec === undefined) ? null : remainSec;
    renderProgTime(elapsedSec, remainSec);
  }

  // ── 交付清单 ────────────────────────────────
  function fmtSize(bytes) {
    if (bytes == null || isNaN(bytes)) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
    return (bytes / 1024 / 1024 / 1024).toFixed(2) + ' GB';
  }
  function fmtDur(sec) {
    if (sec == null || isNaN(sec)) return '';
    sec = Math.round(sec);
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + '分' + (s < 10 ? '0' : '') + s + '秒';
  }
  function csvEscape(v) {
    v = String(v == null ? '' : v);
    if (/[",\n\r]/.test(v)) return '"' + v.replace(/"/g, '""') + '"';
    return v;
  }
  function buildManifestCsv(rows) {
    var head = ['序列', '版本', '状态', '输出文件', '大小', '时长'];
    var lines = [head.map(csvEscape).join(',')];
    rows.forEach(function (r) {
      lines.push([r.seq, r.version, r.status, r.file, r.size, r.duration].map(csvEscape).join(','));
    });
    return '\uFEFF' + lines.join('\r\n');
  }
  function writeManifest(rows) {
    if (rows.length === 0) return;
    // 清单写在第一个序列第一个版本的输出目录里
    var first = rows[0];
    var dir = '';
    try { if (first.dir) dir = first.dir; } catch (_) {}
    if (!dir) {
      try { var ev = enabledVersions()[0]; if (ev && ev.outDir) dir = ev.outDir; } catch (_) {}
    }
    if (!dir) { setLog('未找到可写目录，交付清单未生成', true); return; }
    var stamp = new Date();
    function p2(x) { return x < 10 ? '0' + x : '' + x; }
    var ts = stamp.getFullYear() + '-' + p2(stamp.getMonth() + 1) + '-' + p2(stamp.getDate()) + '_' + p2(stamp.getHours()) + '-' + p2(stamp.getMinutes());
    var csvPath = path.join(dir, '交付清单_' + ts + '-' + p2(stamp.getSeconds()) + '-' + stamp.getMilliseconds() + '.csv');
    try {
      fs.writeFileSync(csvPath, buildManifestCsv(rows), {encoding:'utf8',flag:'wx'});
      setLog('交付清单已生成：' + csvPath, 'success');
      return csvPath;
    } catch (e) {
      setLog('交付清单生成失败：' + e.message, true);
      return null;
    }
  }

  // ── 扫描 AME 预设目录 ─────────────────────────
  function scanPresets() {
    var presets = [];
    var ameRoot = path.join(os.homedir(), 'Documents', 'Adobe', 'Adobe Media Encoder');
    if (fs.existsSync(ameRoot)) {
      try {
        fs.readdirSync(ameRoot).forEach(function (v) {
          var pdir = path.join(ameRoot, v, 'Presets');
          if (!fs.existsSync(pdir)) return;
          fs.readdirSync(pdir).forEach(function (fn) {
            if (/\.epr$/i.test(fn)) {
              presets.push({ name: fn, dir: pdir, full: path.join(pdir, fn) });
            }
          });
        });
      } catch (_) {}
    }
    return presets;
  }

  function fillPresetSelect(sel, presets, keyword) {
    sel.innerHTML = '';
    presets.forEach(function (p) {
      var o = document.createElement('option');
      o.value = p.full;
      o.textContent = p.name;
      sel.appendChild(o);
    });
    if (keyword) {
      presets.forEach(function (p) {
        if (p.name.indexOf(keyword) >= 0) { sel.value = p.full; }
      });
    }
  }

  function refreshPresets() {
    allPresets = scanPresets();
    if (allPresets.length === 0) {
      setLog('未扫描到 AME 导出预设（.epr），请手动输入完整路径', true);
    } else {
      setLog('已扫描到 ' + allPresets.length + ' 个导出预设', 'success');
    }
    return allPresets;
  }

  // ── 从 .epr 推断容器格式后缀 ──────────────────
  function inferExtFromPreset(presetPath) {
    try {
      var raw = fs.readFileSync(presetPath, 'utf8');
      var m = raw.match(/<ExporterFileType>(\d+)<\/ExporterFileType>/);
      if (!m) return 'mp4';
      var code = parseInt(m[1], 10);
      var chars = String.fromCharCode(
        (code >> 24) & 0xff, (code >> 16) & 0xff, (code >> 8) & 0xff, code & 0xff
      );
      var map = {
        'H264': 'mp4', 'h264': 'mp4', 'avc1': 'mp4',
        'HEVC': 'mp4', 'hvc1': 'mp4', 'hev1': 'mp4',
        'MP4 ': 'mp4', 'mp4v': 'mp4',
        'QT  ': 'mov', 'Quick': 'mov',
        'MXF ': 'mxf', 'MXF': 'mxf',
        'AVI ': 'avi',
        'WAVE': 'wav', 'WAV ': 'wav',
        'MP3 ': 'mp3', 'mp3 ': 'mp3'
      };
      return map[chars] || map[chars.trim()] || 'mp4';
    } catch (_) { return 'mp4'; }
  }

  // ── 序列列表 ──────────────────────────────────
  function updateDeliveryCount() {
    var selected = seqList.querySelectorAll('input:checked').length;
    var active = enabledVersions().length;
    var hidden = seqList.querySelectorAll('[hidden] input:checked').length;
    seqCount.textContent = '已选 ' + selected + ' / ' + allSeqs.length;
    versionCount.textContent = '启用 ' + active + ' / ' + versions.length;
    jobCount.textContent = selected + ' 个序列 × ' + active + ' 个版本，共 ' + selected * active + ' 项' +
      (hidden ? '（含 ' + hidden + ' 个筛选外序列）' : '');
    var matches = seqList.querySelectorAll('.seq-item:not([hidden])').length;
    filterHint.hidden = matches > 0 && !hidden;
    filterHint.textContent = (matches ? '' : allSeqs.length ? '没有匹配的序列。' : '当前工程没有序列。') +
      (hidden ? '筛选外仍勾选 ' + hidden + ' 个。' + (matches ? '点「只选匹配」可排除。' : '清空搜索可查看。') : '');
  }
  function filterSequences() {
    var key = seqSearch.value.trim().toLowerCase();
    seqList.querySelectorAll('.seq-item').forEach(function (item) {
      item.hidden = key !== '' && item.textContent.toLowerCase().indexOf(key) < 0;
    });
    btnSelAll.textContent = key ? '只选匹配' : '全选';
    btnSelAll.disabled = !seqList.querySelector('.seq-item:not([hidden])');
    updateDeliveryCount();
  }
  function renderSeqList(previous) {
    var top = seqList.scrollTop;
    seqList.innerHTML = '';
    allSeqs.forEach(function (s) {
      var lab = document.createElement('label');
      lab.className = 'seq-item';
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = s.name;
      cb.checked = previous ? previous.has(s.name) : /^\d+$/.test(s.name);
      var span = document.createElement('span');
      span.textContent = s.name;
      span.title = s.name;
      lab.appendChild(cb);
      lab.appendChild(span);
      seqList.appendChild(lab);
    });
    filterSequences();
    if (previous) seqList.scrollTop = top;
  }
  function getCheckedSeqs() {
    var out = [];
    seqList.querySelectorAll('input[type=checkbox]').forEach(function (cb) {
      if (cb.checked) out.push(cb.value);
    });
    return out;
  }
  async function refreshSequences() {
    // 同一次宿主调用读取工程和序列，避免自动刷新跨工程沿用勾选。
    var request = ++seqRequest;
    var raw = await evalHost('JSON.stringify([meProjectInfo(), meListSequences()])');
    if (request !== seqRequest) return;
    var pair = JSON.parse(raw);
    var project = JSON.parse(pair[0]);
    var key = project.path || project.name || '';
    var r = pair[1];
    if (r.indexOf('OK:') !== 0) { setLog('读取序列失败：' + r, true); return; }
    var previous = key && key === seqProject && allSeqs.length ? new Set(getCheckedSeqs()) : null;
    if (!previous) seqSearch.value = '';
    seqProject = key;
    allSeqs = JSON.parse(r.slice(3));
    renderSeqList(previous);
    setLog('已加载 ' + allSeqs.length + ' 个序列', 'success');
  }

  // ── 音轨结构（全局一份，供每个版本的保留列表渲染） ──
  async function refreshAudioTracks() {
    // 关键：带上「当前勾选的第一个序列」，避免读到 PR 里碰巧活动的另一条序列
    var want = '';
    try {
      var cs = getCheckedSeqs();
      if (cs.length) want = cs[0];
    } catch (_) {}
    var r = await evalHost('meListAudioTracks(' + JSON.stringify(want) + ',true)');
    if (r.indexOf('OK:') !== 0) { setLog('读取音轨失败：' + r, true); return; }
    var d = {};
    try { d = JSON.parse(r.slice(3)); } catch (_) {}
    // 兼容旧返回（直接是数组）
    if (Array.isArray(d)) { audioTracks = d; d = { tracks: d, numTracks: d.length }; }
    audioTracks = d.tracks || [];
    var names = audioTracks.map(function (t) { return 'A' + (t.index + 1); }).join('/');
    setLog('已加载 ' + audioTracks.length + ' 条音频轨' +
           (d.seqName ? ('（序列「' + d.seqName + '」：' + (names || '无') + '）') : '') +
           (audioTracks.length <= 1 ? '  ← 若该序列确有更多音轨，请检查 PR 里该序列的音轨数' : ''),
           'success');
    renderVersions(); // 音轨结构变了，重渲版本卡片里的保留列表
  }

  // ── 版本数据（持久化到 localStorage） ─────────
  function genId() { return 'v' + (++uidSeq) + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7); }

  function defaultVersions() {
    return [
      { id: genId(), name: '成片', preset: '', muteMode: 'none', keepList: [0, 1], outDir: '', enabled: true, folderKey: '0' },
      { id: genId(), name: '无字幕', preset: '', muteMode: 'none', keepList: [0, 1], outDir: '', enabled: true, folderKey: '1' },
      { id: genId(), name: '无音乐无字幕', preset: '', muteMode: 'mute', keepList: [0, 1], outDir: '', enabled: true, folderKey: '2' }
    ];
  }
  // 按版本名称推断目录的数字前缀：成片→0、无字幕→1、无音乐无字幕→2
  function inferFolderKey(name) {
    name = name || '';
    if (name.indexOf('无音乐') >= 0 || /bgm/i.test(name)) return '2';
    if (name.indexOf('无字幕') >= 0) return '1';
    if (name.indexOf('成片') >= 0) return '0';
    return '';
  }

  // 目录号归一：每个版本一个唯一的数字前缀。
  // 历史版本里的目录号是从名字猜的，「无音乐有字幕」会被猜成 2，与「无音乐无字幕」撞号，
  // 撞号就是自动填充把两个版本填进同一个文件夹的根因。按列表顺序补空号，绝不重复。
  function normalizeFolderKeys(list) {
    var used = {};
    (list || []).forEach(function (v) {
      var k = parseInt(v.folderKey, 10);
      if (isNaN(k) || k < 0 || used[k]) {
        k = 0;
        while (used[k]) k++;
      }
      v.folderKey = String(k);
      used[k] = true;
    });
    return list;
  }
  // 新增版本时直接给「最大号 +1」，不再靠名字猜
  function nextFreeKey(list) {
    var max = -1;
    (list || []).forEach(function (v) {
      var k = parseInt(v.folderKey, 10);
      if (!isNaN(k) && k > max) max = k;
    });
    return String(max + 1);
  }
  function loadVersions() {
    try {
      var raw = localStorage.getItem('pr_me_versions_v1');
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.length > 0) {
          arr.forEach(function (v) {
            if (!v.id) v.id = genId();
            if (!v.muteMode) v.muteMode = 'none';
            if (!v.keepList) v.keepList = [0, 1];
            if (!v.outDir) v.outDir = '';
            if (v.enabled === undefined) v.enabled = true;
          });
          normalizeFolderKeys(arr);
          return arr;
        }
      }
    } catch (_) {}
    return defaultVersions();
  }
  function saveVersions() {
    try { localStorage.setItem('pr_me_versions_v1', JSON.stringify(versions)); } catch (_) {}
  }
  function findVersion(id) {
    for (var i = 0; i < versions.length; i++) if (versions[i].id === id) return versions[i];
    return null;
  }

  // ── 交付模板（多套命名配置，方案 A）─────────────────
  // 每套模板 = 完整「交付配置」快照：版本列表 + 交付根目录 + 字幕目录/开关 + 清单开关。
  // 序列勾选属运行时状态（每项目不同），不入模板。
  function snapshotCurrent() {
    return {
      deliveryRoot: deliveryRoot.value.trim() || '',
      manifest: chkManifest.checked,
      subtitleEnabled: chkSubtitle.checked !== false,
      subtitleDir: subtitleDir.value.trim() || '',
      versions: JSON.parse(JSON.stringify(versions))  // 深拷贝
    };
  }

  function applySnapshot(snap) {
    if (!snap) return;
    versions = JSON.parse(JSON.stringify(snap.versions || []));
    deliveryRoot.value = snap.deliveryRoot || '';
    chkManifest.checked = !!snap.manifest;
    chkSubtitle.checked = snap.subtitleEnabled !== false;
    subtitleDir.value = snap.subtitleDir || '';
    saveVersions();
    setDeliveryRoot(deliveryRoot.value);
    setManifestCfg(chkManifest.checked);
    var sc = getSubtitleCfg(); sc.enabled = chkSubtitle.checked; sc.dir = subtitleDir.value; setSubtitleCfg(sc);
    renderVersions();
  }

  var TPL_KEY = 'pr_me_templates_v1';
  // CEP 可能只提供临时存储。将模板另存到更新器保留的本机用户目录。
  function templateFile() {
    var root = csInterface.getSystemPath('extension');
    if (!root) throw new Error('未找到插件目录');
    return path.join(root, 'collect', 'delivery-templates.v1.json');
  }
  function parseTemplateStore(raw) {
    if (!raw) return null;
    var data = JSON.parse(raw);
    if (!data || !Array.isArray(data.list) || !data.list.every(function (item) {
      return item && typeof item.id === 'string' && typeof item.name === 'string' &&
        item.snapshot && Array.isArray(item.snapshot.versions);
    })) throw new Error('模板格式异常');
    return data;
  }
  function loadTemplates() {
    var cache = null, disk = null;
    try { cache = parseTemplateStore(localStorage.getItem(TPL_KEY)); }
    catch (_) { setLog('交付模板缓存读取失败，尝试读取本机备份', 'warn'); }
    try {
      var file = templateFile();
      if (fs.existsSync(file)) disk = parseTemplateStore(fs.readFileSync(file, 'utf8'));
    } catch (_) { setLog('本机交付模板备份读取失败，尝试使用面板缓存', 'warn'); }

    // 只有明确标记的一次性恢复才补齐缺项。正常的删除（包括清空）以最新记录为准。
    var recovering = disk && disk.recoverMissing === true;
    var data = cache;
    if (!cache || (!recovering && disk && (disk.savedAt || 0) > (cache.savedAt || 0))) data = disk;
    if (!data) return;
    templates = data.list;
    activeTplId = data.activeId || '';
    if (recovering && cache) {
      disk.list.forEach(function (item) {
        if (!findTemplate(item.id)) templates.push(item);
      });
    }
    if (recovering || !disk || !cache || disk.savedAt !== cache.savedAt) {
      saveTemplates(data.savedAt || 0);
      if (recovering || data === disk) setLog('已从本机恢复交付模板，共 ' + templates.length + ' 套', 'success');
    }
  }
  function saveTemplates(savedAt) {
    var raw = JSON.stringify({ list: templates, activeId: activeTplId, savedAt: savedAt || Date.now() });
    var cached = false;
    try { localStorage.setItem(TPL_KEY, raw); cached = true; } catch (_) {}
    try {
      var file = templateFile();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      var temp = file + '.' + Date.now() + '.tmp';
      fs.writeFileSync(temp, raw, 'utf8');
      fs.renameSync(temp, file);
    } catch (_) {
      setLog(cached ? '交付模板仅写入面板缓存，本机备份失败' : '交付模板未能保存，请检查磁盘和目录权限', cached ? 'warn' : 'error');
    }
  }
  function findTemplate(id) {
    for (var i = 0; i < templates.length; i++) if (templates[i].id === id) return templates[i];
    return null;
  }
  function activeTemplate() {
    return activeTplId ? findTemplate(activeTplId) : null;
  }

  function renderTplSelect() {
    // 保留下拉当前选中
    var prev = tplSelect.value;
    tplSelect.innerHTML = '';
    var optFree = document.createElement('option');
    optFree.value = '';
    optFree.textContent = '（自由配置 · 不套模板）';
    tplSelect.appendChild(optFree);
    templates.forEach(function (t) {
      var o = document.createElement('option');
      o.value = t.id;
      o.textContent = t.name;
      tplSelect.appendChild(o);
    });
    if (activeTplId && findTemplate(activeTplId)) {
      tplSelect.value = activeTplId;
    } else {
      tplSelect.value = '';
    }
    updateTplTip();
  }

  function updateTplTip() {
    // 折叠标题显示「当前在用哪个模板」
    try {
      var _tc = document.getElementById('tpl-current');
      if (_tc) {
        var _at = activeTemplate();
        if (_at && _at.name) {
          _tc.textContent = _at.name + (tplDirty ? '（有改动）' : '');
          _tc.style.color = tplDirty ? '#e0b96a' : '#7fb3d5';
        } else {
          _tc.textContent = '自由配置';
          _tc.style.color = '#8a9bab';
        }
      }
    } catch (e) {}
    if (!tplTip) return;
    var at = activeTemplate();
    if (!at) {
      tplTip.textContent = '当前为自由配置。改好整套交付参数后，点「另存为模板…」存成命名模板。';
      tplTip.className = 'tpl-tip';
      btnTplRename.disabled = true;
      btnTplDelete.disabled = true;
      return;
    }
    btnTplRename.disabled = false;
    btnTplDelete.disabled = false;
    if (tplDirty) {
      tplTip.textContent = '正在使用模板「' + at.name + '」，配置已改动（未保存到模板）。';
      tplTip.className = 'tpl-tip dirty';
    } else {
      tplTip.textContent = '正在使用模板「' + at.name + '」。改动配置后可点「另存为模板…」更新或另存。';
      tplTip.className = 'tpl-tip on';
    }
  }

  // 采集当前配置快照并对比模板，标记 dirty
  function captureBaseline() {
    var at = activeTemplate();
    if (!at) { tplDirty = false; lastSnapshot = null; updateTplTip(); return; }
    var cur = snapshotCurrent();
    var snap = at.snapshot || {};
    tplDirty = !snapEqual(cur, snap);
    lastSnapshot = cur;
    updateTplTip();
  }

  function snapEqual(a, b) {
    if (!a || !b) return false;
    if (a.deliveryRoot !== b.deliveryRoot) return false;
    if (!!a.manifest !== !!b.manifest) return false;
    if (a.subtitleEnabled !== b.subtitleEnabled) return false;
    if ((a.subtitleDir || '') !== (b.subtitleDir || '')) return false;
    var va = a.versions || [], vb = b.versions || [];
    if (va.length !== vb.length) return false;
    for (var i = 0; i < va.length; i++) {
      if (va[i].name !== vb[i].name) return false;
      if (va[i].preset !== vb[i].preset) return false;
      if (va[i].muteMode !== vb[i].muteMode) return false;
      if (!!va[i].enabled !== !!vb[i].enabled) return false;
      if ((va[i].outDir || '') !== (vb[i].outDir || '')) return false;
      var ka = (va[i].keepList || []).join(','), kb = (vb[i].keepList || []).join(',');
      if (ka !== kb) return false;
    }
    return true;
  }

  // 套用模板：把模板快照刷到 UI
  function applyTemplate(id) {
    var t = findTemplate(id);
    if (!t) return;
    activeTplId = id;
    lastSnapshot = JSON.parse(JSON.stringify(t.snapshot || {}));
    tplDirty = false;
    applySnapshot(lastSnapshot);
    saveTemplates();
    renderTplSelect();
    setLog('已套用交付模板「' + t.name + '」', 'success');
  }

  // 存当前全套配置为模板；若 sameId 提供则覆盖该模板，否则新建
  function saveAsTemplate(name, sameId) {
    var snap = snapshotCurrent();
    if (sameId) {
      var t = findTemplate(sameId);
      if (!t) return null;
      t.name = name;
      t.snapshot = snap;
      t.updatedAt = Date.now();
    } else {
      var nt = { id: 'tpl_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6), name: name, updatedAt: Date.now(), snapshot: snap };
      templates.push(nt);
    }
    activeTplId = sameId || (templates.length ? templates[templates.length - 1].id : '');
    lastSnapshot = JSON.parse(JSON.stringify(snap));
    tplDirty = false;
    saveTemplates();
    renderTplSelect();
    return findTemplate(activeTplId);
  }

  function deleteTemplate(id) {
    for (var i = 0; i < templates.length; i++) {
      if (templates[i].id === id) { templates.splice(i, 1); break; }
    }
    if (activeTplId === id) {
      activeTplId = '';
      lastSnapshot = null;
      tplDirty = false;
    }
    saveTemplates();
    renderTplSelect();
    setLog('已删除模板', 'warn');
  }

  // 简易命名对话框（CEP 无 prompt，用覆盖层）
  function askName(title, defVal, cb) {
    var old = document.getElementById('tpl-modal');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var modal = document.createElement('div');
    modal.id = 'tpl-modal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:999;display:flex;align-items:center;justify-content:center;';
    var box = document.createElement('div');
    box.style.cssText = 'background:#1e1e1e;border:1px solid #3a3a3a;border-radius:8px;padding:16px;width:300px;';
    var h = document.createElement('div');
    h.textContent = title;
    h.style.cssText = 'font-size:13px;font-weight:600;margin-bottom:10px;color:#eee;';
    var inp = document.createElement('input');
    inp.type = 'text';
    inp.value = defVal || '';
    inp.style.cssText = 'width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #3a3a3a;border-radius:4px;background:#2a2a2a;color:#eee;font-size:13px;margin-bottom:12px;';
    var row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;';
    var ok = document.createElement('button');
    ok.textContent = '确定';
    ok.style.cssText = 'background:var(--accent,#537d96);color:#fff;border:none;border-radius:4px;padding:5px 14px;font-size:13px;cursor:pointer;';
    var cancel = document.createElement('button');
    cancel.textContent = '取消';
    cancel.style.cssText = 'background:#3a3a3a;color:#ccc;border:none;border-radius:4px;padding:5px 14px;font-size:13px;cursor:pointer;';
    row.appendChild(cancel);
    row.appendChild(ok);
    box.appendChild(h);
    box.appendChild(inp);
    box.appendChild(row);
    modal.appendChild(box);
    document.body.appendChild(modal);
    function close() {
      if (modal.parentNode) modal.parentNode.removeChild(modal);
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) {
      if (e.key === 'Escape') { close(); }
      if (e.key === 'Enter') { ok.click(); }
    }
    ok.addEventListener('click', function () {
      var v = inp.value.trim();
      close();
      cb(v);
    });
    cancel.addEventListener('click', function () { close(); cb(''); });
    document.addEventListener('keydown', onKey);
    inp.focus();
    inp.select();
  }

  // ── 渲染版本卡片 ──────────────────────────────
  function toggleKeep(card) {
    var m = card.querySelector('.v-mute').value;
    card.querySelector('.v-keep').style.display = (m === 'mute') ? '' : 'none';
  }

  function createVersionCard(v) {
    var card = document.createElement('div');
    card.className = 'ver-card';
    card.setAttribute('data-id', v.id);

    // 头部：启用勾选 + 版本名 + 删除
    var head = document.createElement('div');
    head.className = 'ver-head';
    var enCheck = document.createElement('input');
    enCheck.type = 'checkbox';
    enCheck.className = 'v-enabled';
    enCheck.title = '取消勾选则该版本不参与本次导出';
    enCheck.checked = (v.enabled !== false);
    head.appendChild(enCheck);
    var nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'v-name';
    nameInput.placeholder = '版本名';
    nameInput.value = v.name;
    head.appendChild(nameInput);
    // 目录号：对应交付文件夹的数字前缀，自动填充按它匹配
    var keyInput = document.createElement('input');
    keyInput.type = 'text';
    keyInput.className = 'v-key';
    keyInput.placeholder = '#';
    keyInput.title = '对应交付文件夹的数字前缀（0/1/2…）。自动填充优先按这个号匹配，改文件夹编号时改这里。';
    keyInput.value = (v.folderKey != null ? String(v.folderKey) : '');
    keyInput.style.cssText = 'flex:0 0 34px;width:34px;text-align:center;font-size:11px;padding:3px 2px;';
    head.appendChild(keyInput);
    var delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'v-del';
    delBtn.textContent = '删除';
    delBtn.title = '删除此版本';
    head.appendChild(delBtn);
    card.appendChild(head);

    // 预设 + 音轨模式 两列并排
    var cols = document.createElement('div');
    cols.className = 'ver-cols';

    var c1 = document.createElement('div');
    c1.className = 'col';
    var pLab = document.createElement('label');
    pLab.textContent = '导出预设';
    c1.appendChild(pLab);
    var pSel = document.createElement('select');
    pSel.className = 'v-preset';
    fillPresetSelect(pSel, allPresets, ''); // 只填选项，不自动选
    // 决定选中值：有已存值则用，否则按关键词自动选并回写
    if (v.preset && allPresets.some(function (p) { return p.full === v.preset; })) {
      pSel.value = v.preset;
    } else if (v.preset) {
      // 模板可使用自定义位置的 EPR，目录离线也不能悄悄换成另一个同名预设。
      var savedOption = document.createElement('option');
      savedOption.value = v.preset;
      savedOption.textContent = (fs.existsSync(v.preset) ? '自选 · ' : '不可用 · ') + path.basename(v.preset);
      pSel.appendChild(savedOption);
      pSel.value = v.preset;
      pSel.title = v.preset;
    } else {
      var keyword = v.name.indexOf('无字幕') >= 0 ? '无字幕' : '有字幕';
      allPresets.forEach(function (p) {
        if (p.name.indexOf(keyword) >= 0) pSel.value = p.full;
      });
      v.preset = pSel.value || ''; // 回写自动选中的预设，避免导出时校验报“预设无效”
    }
    c1.appendChild(pSel);
    cols.appendChild(c1);

    var c2 = document.createElement('div');
    c2.className = 'col';
    var mLab = document.createElement('label');
    mLab.textContent = '音轨模式';
    c2.appendChild(mLab);
    var mSel = document.createElement('select');
    mSel.className = 'v-mute';
    var o1 = document.createElement('option');
    o1.value = 'none'; o1.textContent = '不静音';
    var o2 = document.createElement('option');
    o2.value = 'mute'; o2.textContent = '静音非保留轨';
    mSel.appendChild(o1);
    mSel.appendChild(o2);
    mSel.value = v.muteMode || 'none';
    c2.appendChild(mSel);
    cols.appendChild(c2);
    card.appendChild(cols);

    // 输出目录
    var dLab = document.createElement('label');
    dLab.textContent = '输出目录';
    card.appendChild(dLab);
    var dirRow = document.createElement('div');
    dirRow.className = 'dir-row';
    var dirInput = document.createElement('input');
    dirInput.type = 'text';
    dirInput.className = 'v-dir';
    dirInput.placeholder = '例如 D:\\成片';
    dirInput.value = v.outDir || '';
    dirRow.appendChild(dirInput);
    var browseBtn = document.createElement('button');
    browseBtn.type = 'button';
    browseBtn.className = 'v-browse';
    browseBtn.textContent = '浏览…';
    dirRow.appendChild(browseBtn);
    card.appendChild(dirRow);

    // 保留音轨列表（仅静音模式显示）
    var keepWrap = document.createElement('div');
    keepWrap.className = 'v-keep';
    var kLab = document.createElement('label');
    kLab.textContent = '保留音轨（勾选保留，其余静音）';
    keepWrap.appendChild(kLab);
    var keepList = document.createElement('div');
    keepList.className = 'keep-list';
    if (audioTracks.length === 0) {
      keepList.innerHTML = '<div class="keep-empty">尚未加载音轨，点「刷新」</div>';
    } else {
      audioTracks.forEach(function (t) {
        var lab = document.createElement('label');
        lab.className = 'track-item';
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'v-keep-cb';
        cb.value = String(t.index);
        if (v.keepList.indexOf(t.index) >= 0) cb.checked = true;
        var span = document.createElement('span');
        span.textContent = 'A' + (t.index + 1) + (t.name ? ' · ' + t.name : '');
        lab.appendChild(cb);
        lab.appendChild(span);
        keepList.appendChild(lab);
      });
    }
    keepWrap.appendChild(keepList);
    card.appendChild(keepWrap);

    // 事件
    delBtn.addEventListener('click', function () { removeVersion(v.id); });
    browseBtn.addEventListener('click', function () { browseFolder(dirInput); });
    mSel.addEventListener('change', function () {
      v.muteMode = mSel.value;
      toggleKeep(card);
      saveVersions();
    });

    toggleKeep(card);
    return card;
  }

  function renderVersions() {
    versionsWrap.innerHTML = '';
    versions.forEach(function (v) {
      versionsWrap.appendChild(createVersionCard(v));
    });
    saveVersions(); // 回写 createVersionCard 里自动选中的预设
    updateDeliveryCount();
  }

  function addVersion() {
    versions.push({ id: genId(), name: '新版本', preset: '', muteMode: 'none', keepList: [0, 1], outDir: '', enabled: true, folderKey: nextFreeKey(versions) });
    saveVersions();
    renderVersions();
    captureBaseline();
    setLog('已添加新版本，请配置名称/预设/目录', 'success');
  }

  function removeVersion(id) {
    if (versions.length <= 1) { setLog('至少保留一个版本', true); return; }
    versions = versions.filter(function (v) { return v.id !== id; });
    saveVersions();
    renderVersions();
    captureBaseline();
    setLog('已删除版本', 'success');
  }
  // 本次参与导出的版本（勾选了启用复选框的）
  function enabledVersions() {
    return versions.filter(function (v) { return v.enabled !== false; });
  }

  // ── 输出目录浏览（修乱码：结果写 UTF-8 文件再读回，并记住上次位置） ──
  function getLastDir() {
    try { return localStorage.getItem('pr_me_lastdir') || ''; } catch (_) { return ''; }
  }
  function setLastDir(p) {
    try { localStorage.setItem('pr_me_lastdir', p); } catch (_) {}
  }

  // 交付根目录持久化
  function getDeliveryRoot() {
    try { return localStorage.getItem('pr_me_delivery_root') || ''; } catch (_) { return ''; }
  }
  function setDeliveryRoot(p) {
    try { localStorage.setItem('pr_me_delivery_root', p); } catch (_) {}
  }
  // 字幕配置持久化
  function getSubtitleCfg() {
    try {
      var raw = localStorage.getItem('pr_me_subtitle_cfg');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return { enabled: true, dir: '' };
  }
  function setSubtitleCfg(cfg) {
    try { localStorage.setItem('pr_me_subtitle_cfg', JSON.stringify(cfg)); } catch (_) {}
  }
  // 清单开关持久化
  function getManifestCfg() {
    try { return localStorage.getItem('pr_me_manifest') === '1'; } catch (_) { return true; }
  }
  function setManifestCfg(b) {
    try { localStorage.setItem('pr_me_manifest', b ? '1' : '0'); } catch (_) {}
  }
  function browseFolder(targetInput, onPick) {
    var last = getLastDir();
    var cur = (targetInput && targetInput.value || '').trim();
    var initial = '';
    if (last && fs.existsSync(last)) initial = last;
    if (!initial && cur && fs.existsSync(cur)) initial = cur;
    else if (!initial && cur) { var par = path.dirname(cur); if (fs.existsSync(par)) initial = par; }

    var inFile = path.join(os.tmpdir(), 'cep_dir_in_' + Date.now() + '_' + Math.floor(Math.random() * 1e6) + '.txt');
    var outFile = path.join(os.tmpdir(), 'cep_dir_out_' + Date.now() + '_' + Math.floor(Math.random() * 1e6) + '.txt');
    // ini 文件存 JSON（path + title），UTF-8，避开中文命令行转义
    fs.writeFileSync(inFile, JSON.stringify({ path: initial, title: '选择输出目录' }), 'utf8');

    // 定位扩展根目录（folderpicker.ps1 所在位置）：
    // 1) getSystemPath('extension') 返回 file:/// URI，解析成绝对路径
    // 2) __dirname 回退：main.js 在 js/ 下，扩展根是其父目录
    var extRoot = '';
    try { extRoot = csInterface.getSystemPath('extension'); } catch (_) {}
    if (!extRoot || !fs.existsSync(path.join(extRoot, 'jsx', 'folderpicker.ps1'))) {
      try {
        var d = (typeof __dirname !== 'undefined') ? __dirname : '';
        if (d) {
          var root = (path.basename(d).toLowerCase() === 'js') ? path.dirname(d) : d;
          if (fs.existsSync(path.join(root, 'jsx', 'folderpicker.ps1'))) extRoot = root;
        }
      } catch (_) {}
    }
    var psPath = path.join(extRoot || '', 'jsx', 'folderpicker.ps1');

    var cmd = 'powershell -NoProfile -STA -ExecutionPolicy Bypass -File "' + psPath + '" -Ini "' + inFile + '" -Out "' + outFile + '"';
    require('child_process').exec(cmd, { windowsHide: true }, function (err) {
      try { fs.unlinkSync(inFile); } catch (_) {}
      if (err) { setLog('打开目录选择失败：' + err.message, true); return; }
      try {
        if (fs.existsSync(outFile)) {
          var p = fs.readFileSync(outFile, 'utf8').trim();
          try { fs.unlinkSync(outFile); } catch (_) {}
          if (p) {
            targetInput.value = p;
            setLastDir(p);
            var card = targetInput.closest('.ver-card');
            if (card) {
              var vv = findVersion(card.getAttribute('data-id'));
              if (vv) { vv.outDir = p; saveVersions(); }
            }
            if (onPick) onPick(p);
            setLog('已选择输出目录：' + p, 'success');
          } else {
            setLog('未选择目录（已取消）');
          }
        } else {
          setLog('未选择目录（已取消）');
        }
      } catch (e) { setLog('读取目录失败：' + e.message, true); }
    });
  }

  // ── 等待输出文件完整落地 ─────────────────────
  function waitForFile(filePath, timeoutMs, isStopped) {
    return new Promise(function (resolve, reject) {
      var start = Date.now();
      function check() {
        if (isStopped && isStopped()) { reject(new Error('__STOPPED__')); return; }
        var exists = fs.existsSync(filePath);
        var sz = 0;
        try { if (exists) sz = fs.statSync(filePath).size; } catch (_) {}
        if (exists && sz > 0) {
          setTimeout(function () {
            var sz2 = 0;
            try { if (fs.existsSync(filePath)) sz2 = fs.statSync(filePath).size; } catch (_) {}
            if (sz2 === sz) { resolve(); return; }
            if (Date.now() - start > timeoutMs) { reject(new Error('导出超时')); return; }
            check();
          }, 2000);
          return;
        }
        if (Date.now() - start > timeoutMs) { reject(new Error('导出超时 ' + timeoutMs + 'ms')); return; }
        setTimeout(check, 1500);
      }
      check();
    });
  }

  // ── 收尾 sidecar 字幕文件（1.mp4.srt → 1.srt，并可归位到独立字幕目录） ──
  // PR 导出 sidecar 字幕时会生成「视频名+扩展名+.srt」如 1.mp4.srt，
  // 这里把它重命名为「视频名去扩展名+.srt」如 1.srt，再可选移动到字幕目录。
  // ── 收尾 sidecar 字幕文件（1.mp4.srt → 1.srt，并可归位到独立字幕目录） ──
  // PR 导出 sidecar 字幕时会生成「视频名+扩展名+.srt」如 1.mp4.srt；
  // AME 的命名规则不保证一致（可能叫 1.srt、1.mp4.srt、1_字幕.srt 等），
  // 所以这里不再死认两种名字：先试常见形态，再退到「扫描目录里以视频名为前缀的 .srt」。
  // 超时给足 90s —— AME 的任务完成回调在视频渲染完就触发，srt 可能更晚才落盘。
  function finalizeSidecar(outObj, destDir) {
    return new Promise(function (resolve) {
      var stem = path.basename(outObj.file, path.extname(outObj.file)); // 1
      var sidecar = path.join(outObj.dir, outObj.file + '.srt');        // 1.mp4.srt
      var sameDir = path.join(outObj.dir, stem + '.srt');               // 同目录 1.srt
      var start = Date.now();
      var timeoutMs = 90000;

      // 在输出目录里找一个「属于这个视频」的 srt：
      // 以视频名为前缀（1.srt / 1.mp4.srt / 1_字幕.srt 都算），且不是别的视频的。
      function scanCandidate() {
        var names = [];
        try { names = fs.readdirSync(outObj.dir); } catch (e) { return ''; }
        var hit = '';
        for (var i = 0; i < names.length; i++) {
          var n = names[i];
          if (n.length < 5 || n.slice(-4).toLowerCase() !== '.srt') continue;
          if (n !== stem + '_字幕.srt') continue;  // 只认本次预留的名字，不能误拿同名前缀的另一集或版本。
          // 前缀后紧跟 . - _ 空格 或扩展名边界，避免「10.srt」被当成「1」的
          var rest = n.slice(stem.length);
          if (rest.charAt(0) !== '.' && rest.charAt(0) !== '-' && rest.charAt(0) !== '_' &&
              rest.charAt(0) !== ' ' && n.slice(0, stem.length + 1) !== stem + '.') continue;
          var full = path.join(outObj.dir, n);
          try { if (fs.statSync(full).size > 0) { hit = full; break; } } catch (e) {}
        }
        return hit;
      }

      function finish(nameInSameDir) {
        if (typeof stopRequested !== 'undefined' && stopRequested) {resolve({found:false,stopped:true});return;}
        var finalDir = destDir || outObj.dir;
        var finalTarget = path.join(finalDir, stem + '.srt');
        try {
          if (path.resolve(finalTarget) === path.resolve(nameInSameDir)) {
            resolve({ found: true, target: finalTarget });
            return;
          }
          // 只创建新文件。源与字幕目录可位于不同卷，重名时保留两份。
          var beforeCopy = fs.statSync(nameInSameDir);
          fs.copyFileSync(nameInSameDir,finalTarget,fs.constants.COPYFILE_EXCL);
          var afterCopy = fs.statSync(nameInSameDir);
          if (beforeCopy.size !== afterCopy.size || beforeCopy.mtimeMs !== afterCopy.mtimeMs ||
              fs.statSync(finalTarget).size !== beforeCopy.size) throw Error('字幕仍在写入，已保留源文件');
          fs.unlinkSync(nameInSameDir);
          resolve({ found: true, target: finalTarget });
        } catch (e) { resolve({ found: true, target: nameInSameDir, err: e.message }); }
      }

      function probe() {
        if (typeof stopRequested !== 'undefined' && stopRequested) { resolve({found:false,stopped:true}); return; }
        // 1) 同目录已是目标名
        var prior = 0;
        try { prior = fs.statSync(sameDir).size; } catch (_) {}
        if (prior > 0) {
          setTimeout(function () {
            try { if (fs.statSync(sameDir).size === prior) { finish(sameDir); return; } } catch (_) {}
            if (Date.now() - start > timeoutMs) { resolve({found:true,target:sameDir,err:'字幕仍在写入'}); return; }
            probe();
          }, 900);
          return;
        }
        // 2) PR 的经典形态
        var exists = fs.existsSync(sidecar);
        var sz = 0;
        try { if (exists) sz = fs.statSync(sidecar).size; } catch (_) {}
        if (exists && sz > 0) {
          setTimeout(function () {
            var sz2 = 0;
            try { if (fs.existsSync(sidecar)) sz2 = fs.statSync(sidecar).size; } catch (_) {}
            if (sz2 === sz) {
              finish(sidecar);
              return;
            }
            if (Date.now() - start > timeoutMs) { resolve({ found: true, target: sidecar, err: '字幕文件持续写入，未重命名' }); return; }
            probe();
          }, 1500);
          return;
        }
        // 3) 扫描目录（AME 等其它命名）
        var cand = scanCandidate();
        if (cand && path.resolve(cand) !== path.resolve(sameDir)) {
          // 等它写完再改名
          setTimeout(function () {
            var s1 = 0, s2 = 0;
            try { s1 = fs.statSync(cand).size; } catch (_) {}
            setTimeout(function () {
              try { s2 = fs.statSync(cand).size; } catch (_) {}
              if (s1 > 0 && s1 === s2) { finish(cand); return; }
              if (Date.now() - start > timeoutMs) { resolve({found:true,target:cand,err:'字幕仍在写入，已保留原文件'}); return; }
              probe();
            }, 900);
          }, 600);
          return;
        }
        // 视频已就位且稳定时，不必死等满 90 秒：
        // 该版本的导出已结束，若这段时间内仍没有任何候选 srt，
        // 再留 12 秒容忍 srt 晚写，然后判定「没有字幕文件」。
        var vidReady = false;
        try {
          var vpath = path.join(outObj.dir, outObj.file);
          var r1 = fs.existsSync(vpath) ? fs.statSync(vpath).size : 0;
          if (r1 > 0) {
            var r2 = fs.existsSync(vpath) ? fs.statSync(vpath).size : 0;
            vidReady = (r1 === r2);
          }
        } catch (e) {}
        var graceMs = vidReady ? 12000 : timeoutMs;
        if (Date.now() - start > graceMs) { resolve({ found: false }); return; }
        setTimeout(probe, 800);
      }
      probe();
    });
  }

  // ── 兜底清扫：把输出目录里残留的、属于这些视频的 srt 归位 ──
  // 用在 ME 批量结束之后：AME 写 srt 可能晚于任务完成回调，
  // 逐任务的 finalizeSidecar 可能错过；这里统一再扫一遍。
  function sweepSidecars(outputs, destDir) {
    var moved = 0, checked = 0;
    (outputs || []).forEach(function (o) {
      if (!o || !o.dir || !o.file) return;
      checked++;
      var stem = path.basename(o.file, path.extname(o.file));
      var finalDir = destDir || o.dir;
      var finalTarget = path.join(finalDir, stem + '.srt');
      if (fs.existsSync(finalTarget)) return;      // 已就位
      var names = [];
      try { names = fs.readdirSync(o.dir); } catch (e) { return; }
      for (var i = 0; i < names.length; i++) {
        var n = names[i];
        if (n.length < 5 || n.slice(-4).toLowerCase() !== '.srt') continue;
        if (n !== stem+'.srt' && n !== o.file+'.srt' && n !== stem+'_字幕.srt') continue;
        var full = path.join(o.dir, n);
        var size = 0;
        try { size = fs.statSync(full).size; } catch (e) { continue; }
        if (size <= 0) continue;
        try {
          var original = fs.statSync(full);
          fs.copyFileSync(full,finalTarget,fs.constants.COPYFILE_EXCL);
          var latest = fs.statSync(full);
          if (original.size !== latest.size || original.mtimeMs !== latest.mtimeMs || fs.statSync(finalTarget).size !== size)
            throw Error('字幕仍在写入，已保留源文件');
          fs.unlinkSync(full);
          moved++;
          setLog('  ✓ 字幕归位：' + finalTarget, 'success');
        } catch (e) {
          setLog('  ⚠ 字幕归位失败：' + n + '（' + e.message + '）', 'warn');
        }
        break;
      }
    });
    return { moved: moved, checked: checked };
  }

  // ── 构建每个版本的输出目标（处理目录冲突） ────
  var deliveryBatch = null, checkingBatch = false;
  var reviewBox = document.getElementById('deliveryReview');
  var btnCheck = document.getElementById('btn-delivery-check');
  function deliveryStatus(out,receipt,sidecarResult) {
    if (receipt && receipt.via === 'file') return '待核对视频';
    if (out.srt !== 'off' && ((sidecarResult && sidecarResult.err) ||
        (out.srt === 'required' && (!sidecarResult || !sidecarResult.found)))) return '待核对字幕';
    return '成功';
  }
  function planRows(seq) { return deliveryBatch.tasks.filter(function (t) { return t.seq === seq; }); }
  // 切换序列不会改写这次的检查对象。先按集归并，同一集做多个版本也只扫一遍。
  async function checkDeliveryMedia(plan) {
    var byId = new Map();
    plan.tasks.forEach(function (task) {
      var target=task.guard, ref=byId.get(target.id);
      if (!ref) {
        ref={project:target.project,id:target.id,seq:target.seq,keep:[],original:false};
        byId.set(target.id,ref);
      }
      if (target.keep) target.keep.forEach(function (track) {
        if (ref.keep.indexOf(track)<0) ref.keep.push(track);
      });
      else ref.original=true;
    });
    var items=Array.from(byId.values());
    plan.issues=[]; plan.checked=0; plan.unknown=0;
    for (var i=0;i<items.length;i++) {
      var ref=items[i];
      btnCheck.textContent='检查 '+(i+1)+'/'+items.length;
      var status=JSON.parse(await evalHost('meReviewMedia('+JSON.stringify(JSON.stringify(ref))+')'));
      if (!status || status.error) throw Error(status && status.error || '无法读取轨道，请刷新后再试');
      plan.checked+=status.checked;
      plan.unknown+=status.unknown;
      if (status.offline) plan.issues.push(ref.seq+' · '+status.offline+' 项素材脱机　'+status.names.join('，')+(status.offline>status.names.length?' 等':''));
      if (window.VHEpisode && window.VHEpisode.review) {
        var notes=await window.VHEpisode.review(ref,status.duration);
        notes.forEach(function (hint) {plan.issues.push(ref.seq+' · '+hint);});
      }
    }
    plan.confirmation=JSON.stringify([plan.tasks.map(function (t) {
      return [t.guard,t.version.name,t.version.preset,t.out.dir,t.out.file,t.out.srt];
    }),plan.subtitleDir,plan.channel,plan.issues]);
  }

  function renderReview(plan, error) {
    reviewBox.textContent = '';
    reviewBox.hidden = false;
    requestAnimationFrame(function () {
      if (reviewBox.hidden || !reviewBox.offsetHeight) return;
      var view=reviewBox.getBoundingClientRect();
      if (view.top<0 || view.bottom>window.innerHeight)
        reviewBox.scrollIntoView({block:view.height>window.innerHeight?'start':'nearest'});
    });
    reviewBox.dataset.tone = error ? 'error' : (plan.renamed || plan.issues.length ? 'attention' : 'ready');
    function add(parent, tag, text) {
      var node = document.createElement(tag);
      node.textContent = text; parent.appendChild(node); return node;
    }
    function action(parent, title, fn) {
      var button = add(parent,'button',title);
      button.type = 'button'; button.addEventListener('click',fn);
    }
    var header = add(reviewBox,'header','');
    add(header,'strong',error ? '请先调整交付设置' : (plan.issues.length ? '交付前请核对' : plan.renamed ? '已有同名文件' : '交付检查'));
    action(header,'收起',function () { reviewBox.hidden = true; });
    if (error) { add(reviewBox,'p',error); return; }
    var required = plan.tasks.filter(function (task) { return task.out.srt === 'required'; }).length;
    var unknown = plan.tasks.filter(function (task) { return task.out.srt === 'auto'; }).length;
    add(reviewBox,'p',plan.names.length+' 个序列 · '+plan.tasks.length+' 个视频 · '+required+' 份外挂字幕'+
      (unknown ? ' · '+unknown+' 项预设需核对字幕' : '')+(plan.skipped.length?' · 跳过 '+plan.skipped.length+' 项':''));
    if (!plan.tasks.length) { add(reviewBox,'p','所选成品均已存在，没有提交新任务。'); return; }
    if (plan.checked || plan.unknown) add(reviewBox,'p','已检查 '+plan.checked+' 项直接引用的素材'+(plan.unknown?' · '+plan.unknown+' 项状态未知':'')+'，不含嵌套序列内部。');
    if (plan.issues.length) {
      var warnings=add(reviewBox,'div','');warnings.className='delivery-warnings';
      plan.issues.forEach(function (line) {add(warnings,'p',line);});
    }
    if (plan.subtitle && !required && !unknown) add(reviewBox,'p','已勾选字幕归位，但启用的预设都不单独输出 SRT。需要字幕时请改用外挂字幕预设。');
    if (plan.renamed) add(reviewBox,'p',plan.renamed+' 项将另存为新文件。只补缺失会跳过非空视频及其所需的已有字幕，不校验已有视频内容。');
    var list = add(reviewBox,'div',''); list.className = 'delivery-files';
    plan.tasks.forEach(function (t) {
      var entry = add(list,'div','');
      add(entry,'span',t.seq+' · '+t.version.name);
      var file = add(entry,'b',t.out.file);
      file.title = path.join(t.out.dir,t.out.file);
      if (t.out.file !== t.out.original) file.className = 'delivery-next-name';
      add(entry,'small',(t.guard.keep ? t.guard.keep.map(function (n) {return 'A'+(n+1);}).join(' + ') : '原混音')+
        (t.out.srt==='required'?' · SRT':t.out.srt==='auto'?' · 检测字幕':'')+' · '+t.out.dir);
    });
    var actions = add(reviewBox,'footer','');
    if (plan.renamed && plan.policy!=='missing') action(actions,'只补缺失', function () { requestDelivery('missing'); });
    var label=plan.policy==='missing'?'只补缺失':plan.renamed?'保留原件，另存新版':'开始导出';
    action(actions,(plan.issues.length?'已核对，':'')+label, function () {
      requestDelivery(plan.policy==='missing'?'missing':plan.renamed?'next':'start',plan.confirmation);
    });
  }
  async function requestDelivery(policy,confirmed) {
    if (checkingBatch || deliveryBatch || btnGo.disabled) return;
    checkingBatch = true;
    var checkCaption=btnCheck.textContent;
    btnCheck.disabled = btnGo.disabled = true;
    try {
      var pair = JSON.parse(await evalHost('JSON.stringify([meProjectInfo(), meListSequences()])'));
      var project = JSON.parse(pair[0]);
      if (!seqProject || seqProject !== (project.path || project.name) || pair[1].indexOf('OK:') !== 0)
        throw Error('当前工程已变化，请先全部刷新');
      var names = getCheckedSeqs(), fresh = JSON.parse(pair[1].slice(3));
      names.forEach(function (name) {
        var before = allSeqs.find(function (seq) {return seq.name===name;});
        var after = fresh.find(function (seq) {return seq.name===name;});
        if (!before || !after || before.uid !== after.uid) throw Error('序列「'+name+'」已更换，请先全部刷新');
      });
      var extensions=Object.create(null);
      var plan = window.VHDeliveryPlan.prepare({project:seqProject, names:names, seqs:fresh,
        versions:enabledVersions(), build:function (name,snapshot) {return buildOutputs(name,snapshot,extensions);}, subtitle:chkSubtitle.checked, subtitleDir:subtitleDir.value.trim(),
        policy:policy, channel:getChannel(), manifest:chkManifest.checked});
      plan.policy=policy;
      await checkDeliveryMedia(plan);
      if (policy==='review' || !plan.tasks.length || (plan.renamed && policy==='start') ||
          ((confirmed || plan.issues.length) && confirmed!==plan.confirmation)) {
        renderReview(plan);
        return;
      }
      reviewBox.hidden = true;
      deliveryBatch = plan;
      await runExport();
    } catch (e) {
      renderReview(null,e.message || '请刷新后重试');
      setLog('交付检查 · ' + e.message,'error');
    } finally {
      ameWaiters = Object.create(null);
      deliveryBatch = null; checkingBatch = false;
      btnCheck.textContent=checkCaption;
      btnCheck.disabled = btnGo.disabled = false;
    }
  }

  function buildOutputs(seqName,snapshot,extensions) {
    var evs = snapshot || enabledVersions();
    extensions=extensions || Object.create(null);
    var dirs = evs.map(function (v) { return v.outDir; });
    var seen = Object.create(null);
    dirs.forEach(function (d) { seen[d] = (seen[d] || 0) + 1; });
    return evs.map(function (v) {
      var ext = extensions[v.preset] || (extensions[v.preset]=inferExtFromPreset(v.preset));
      var name = (seen[v.outDir] > 1) ? (seqName + '_' + v.name) : seqName;
      return { dir: v.outDir, file: name + '.' + ext };
    });
  }


  // ── AME 任务完成等待 ─────────────────────────
  // 首选 onEncoderJobComplete 回调（真事件）；若绑定失败/超时无回调，
  // 退回「等文件落地」兜底（AME 渲染完成后文件必然存在）。
  var ameWaiters = Object.create(null);
  // 输入队列有多个任务，完成顺序与入队顺序没有必然关系。
  function subscribeJob(id) {
    var item = {done:false, seen:false, lastProgress:0, result:null};
    item.resolve = function (result) { item.result = result; };
    ameWaiters[String(id)] = item;
  }
  var ameCallbacksBound = false;
  function bindAmeCallbacks() {
    if (ameCallbacksBound) return true;
    try {
      // 宿主（ExtendScript）改不了面板的 window，事件必须走 CSXS 通道：
      // 宿端用 CSXSEvent 派发 com.vh.ameJob，这里监听。
      csInterface.addEventListener('com.vh.ameJob', function (ev) {
        var d = null;
        try { d = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data; } catch (e) { return; }
        if (!d) return;
        var w = ameWaiters[String(d.jobId)];
        if (!w || w.done) return;
        w.seen = true;
        if (d.kind === 'progress') w.lastProgress = Date.now();
        ameCallbackSeen = true;    // 收到任一 AME 回调 → 说明任务确实被 ME 接走了
        if (d.kind === 'complete') { w.done = true; w.resolve({ via: 'callback', out: d.payload }); }
        else if (d.kind === 'error') { w.done = true; w.resolve({ via: 'callback', err: d.payload || 'AME 渲染出错' }); }
        else if (d.kind === 'canceled') { w.done = true; w.resolve({ via: 'callback', err: '__CANCELED__' }); }
        else if (d.kind === 'progress') { if (w.onPct) { try { w.onPct(parseFloat(d.payload) || 0); } catch (e) {} } }
      });
      // 让宿端把 AME 事件接上（宿端负责派发 com.vh.ameJob）
      csInterface.evalScript('meBindAmeCallbacks()', function () {});
      ameCallbacksBound = true;
      return true;
    } catch (e) { return false; }
  }
  function waitAmeJob(jobId, filePath, timeoutMs, isStopped, onPct) {
    return new Promise(function (resolve, reject) {
      var key = String(jobId);
      var waiter = ameWaiters[key];
      if (!waiter) { reject(new Error('未登记渲染任务 ' + key)); return; }
      if (waiter.result) { delete ameWaiters[key]; resolve(waiter.result); return; }
      var poll, probing = false;
      waiter.resolve = function (result) {
        clearInterval(poll); delete ameWaiters[key];
        waiter.done = true; resolve(result);
      };
      waiter.onPct = onPct;
      var start = Date.now();
      poll = setInterval(function () {
        if (isStopped && isStopped()) {
          clearInterval(poll); delete ameWaiters[key]; waiter.done = true;
          return reject(new Error('__STOPPED__'));
        }
        if (waiter.done) { clearInterval(poll); delete ameWaiters[key]; return; }
        if (Date.now() - start > timeoutMs) {
          clearInterval(poll); delete ameWaiters[key]; waiter.done = true;
          reject(new Error('AME 渲染超时')); return;
        }
        // 只有没有进度反馈时才检查文件，不能将正在写入的成品当作成功回调。
        if (probing || Date.now() - waiter.lastProgress < 15000) return;
        try {
          if (fs.existsSync(filePath)) {
            var info = fs.statSync(filePath), sz = info.size;
            if (info.isFile() && sz > 0) {
              probing = true;
              setTimeout(function () {
                probing = false;
                if (waiter.done || (isStopped && isStopped()) || Date.now() - waiter.lastProgress < 15000) return;
                var sz2 = 0;
                try { if (fs.existsSync(filePath)) sz2 = fs.statSync(filePath).size; } catch (_) {}
                var unchanged = false;
                try { unchanged = fs.statSync(filePath).mtimeMs === info.mtimeMs; } catch (_) {}
                if (sz2 === sz && sz2 > 0 && unchanged) {
                  waiter.resolve({via:'file',suspectLocal:!waiter.seen});
                }
              }, 5000);
              return;
            }
          }
        } catch (_) {}
      }, 1500);
    });
  }

  // ── 单个序列：按版本列表依次导出 ──────────────
  async function exportOneSequence(seqName, onProgress) {
    var rows = planRows(seqName);
    var evs = rows.map(function (row) {return row.version;});
    var totalV = evs.length;
    var subtitleEnabled = deliveryBatch.subtitle;
    var subtitleOutDir = deliveryBatch.subtitleDir;
    function rep(p, t) { if (onProgress) onProgress(p, '[' + seqName + '] ' + t); }
    var isAme = deliveryBatch.channel === 'ame';

    try {
      rep(0, '准备');
      // 显式传入已检查的序列，批量导出不中断用户正在看的时间线。

      // AME 通道：预检 → 拉起 ME → 等就绪 → 再入队
      if (isAme && !deliveryBatch.ameReady) {
        // 预检（每批只查一次）：PR 与 ME 版本必须配套，否则任务会被 PR 本地渲染
        if (!_amePreflightDone) {
          _amePreflightDone = true;
          var pf = await evalHost('mePreflight()');
          try {
            var pj = JSON.parse(pf);
            preflightResult = pj;
            setLog('── AME 预检 ──');
            setLog('  PR ' + (pj.pr && pj.pr.version ? pj.pr.version : '?') +
                   ' ｜ 本机 ME 年份 [' + ((pj.me && pj.me.years) || []).join('/') + ']');
            (pj.warnings || []).forEach(function (w) { setLog('  ⚠ ' + w, 'warn'); });
            if (pj.reason === 'VERSION_MISMATCH') {
              // 这不是失败：PR 会自己把活干完，文件照样出。
              // 原来打成 error 红字，导致每次任务正常完成、日志却红一片，误以为出错。
              setLog('  ℹ PR 与 ME 版本不配套：队列任务将由 PR 本地渲染完成（不影响出片）', 'warn');
              setLog('  → 想让 ME 队列真正接管，装与 PR 同版本的 Media Encoder', 'warn');
            } else if (!pj.ok) {
              setLog('  ⚠ 预检未通过（' + (pj.reason || '未知') + '），AME 队列可能不可用', 'warn');
            } else {
              setLog('  ✓ 预检通过：PR 与 ME 配套', 'ok');
            }
          } catch (e) {
            setLog('  ⚠ 预检结果解析失败：' + (e && e.message), 'warn');
          }
        }

        var chk = await evalHost('meEncoderAvailable()');
        if (chk.indexOf('OK:') === 0) {
          var cj = {};
          try { cj = JSON.parse(chk.slice(3)); } catch (_) {}
          if (!cj.available) {
            return { ok: false, err: 'AME 不可用：' + (cj.reason || '未知原因') + '（可切回 PR 直渲）' };
          }
        }
        bindAmeCallbacks();
        rep(1, '拉起 Media Encoder…');
        setLog('  ⏳ 正在拉起 Media Encoder（首次较慢）…');
        await evalHost('meLaunchEncoder()');
        // 关键：必须等 ME 真的起来再入队，否则任务会落到 PR 本地渲染
        var ready = await waitAmeProcessReady(90000);
        if (stopRequested) return {stopped:true};
        deliveryBatch.ameReady = !!ready.ok;
        if (ready.already) {
          setLog('  ✓ Media Encoder 已在运行');
        } else if (ready.ok) {
          setLog('  ✓ Media Encoder 已就绪（等待 ' + Math.round(ready.waitedMs / 1000) + 's）', 'ok');
        } else {
          setLog('  ⚠ 等待 Media Encoder 启动超时（' + Math.round(ready.waitedMs / 1000) +
                 's）：任务可能由 PR 本地渲染，请留意 ME 队列里是否有任务', 'warn');
        }
      }

      // 获取序列时长/尺寸，供交付清单记录
      var seqDur = '';
      try {
        var si = await evalHost('meSeqInfo('+JSON.stringify(JSON.stringify(rows[0].guard))+')');
        if (si.indexOf('OK:') === 0) {
          var siObj = JSON.parse(si.slice(3));
          if (siObj.durationSec != null) seqDur = fmtDur(siObj.durationSec);
        }
      } catch (_) {}

      var outs = rows.map(function (row) {return row.out;});
      evs.forEach(function (v, i) {
        if (outs[i].dir) fs.mkdirSync(outs[i].dir, { recursive: true });
      });

      for (var i = 0; i < totalV; i++) {
        if (stopRequested) return { stopped: true };
        var v = evs[i];
        var o = outs[i];
        var f = path.join(o.dir, o.file);
        var base = (i / totalV) * 100;
        var span = (1 / totalV) * 100;

        // 宿主单次提交内切换和还原轨道，即使面板关闭也无需另发还原指令。
        var guard = JSON.stringify(JSON.stringify(rows[i].guard));

        rep(base + 6, (isAme ? '入队' : '导出') + '「' + v.name + '」');
        setLog('▶ [' + seqName + '] ' + v.name + ' → ' + f + (isAme ? '（AME 队列）' : ''));

        if (isAme) {
          // AME 通道：把当前轨道状态下的任务排进 ME 队列
          var rq = await evalHost('meEnqueueAME(' + JSON.stringify(f) + ', ' + JSON.stringify(v.preset) + ', 0,' + guard + ')');
          if (rq.indexOf('OK:') !== 0) { return { ok: false, err: '「' + v.name + '」入队失败：' + rq }; }
          var jobId = rq.slice(3);
          subscribeJob(jobId);
          ameEnqueuedAt = Date.now();
          setLog('  ✓ 已入队（job ' + jobId + '）');
          ameJobs.push({ jobId: jobId, file: f, version: v.name, seq:seqName, out: o });
        } else {
          var r = await evalHost('meExport(' + JSON.stringify(f) + ', ' + JSON.stringify(v.preset) + ', 0,' + guard + ')');
          if (r.indexOf('OK:') !== 0) { return { ok: false, err: '「' + v.name + '」提交失败：' + r }; }
          if (stopRequested) return { stopped: true };
          await waitForFile(f, 30 * 60 * 1000, function () { return stopRequested; });
          if (stopRequested) return { stopped: true };
        }

        // AME 模式：此处 renderjob 还没渲染，清单与字幕留到全部完成后统一收尾
        if (isAme) {
          amePendings.push({ seq: seqName, version: v.name, out: o, file: f, duration: seqDur });
          rep(base + span - 2, '「' + v.name + '」已入队');
          continue;
        }

        var sc = null;
        // 收尾 sidecar 字幕（1.mp4.srt → 1.srt，可归位到独立字幕目录）
        var srtNote = '';
        if (subtitleEnabled && o.srt !== 'off') {
          rep(base + span - 4, '收尾字幕文件');
          sc = await finalizeSidecar(o, subtitleOutDir);
          if (sc.stopped) return {stopped:true};
          if (sc.found) {
            srtNote = sc.err ? '（字幕未归位：' + sc.err + '）' : ' + srt';
            setLog(sc.err ? ('  ⚠ 字幕文件已生成但未归位：' + sc.target) : ('  ✓ 字幕 ' + sc.target), sc.err ? 'warn' : 'success');
          } else {
            setLog('  ⚠ 未检测到 sidecar 字幕，请确认无字幕版预设已开启「创建 Sidecar 字幕」', 'warn');
          }
        }

        setLog('  ✓ ' + v.name + '完成' + srtNote, 'success');
        rep(base + span - 2, '「' + v.name + '」完成');

        // 记录到交付清单
        var sz = 0;
        try { if (fs.existsSync(f)) sz = fs.statSync(f).size; } catch (_) {}
        manifest.push({
          seq: seqName, version: v.name, status: deliveryStatus(o,null,sc),
          file: f, dir: o.dir, size: fmtSize(sz), duration: seqDur
        });
      }

      if (manifest.some(function (entry) {return entry.seq===seqName && entry.status!=='成功';}))
        return {ok:false,err:'文件已生成，请核对对应版本的外挂字幕'};
      rep(100, '完成');
      return { ok: true };
    } catch (e) {
      if (e && e.message === '__STOPPED__') return { stopped: true };
      return { ok: false, err: e.message };
    }
  }


  // ── 等 Media Encoder 真正起来（拉起是异步的，冷启动要十几到几十秒）──
  // 为什么需要：meLaunchEncoder() 返回成功只表示"已请求拉起"，不代表 ME 已就绪。
  // 原来拉起后立刻 encodeSequence，冷启动机器上 ME 还没起来，任务就会由 PR
  // 自己的编码器接手 —— 表象是「ME 被拉起来了，但任务没进队列，PR 自己渲了」。
  function ameProcessRunning() {
    try {
      var cp = require('child_process');
      var r = cp.spawnSync('tasklist', ['/FI', 'IMAGENAME eq Adobe Media Encoder.exe', '/NH'],
                           { windowsHide: true, timeout: 8000, encoding: 'utf8' });
      var out = String((r && r.stdout) || '');
      return /Adobe Media Encoder\.exe/i.test(out);
    } catch (e) { return false; }   // 非 Windows 或取不到 → 视为未知，不阻塞
  }
  function waitAmeProcessReady(maxMs) {
    return new Promise(function (resolve) {
      var t0 = Date.now();
      if (ameProcessRunning()) { resolve({ ok: true, waitedMs: 0, already: true }); return; }
      var iv = setInterval(function () {
        if (ameProcessRunning()) {
          clearInterval(iv);
          // 进程起来后再给一小段初始化时间（队列通道建立需要一点时间）
          setTimeout(function () { resolve({ ok: true, waitedMs: Date.now() - t0 }); }, 3000);
          return;
        }
        if (Date.now() - t0 > maxMs) { clearInterval(iv); resolve({ ok: false, waitedMs: Date.now() - t0 }); }
      }, 1500);
    });
  }

  // ── AME 回调健康度：判断任务是否真的被 ME 接走 ──
  // 若入队后迟迟收不到任何 AME 回调，却看到输出文件开始增长，那多半是
  // PR 本地渲染在跑（版本不配套 / ME 没就绪）。这时必须明确告知，不能当成功。
  var ameCallbackSeen = false;    // 本轮是否收到过任一 AME 回调（progress/complete/…）
  var ameEnqueuedAt = 0;

  // ── AME 模式：逐版本入队 + 统一开渲 + 等全部完成 + 收尾 ──────────
  // 关键：插件照你手动流程走——
  //   版本A（禁用某轨 → 选预设 → 入队）→ 版本B（改轨道 → 入队）…
  // 因为 AME 在「入队那一刻」快照序列状态，所以各版本互不影响。
  // 全部排完后调一次 startBatch，渲染全在 ME 后台，PR 不参与。
  // 面板停止等待不会取消编码器中已提交的任务。保留每一项的状态，避免重复入队。
  function reportQueueInterruption(result) {
    var queued=new Set(ameJobs.map(function(job){return job.file;}));
    var seen=new Set(manifest.map(function(item){return item.file;}));
    var submitted=queued.size;
    deliveryBatch.tasks.forEach(function(row){
      var target=path.join(row.out.dir,row.out.file);
      if (seen.has(target)) return;
      manifest.push({seq:row.seq,version:row.version.name,file:target,dir:row.out.dir,
        status:queued.has(target)?'已入队待核对':'未提交',size:'',duration:''});
    });
    var title=result.stopped?(deliveryBatch.ameStarted?'已停止跟踪队列':'已停止入队'):
      result.launchFailed?'未能启动编码器':deliveryBatch.ameStarted?'队列跟踪中断':'入队中断';
    var desc='已入队 '+submitted+' 项，未提交 '+(deliveryBatch.tasks.length-submitted)+' 项。';
    if (submitted) desc+='已提交任务仍在 ME，请先核对队列，避免重复提交。';
    if (result.err) desc+=result.err;
    setLog(title+' · '+desc,result.stopped?'warn':'error');
    showDoneDialog({ok:false,queueNotice:true,title:title,desc:desc});
  }

  async function exportSequencesViaAme(seqs, onProgress) {
    ameJobs = [];
    amePendings = [];
    ameCallbackSeen = false;
    ameWaiters = Object.create(null);
    ameEnqueuedAt = 0;
    _amePreflightDone = false;
    var totalSeq = seqs.length;
    var totalJobs = 0;
    // 开始时快照字幕开关与目录：批量跑很久，期间用户可能改界面，
    // 用快照值保证「同一批次」行为一致（逐任务收尾与兜底清扫都用它）。
    var srtOn = deliveryBatch.subtitle;
    var srtDir = deliveryBatch.subtitleDir;

    // ── 进度模型 ──
    // 入队是「读序列状态 + 递交给 ME」，几秒就完事；渲染才是耗时主体。
    // 旧模型让入队占了 0~40%，进度条几秒冲到 40% 后长时间不动，
    // 按百分比线性外推的剩余时间因此严重失真（显示十几秒，实际好几分钟）。
    var ENQ_END = 5;     // 入队阶段：0 ~ 5%
    var RND_END = 99;    // 渲染阶段：5 ~ 99%
    var renderStartedAt = 0;

    // 剩余时间估算：同序列各版本体量接近，用「已完成任务的均速 × 剩余任务数」
    // 比按总百分比外推准得多。
    function estRemain(jobsDone, total, renderElapsedSec, withinPct) {
      if (jobsDone > 0) {
        var per = renderElapsedSec / jobsDone;      // 平均每个任务耗时
        return Math.max(0, per * (total - jobsDone) - (withinPct / 100) * per);
      }
      // 第一个任务还没完成：用当前任务内部进度粗估单任务耗时
      if (withinPct > 3 && renderElapsedSec > 5) {
        var thisJob = renderElapsedSec / (withinPct / 100);
        return Math.max(0, thisJob * total - renderElapsedSec);
      }
      return null;   // 数据不足，先不显示剩余
    }

    try {
      // 阶段 1：逐序列、逐版本入队
      for (var k = 0; k < seqs.length; k++) {
        if (stopRequested) break;
        var seqName = seqs[k];
        setLog('── 入队 [' + seqName + '] (' + (k + 1) + '/' + totalSeq + ') ──');
        var res = await exportOneSequence(seqName, function (p, t) {
          if (stopRequested) return;
          var overall = (k / totalSeq) * ENQ_END + (p / 100) * (ENQ_END / totalSeq);
          onProgress(overall, t, null);   // 入队很快，不给剩余估算
        });
        if (res.stopped) return { stopped: true };
        if (!res.ok) { setLog('✗ [' + seqName + '] 入队失败：' + res.err, 'error'); return { ok: false, err: res.err }; }
      }
      if (stopRequested) return { stopped: true };
      totalJobs = ameJobs.length;
      if (!totalJobs) return { ok: false, err: '没有任务入队' };

      // 阶段 2：统一开渲
      renderStartedAt = Date.now();
      setLog('════ 已入队 ' + totalJobs + ' 个任务，开始渲染（ME 后台）════');
      onProgress(ENQ_END + 1, 'ME 开始渲染 ' + totalJobs + ' 个任务', null);
      var sb = await evalHost('meStartBatch()');
      if (sb.indexOf('OK:') !== 0) return {ok:false,launchFailed:true,err:sb};
      deliveryBatch.ameStarted=true;

      // 阶段 3：等每个任务完成（回调优先，文件落地兜底）
      var done = 0;
      var pendByFile = {};
      amePendings.forEach(function (pd) { pendByFile[pd.file] = pd; });
      for (var j = 0; j < ameJobs.length; j++) {
        if (stopRequested) return { stopped: true };
        var job = ameJobs[j];
        var sub = function (pct) {
          // 量纲自适应：AME 进度回调可能是 0~1（官方 AME API 文档写 float 0~1），
          // 也可能是 0~100。当 0~1 当 0~100 用会让进度条几乎不动，所以自动归一。
          var raw = Number(pct);
          if (!isFinite(raw)) raw = 0;
          var within = (raw > 0 && raw <= 1) ? raw * 100 : raw;
          within = Math.max(0, Math.min(100, within));
          var per = (done + within / 100) / ameJobs.length;
          var renderElapsed = (Date.now() - renderStartedAt) / 1000;
          onProgress(
            ENQ_END + per * (RND_END - ENQ_END),
            '渲染中 ' + (done + 1) + '/' + ameJobs.length + '：' + job.version,
            estRemain(done, ameJobs.length, renderElapsed, within)
          );
        };
        setLog('⏳ 渲染「' + job.version + '」…');
        var rr = await waitAmeJob(job.jobId, job.file, 60 * 60 * 1000, function () { return stopRequested; }, sub);
        if (rr && rr.suspectLocal) {
          if (!deliveryBatch.warned) setLog('未收到 ME 的任何回调，文件已生成。请在编码器中核对完成状态。', 'warn');
          deliveryBatch.warned = true;
        }
        if (rr && !rr.err && rr.via === 'callback') {
          try {
            if (!fs.existsSync(job.file) || !fs.statSync(job.file).size)
              await waitForFile(job.file,20000,function () { return stopRequested; });
          } catch (error) {
            if (stopRequested) return {stopped:true};
            rr.err='编码器已回调，未找到非空成品';
          }
        }
        if (rr && rr.err) {
          if (rr.err === '__CANCELED__') { setLog('⏹「' + job.version + '」被取消', 'warn'); }
          else {
          // 失败时可能只写了一部分，保留文件并明确提示。
          var _fExists = false;
          try { _fExists = !!(job.file && fs.existsSync(job.file)); } catch (_) {}
          if (_fExists) {
            setLog('ℹ「' + job.version + '」编码器报告失败，磁盘上的文件可能不完整', 'warn');
          } else {
            setLog('✗「' + job.version + '」渲染失败：' + rr.err, 'error');
          }
        }
          manifest.push({ seq: job.seq, version: job.version, status: '失败', file: job.file, dir: job.out ? job.out.dir : '', size: '', duration: '' });
        } else {
          setLog((rr.via==='file' ? '待核对 · ' : '✓ ') + job.seq + '「' + job.version + '」' + (rr.via==='file' ? '已生成文件' : '渲染完成'));
          // 该版本对应的 pending：收尾字幕 + 写清单
          var pd = pendByFile[job.file];
          if (pd) {
            var srtNote = '';
            var sc = null;
            if (srtOn && pd.out.srt !== 'off') {
              sc = await finalizeSidecar(pd.out, srtDir);
              if (sc.stopped) return {stopped:true};
              if (sc.found) {
                srtNote = sc.err ? '（字幕未归位：' + sc.err + '）' : ' + srt';
                setLog(sc.err ? ('  ⚠ 字幕未归位：' + sc.target) : ('  ✓ 字幕 ' + sc.target), sc.err ? 'warn' : 'success');
              } else {
                setLog('  ⚠ 未检测到 sidecar 字幕，请确认无字幕版预设已开启「创建 Sidecar 字幕」', 'warn');
              }
            }
            if (deliveryStatus(pd.out,rr,sc)==='成功') done++;
            var sz2 = 0;
            try { if (fs.existsSync(job.file)) sz2 = fs.statSync(job.file).size; } catch (_) {}
            manifest.push({
              seq: pd.seq, version: pd.version, status: deliveryStatus(pd.out,rr,sc),
              file: job.file, dir: pd.out.dir, size: fmtSize(sz2), duration: pd.duration
            });
          }
        }
      }

      // 兜底清扫：AME 写 srt 可能晚于任务完成回调，
      // 逐任务收尾可能错过；这里在批量结束后统一再扫一遍输出目录。
      if (srtOn) {
        try {
          var outsAll = amePendings.filter(function (pd) {return pd.out.srt !== 'off';}).map(function (pd) { return pd.out; });
          var sw = sweepSidecars(outsAll, srtDir);
          if (sw.moved) setLog('  ✓ 批量兜底：归位 ' + sw.moved + ' 个字幕文件', 'success');
        } catch (e) {
          setLog('  ⚠ 字幕兜底清扫异常：' + (e && e.message), 'warn');
        }
      }

      onProgress(100, done===totalJobs?'全部完成':'有项目需要核对', 0);
      if (stopRequested) return { stopped: true };
      return { ok: true, done: done, total: totalJobs };
    } catch (e) {
      if (e && e.message === '__STOPPED__') return { stopped: true };
      return { ok: false, err: e.message };
    }
  }

  // ── 主流程：批量导出 ─────────────────────────
  async function runExport() {
    var seqs = deliveryBatch.names;
    if (seqs.length === 0) { setLog('请至少勾选一个序列', true); return; }
    var evs = deliveryBatch.tasks.map(function (t) {return t.version;}).filter(function (v,i,all) {return all.indexOf(v)===i;});
    if (evs.length === 0) { setLog('请至少启用一个版本（勾选版本卡片前的复选框）', true); return; }

    // 校验每个启用的版本
    for (var i = 0; i < evs.length; i++) {
      var v = evs[i];
      if (!v.name) { setLog('第 ' + (i + 1) + ' 个版本缺名称', true); return; }
      if (!v.preset || !fs.existsSync(v.preset)) { setLog('版本「' + v.name + '」导出预设无效', true); return; }
      if (!v.outDir || !fs.existsSync(v.outDir)) { setLog('版本「' + v.name + '」输出目录不存在：' + v.outDir, true); return; }
      if (v.muteMode === 'mute' && v.keepList.length === 0) { setLog('版本「' + v.name + '」选了静音但没勾保留轨', true); return; }
    }

    stopRequested = false;
    setBusy(true);
    manifest = [];
    progressArea.style.display = 'block';
    var totalSeq = seqs.length;
    var startTime = Date.now();
    startProgTicker(startTime);   // 已用时间每秒自走，不依赖进度事件
    var doneSeq = 0;

    function overallPercent(seqIdx, inSeqPercent) {
      var base = (seqIdx / totalSeq) * 100;
      var span = (1 / totalSeq) * 100;
      return base + span * (inSeqPercent / 100);
    }

    try {
      if (deliveryBatch.channel === 'ame') {
        // AME 通道：全部入队 → 统一开渲 → PR 不参与渲染
        var resA = await exportSequencesViaAme(seqs, function (p, t, remain) {
          if (stopRequested) return;
          var elapsed = (Date.now() - startTime) / 1000;
          setProgress(p, t, elapsed, remain === undefined ? null : remain);
        });
        if (resA.stopped || (!resA.ok && !deliveryBatch.ameStarted)) {
          reportQueueInterruption(resA);
        } else if (!resA.ok) {
          // 中间流程报错不代表没出片：AME 回调缺失 / ME 没就绪时 PR 会自己渲完。
          // 先看产物在不在，在就算成功，避免正常任务留下红色报错。
          var _madeA = 0, _wantA = 0;
          try {
            manifest.forEach(function (m) {
              if (m.status === '成功') {
                _madeA++;
                try { if (m.file && fs.existsSync(m.file)) _wantA++; } catch (_) {}
              }
            });
          } catch (_) {}
          if (_madeA > 0) {
            setLog('AME 已中断，核实成品 ' + _wantA + ' 项。' + resA.err, 'warn');
            showDoneDialog({
              ok: false,
              title: '导出中断，部分未完成',
              desc: '已核实 ' + _wantA + ' 项，剩余任务请核对队列。' + resA.err,
              outDir: (function () {
                try { var e2 = enabledVersions(); return (e2.length && e2[0].outDir) || lastOutputDir || ''; }
                catch (_) { return lastOutputDir || ''; }
              })()
            });
          } else {
            setLog('✗ AME 流程失败：' + resA.err, 'error');
            showDoneDialog({ ok: false, title: '导出结束（未产出文件）', desc: String(resA.err || '') });
          }
        } else {
          setProgress(100, resA.done===resA.total ? '全部完成' : '有项目需要核对', (Date.now() - startTime) / 1000, 0);
          setLog('════ AME 批量结束：完成 ' + resA.done + ' / ' + resA.total + ' ════',
                 resA.done === resA.total ? 'success' : 'warn');
            (function () {
              var _allA = (resA.done === resA.total && resA.total > 0);
              var _evA = enabledVersions();
              var _dirA = (_evA.length && _evA[0].outDir) ? _evA[0].outDir : (lastOutputDir || '');
              showDoneDialog({
                ok: _allA,
                title: _allA ? '导出完成' : '导出结束（部分未完成）',
                desc: _allA
                  ? ('已完成 ' + resA.done + ' 个视频，涉及 ' + seqs.length + ' 个序列。')
                  : ('完成 ' + resA.done + ' / ' + resA.total + '，请查看日志确认原因。'),
                outDir: _dirA
              });
            })();
        }
        if (deliveryBatch.manifest) writeManifest(manifest);
        try {
          var evsA = enabledVersions();
          if (evsA.length && evsA[0].outDir) lastOutputDir = evsA[0].outDir;
        } catch (_) {}
        return;
      }

      for (var k = 0; k < seqs.length; k++) {
        if (stopRequested) break;
        var seqName = seqs[k];
        setLog('━━ 开始处理 [' + seqName + '] (' + (k + 1) + '/' + totalSeq + ') ━━');

        var res = await exportOneSequence(seqName, function (p, t) {
          if (stopRequested) return;
          var overall = overallPercent(k, p);
          var elapsed = (Date.now() - startTime) / 1000;
          var remain = overall > 0 ? elapsed * (100 - overall) / overall : 0;
          setProgress(overall, t, elapsed, remain);
        });

        if (res.stopped) { setLog('⏹ 已停止（用户中止）', 'warn'); break; }
        if (res.ok) { doneSeq++; setLog('✓ [' + seqName + '] 全部完成', 'success'); }
        else {
          setLog('✗ [' + seqName + '] 失败：' + res.err, 'error');
          // 失败时记录该序列未完成的所有启用版本
          planRows(seqName).forEach(function (row) {
            var target = path.join(row.out.dir,row.out.file);
            if (manifest.some(function (done) {return done.file === target;})) return;
            manifest.push({ seq: seqName, version: row.version.name, status: '失败', file: target, dir: row.out.dir, size: '', duration: '' });
          });
        }
      }

      if (stopRequested) {
        setLog('════ 任务已停止：完成 ' + doneSeq + ' / ' + totalSeq + ' ════', 'warn');
        if (deliveryBatch.manifest) writeManifest(manifest);
      } else {
        setProgress(100, doneSeq===totalSeq ? '全部完成' : '有项目需要核对', (Date.now() - startTime) / 1000, 0);
        var allOk = (doneSeq === totalSeq && totalSeq > 0);
        setLog('════ 批量结束：成功 ' + doneSeq + ' / 失败 ' + (totalSeq - doneSeq) + ' ════', allOk ? 'success' : 'warn');
        (function () {
          var _ev = enabledVersions();
          var _dir = (_ev.length && _ev[0].outDir) ? _ev[0].outDir : (lastOutputDir || '');
          showDoneDialog({
            ok: allOk,
            title: allOk ? '导出完成' : '导出结束（部分未完成）',
            desc: allOk
              ? ('已成功导出 ' + doneSeq + ' 个序列的全部启用版本。')
              : ('成功 ' + doneSeq + ' / ' + totalSeq + '，失败 ' + (totalSeq - doneSeq) + ' 个，请查看日志。'),
            outDir: _dir
          });
        })();
        if (deliveryBatch.manifest) writeManifest(manifest);
        // 导出全部成功：记录首个启用版本输出目录，供「打开输出目录」按钮用
        try {
          var evsDone = enabledVersions();
          if (evsDone.length && evsDone[0].outDir) lastOutputDir = evsDone[0].outDir;
        } catch (_) {}
        // 若本次导出是「导出并超分」触发，交给超分流程

      }
    } catch (e) {
      setLog('流程中断：' + e.message, 'error');
    } finally {
      stopProgTicker();
      setBusy(false);
    }
  }

  // ── 交付结构自动填充 ────────────────────────
  // 分级匹配，每个文件夹只分配一次，版本增删都不影响：
  //   1) 版本卡片的「#目录号」→ 同前缀文件夹
  //   2) 上次分配的文件夹名还在 → 沿用
  //   3) 版本名关键词（无音乐无字幕 / 无音乐 / 无字幕 / 成片）
  //   4) 兜底：按前缀顺序把剩下的文件夹补给还没匹配上的版本
  // 字幕目录单独预留（名字像「字幕/字幕文件/SRT」这类），不会被某个版本抢走。
  function autofillFromRoot() {
    var root = (deliveryRoot.value || '').trim();
    if (!root || !fs.existsSync(root)) { setLog('交付根目录不存在：' + root, true); return; }
    var subs = [];
    try {
      subs = fs.readdirSync(root, { withFileTypes: true })
        .filter(function (d) { return d.isDirectory(); })
        .map(function (d) { return d.name; });
    } catch (e) { setLog('读取根目录失败：' + e.message, true); return; }
    if (subs.length === 0) { setLog('根目录下没有子文件夹：' + root, true); return; }

    function prefixOf(name) {
      var m = String(name).match(/^(\d+)\s*[.、_\-]?/);
      return m ? parseInt(m[1], 10) : null;
    }
    // 字幕目录：名字含字幕/srt，且不像某个版本（无字幕/无音乐/有字幕/成片）
    function looksLikeSrtDir(name) {
      if (!/字幕|srt|subtitle/i.test(name)) return false;
      return !/无字幕|无音乐|有字幕|成片/i.test(name);
    }

    var sorted = subs.slice().sort(function (a, b) {
      var pa = prefixOf(a), pb = prefixOf(b);
      if (pa !== null && pb !== null) return (pa - pb) || String(a).localeCompare(String(b));
      if (pa !== null) return -1;
      if (pb !== null) return 1;
      return String(a).localeCompare(String(b));
    });

    var srtHit = sorted.filter(looksLikeSrtDir)[0] || null;
    var pool = sorted.filter(function (s) { return s !== srtHit; });

    normalizeFolderKeys(versions);   // 目录号先归一，历史撞号在这里被纠正

    var used = {};
    var done = {};
    function freeDir(pred) {
      for (var i = 0; i < pool.length; i++) {
        var s = pool[i];
        if (!used[s] && (!pred || pred(s))) return s;
      }
      return null;
    }
    function assign(v, s) {
      used[s] = true;
      done[v.id] = true;
      v.outDir = path.join(root, s);
      v.dirName = s;
    }

    // 1) 目录号精确匹配
    versions.forEach(function (v) {
      var want = parseInt(v.folderKey, 10);
      if (isNaN(want)) return;
      var hit = freeDir(function (s) { return prefixOf(s) === want; });
      if (hit) assign(v, hit);
    });
    // 2) 上次的文件夹名还在就沿用
    versions.forEach(function (v) {
      if (done[v.id]) return;
      if (v.dirName) {
        var hit = freeDir(function (s) { return s === v.dirName; });
        if (hit) assign(v, hit);
      }
    });
    // 3) 版本名关键词（组合条件排前面，避免「无音乐有字幕」被「无音乐」抢走）
    versions.forEach(function (v) {
      if (done[v.id]) return;
      var n = String(v.name || '');
      var conds = [];
      if (n.indexOf('无音乐') >= 0) {
        conds.push(function (s) { return s.indexOf('无音乐') >= 0 && s.indexOf('无字幕') >= 0; });
        conds.push(function (s) { return s.indexOf('无音乐') >= 0; });
      } else if (/bgm/i.test(n)) {
        conds.push(function (s) { return /bgm|无音乐/i.test(s); });
      }
      if (n.indexOf('无字幕') >= 0) {
        conds.push(function (s) { return s.indexOf('无字幕') >= 0 && s.indexOf('无音乐') < 0; });
      }
      if (n.indexOf('成片') >= 0) {
        conds.push(function (s) { return s.indexOf('成片') >= 0; });
      }
      for (var i = 0; i < conds.length; i++) {
        var hit = freeDir(conds[i]);
        if (hit) { assign(v, hit); return; }
      }
    });
    // 4) 兜底：剩下的文件夹按前缀顺序补位
    versions.forEach(function (v) {
      if (done[v.id]) return;
      var hit = freeDir(null);
      if (hit) assign(v, hit);
    });

    if (srtHit) {
      subtitleDir.value = path.join(root, srtHit);
      var cfg = getSubtitleCfg();
      cfg.dir = subtitleDir.value;
      setSubtitleCfg(cfg);
    }

    var matched = versions.filter(function (v) { return done[v.id]; }).length;
    var detail = versions.map(function (v) { return v.name + '→' + (v.dirName || '未匹配'); }).join('；');
    saveVersions();
    renderVersions();
    setDeliveryRoot(root);
    captureBaseline();
    setLog('已填充 ' + matched + '/' + versions.length + ' 个版本：' + detail +
      (srtHit ? '｜字幕→' + srtHit : '｜未找到字幕目录'),
      matched === versions.length ? 'success' : 'warn');
  }

  // ── 事件绑定 ──────────────────────────────────
  // 交付模板：下拉切换 / 另存为 / 重命名 / 删除
  tplSelect.addEventListener('change', function () {
    var id = tplSelect.value;
    if (!id) {
      // 切回自由配置：不销毁当前配置，仅解除模板关联
      activeTplId = '';
      lastSnapshot = null;
      tplDirty = false;
      saveTemplates();
      renderTplSelect();
      setLog('已切回自由配置（当前参数保留）');
      return;
    }
    applyTemplate(id);
  });
  btnTplSave.addEventListener('click', function () {
    var at = activeTemplate();
    var defName = at ? (at.name + ' 副本') : (deliveryRoot.value.trim() ? path.basename(deliveryRoot.value.trim()) : '默认交付');
    askName('另存为交付模板', defName, function (name) {
      if (!name) return;
      var t = saveAsTemplate(name, null);
      setLog('已保存模板「' + t.name + '」并套用', 'success');
    });
  });
  btnTplRename.addEventListener('click', function () {
    var at = activeTemplate();
    if (!at) return;
    askName('重命名模板', at.name, function (name) {
      if (!name) return;
      var t = findTemplate(at.id);
      if (t) { t.name = name; saveTemplates(); renderTplSelect(); setLog('已重命名为「' + name + '」', 'success'); }
    });
  });
  btnTplDelete.addEventListener('click', function () {
    var at = activeTemplate();
    if (!at) return;
    askName('确认删除模板「' + at.name + '」？输入模板名确认', '', function (v) {
      if (v === at.name) {
        deleteTemplate(at.id);
        setLog('已删除模板「' + at.name + '」', 'warn');
      } else if (v !== '') {
        setLog('输入的名字不匹配，未删除', 'warn');
      }
    });
  });
  // 统一 dirty 监听：panel-export 内任何 input/change 都刷新「相对模板是否改动」提示
  document.addEventListener('input', function (e) {
    if (e.target && e.target.closest && e.target.closest('#panel-export')) captureBaseline();
  });
  document.addEventListener('change', function (e) {
    if (e.target && e.target.closest && e.target.closest('#panel-export')) captureBaseline();
  });

  btnGo.addEventListener('click',function () { requestDelivery('start'); });
  btnCheck.addEventListener('click',function () { requestDelivery('review'); });
  // 渲染通道：单选切换即存偏好
  [rndPr, rndAme].forEach(function (el) {
    if (!el) return;
    el.addEventListener('change', function () {
      if (el.checked) setChannel(el.value);
    });
  });
  syncChannelUI();
  btnStop.addEventListener('click', function () {
    if (!btnStop.disabled) {
      stopRequested = true;
      setLog(deliveryBatch && deliveryBatch.channel==='ame'?'正在停止提交或等待，已入队的任务请在 ME 中管理。':'⏹ 正在停止…（当前导出完成后中止）', true);
    }
  });

    btnAddVersion.addEventListener('click', addVersion);

  btnBrowseRoot.addEventListener('click', function () {
    browseFolder(deliveryRoot, function (p) {
      setDeliveryRoot(p);
      maybeAutofill();
    });
  });
  btnAutofill.addEventListener('click', autofillFromRoot);

  // 自动填充开关（默认开）：勾着时填完根目录即刻填充各版本路径，不用再点按钮
  var AUTOFILL_KEY = 'pr_me_autofill_v1';
  function getAutofillOn() {
    try { return localStorage.getItem(AUTOFILL_KEY) !== '0'; } catch (e) { return true; }
  }
  function setAutofillOn(on) {
    try { localStorage.setItem(AUTOFILL_KEY, on ? '1' : '0'); } catch (e) {}
  }
  if (chkAutofill) {
    chkAutofill.checked = getAutofillOn();
    chkAutofill.addEventListener('change', function () {
      setAutofillOn(chkAutofill.checked);
    });
  }
  // 根目录变化时若开着自动填充就立刻填充（防抖，避免拖动输入时反复扫描）
  var _afTimer = null;
  function maybeAutofill() {
    if (!chkAutofill || !chkAutofill.checked) return;
    var root = (deliveryRoot.value || '').trim();
    if (!root) return;
    if (_afTimer) clearTimeout(_afTimer);
    _afTimer = setTimeout(function () {
      _afTimer = null;
      try { autofillFromRoot(); } catch (e) {
        setLog('自动填充失败：' + (e && e.message || e), 'warn');
      }
    }, 450);
  }
  btnBrowseSubtitle.addEventListener('click', function () {
    browseFolder(subtitleDir, function (p) {
      var cfg = getSubtitleCfg(); cfg.dir = p; setSubtitleCfg(cfg);
    });
  });
  deliveryRoot.addEventListener('change', maybeAutofill);
  deliveryRoot.addEventListener('blur', maybeAutofill);
  chkManifest.addEventListener('change', function () { setManifestCfg(chkManifest.checked); });
  chkSubtitle.addEventListener('change', function () {
    var cfg = getSubtitleCfg(); cfg.enabled = chkSubtitle.checked; setSubtitleCfg(cfg);
  });
  subtitleDir.addEventListener('input', function () {
    var cfg = getSubtitleCfg(); cfg.dir = subtitleDir.value; setSubtitleCfg(cfg);
  });

  // 切到交付面板时自动刷新序列列表（用户从别的面板回来，序列可能变了）
  // 加 800ms 防抖：连续切换不会刷多次
  var _onShowTimer = null;
  window.__exportOnShow = function () {
    if (_onShowTimer) clearTimeout(_onShowTimer);
    _onShowTimer = setTimeout(function () {
      _onShowTimer = null;
      try {
        refreshSequences().then(function () {
          // 静默刷新，不写日志（避免每次切面板都刷一条）
        }).catch(function (e) {
          try { setLog('序列刷新失败：' + (e && e.message || e), 'warn'); } catch (_) {}
        });
      } catch (e) {}
    }, 800);
  };

  btnRefresh.addEventListener('click', async function () {
    refreshPresets();
    await refreshSequences();
    await refreshAudioTracks();
    renderVersions();
  });

  // 「🔄 刷新序列」：只刷新序列列表（不影响其它配置）
  if (btnRefreshSeq) {
    btnRefreshSeq.addEventListener('click', async function () {
      setLog('刷新序列列表…');
      try { await refreshSequences(); setLog('序列已刷新：' + allSeqs.length + ' 个', 'success'); }
      catch (e) { setLog('刷新序列失败：' + e.message, true); }
    });
  }

  // 「📂 打开输出目录」：打开最近一次导出的输出目录；未导出过则打开当前启用的第一个版本目录
  function openOutputDir() {
    var dir = lastOutputDir;
    if (!dir) {
      try {
        var evs0 = enabledVersions();
        if (evs0.length) dir = evs0[0].outDir || '';
      } catch (_) {}
    }
    if (!dir) { setLog('还没有输出目录（先配置版本输出目录，或完成一次导出）', true); return; }
    if (!fs.existsSync(dir)) { setLog('输出目录不存在：' + dir, true); return; }
    try {
      var cp = require('child_process');
      cp.exec('explorer "' + dir + '"', { windowsHide: true }, function () {});
      setLog('已打开输出目录：' + dir, 'success');
    } catch (e) {
      setLog('打开失败：' + e.message, true);
    }
  }
  if (btnOpenOut) {
    btnOpenOut.addEventListener('click', openOutputDir);
  }

  // 版本卡片内部 input/change 实时同步到 versions
  versionsWrap.addEventListener('input', function (e) {
    var card = e.target.closest('.ver-card');
    if (!card) return;
    var v = findVersion(card.getAttribute('data-id'));
    if (!v) return;
    if (e.target.classList.contains('v-name')) v.name = e.target.value;
    else if (e.target.classList.contains('v-dir')) v.outDir = e.target.value;
    else if (e.target.classList.contains('v-key')) v.folderKey = String(e.target.value).replace(/\D/g, '');
    saveVersions();
  });
  versionsWrap.addEventListener('change', function (e) {
    var card = e.target.closest('.ver-card');
    if (!card) return;
    var v = findVersion(card.getAttribute('data-id'));
    if (!v) return;
    if (e.target.classList.contains('v-preset')) {
      v.preset = e.target.value;
      saveVersions();
    } else if (e.target.classList.contains('v-enabled')) {
      v.enabled = e.target.checked;
      saveVersions();
      updateDeliveryCount();
    } else if (e.target.classList.contains('v-keep-cb')) {
      v.keepList = [];
      card.querySelectorAll('.v-keep-cb:checked').forEach(function (cb) {
        v.keepList.push(parseInt(cb.value, 10));
      });
      saveVersions();
    }
  });

  seqSearch.addEventListener('input', filterSequences);
  btnSelAll.addEventListener('click', function () {
    var first = getCheckedSeqs()[0];
    seqList.querySelectorAll('input[type=checkbox]').forEach(function (cb) { cb.checked = !cb.parentNode.hidden; });
    updateDeliveryCount();
    if (first !== getCheckedSeqs()[0]) refreshAudioTracks();
  });
  btnSelNone.addEventListener('click', function () {
    seqList.querySelectorAll('input[type=checkbox]').forEach(function (cb) { cb.checked = false; });
    updateDeliveryCount();
  });

  seqList.addEventListener('change', async function () {
    updateDeliveryCount();
    var first = getCheckedSeqs()[0];
    if (first) {
      // meListAudioTracks 只读首个勾选序列，不切换时间线。
      await refreshAudioTracks();
    }
  });

  // ── 初始化 ──────────────────────────────────
  (async function () {
    refreshPresets();
    versions = loadVersions();
    // 恢复交付根目录 / 字幕 / 清单开关
    deliveryRoot.value = getDeliveryRoot();
    var scfg = getSubtitleCfg();
    chkSubtitle.checked = (scfg.enabled !== false);
    subtitleDir.value = scfg.dir || '';
    chkManifest.checked = getManifestCfg();
    // 加载交付模板：若有上次套用的模板则套用之，否则维持自由配置
    loadTemplates();
    var at = activeTemplate();
    if (at) {
      lastSnapshot = JSON.parse(JSON.stringify(at.snapshot || {}));
      tplDirty = false;
      applySnapshot(lastSnapshot);
    } else {
      activeTplId = '';
      lastSnapshot = null;
      tplDirty = false;
    }
    renderTplSelect();
    try { await refreshSequences(); } catch (_) {}
    try { await refreshAudioTracks(); } catch (_) { renderVersions(); }
    var v = await evalHost('meVersion()');
    if (v) document.getElementById('version').textContent = 'v' + v;
    statusDot.className = 'dot on';
  })();
})();
