'use strict';
/**
 * 回归测试：锁定 vh-Atelier 累计踩过的坑。
 *
 * 覆盖本文件建立时（2026-09-26）新修的问题：
 *   坑 1：changelog.json 缺 version 字段 → 更新弹窗跨版本变更整段不显示
 *   坑 2：gmssl/sm2.py 硬依赖 Cryptodome → 该包无法精简
 *   坑 3：本地服务管理在三个板块各写一份 → 抽取 js/localsvc.js
 *   坑 4：关键链路失败只写界面不落盘 → 关掉面板就查不到原因
 *
 * 用法: node test-regression.js
 */

const fs = require('fs');
const path = require('path');
// scripts/ 下运行，上一级即插件根
const ROOT = path.resolve(__dirname, '..');
const JS = path.join(ROOT, 'js');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
    if (cond) { pass++; console.log('  [OK]   ' + name); }
    else { fail++; console.log('  [FAIL] ' + name + (extra !== undefined ? '  -> ' + extra : '')); }
}
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

// ============================================================
console.log('=== 坑 1：changelog 的 version 字段 ===');
{
    const cl = JSON.parse(read('changelog.json'));
    const vs = cl.versions || [];
    ok('changelog.json 可解析', Array.isArray(vs) && vs.length > 0, vs.length);

    // 版本比较函数与 updater.js 里 verGt 同源，用于验证 changelog 能被正确筛选
    function verNum(v) {
        return String(v || '0').replace(/^v/i, '').split('.').map(function (x) {
            const n = parseInt(x, 10); return isNaN(n) ? 0 : n;
        });
    }
    function verGt(a, b) {
        const A = verNum(a), B = verNum(b);
        const len = Math.max(A.length, B.length);
        for (let i = 0; i < len; i++) {
            const x = A[i] || 0, y = B[i] || 0;
            if (x > y) return true;
            if (x < y) return false;
        }
        return false;
    }

    const missing = vs.filter(function (v) { return !v.version; });
    ok('所有条目都有 version', missing.length === 0,
       '缺失 ' + missing.length + ' 条：' + missing.slice(0, 3).map(function (v) { return v.title; }).join(', '));

    const noDate = vs.filter(function (v) { return !v.date; });
    ok('所有条目都有 date', noDate.length === 0, '缺失 ' + noDate.length + ' 条');

    // 这台真因：version 为 undefined 时，verGt 会把它当 [0]，永远筛不出来，
    // 于是「从当前版本到最新版」的变更列表整段为空。
    const bad = vs.filter(function (v) { return verGt(v.version, '1.0.0') === false && verGt('9.9.9', v.version) === false; });
    ok('不存在被 verGt 静默漏掉的版本', bad.length === 0,
       '漏掉 ' + bad.length + ' 条');

    // 声明顺序应从新到旧（updater 依赖 readChangelog 的顺序做展示）
    const first = vs[0].version, last = vs[vs.length - 1].version;
    ok('首条版本高于末条', verGt(first, last), first + ' vs ' + last);

    // 每个条目必须有 title 与 items，否则弹窗渲染会出空块
    const broken = vs.filter(function (v) {
        return !v.title || !Array.isArray(v.items) || v.items.length === 0;
    });
    ok('每条都有 title 和 items', broken.length === 0, broken.length + ' 条不完整');

    // items 的 kind 必须是约定值（impro 为历史写法，渲染端已兼容）
    const KINDS = ['feat', 'fix', 'impr', 'impro', 'note', 'chore'];
    const badKind = [];
    vs.forEach(function (v) {
        (v.items || []).forEach(function (it) {
            if (KINDS.indexOf(it.kind) < 0) badKind.push(v.version + ':' + it.kind);
        });
    });
    ok('items.kind 取值合法', badKind.length === 0, badKind.slice(0, 3).join(', '));
}

// ============================================================
console.log('\n=== 坑 1b：version.json 与 manifest 版本号一致 ===');
{
    const vj = JSON.parse(read('version.json'));
    const mf = read('CSXS/manifest.xml');
    const m = mf.match(/ExtensionBundleVersion="([^"]*)"/);
    ok('version.json 有 version', !!vj.version, vj.version);
    ok('manifest 有 ExtensionBundleVersion', !!m, m && m[1]);
    ok('两者一致', m && vj.version === m[1], (vj.version || '?') + ' vs ' + (m ? m[1] : '?'));
    ok('两个 Extension 条目都带版本号',
       (mf.match(/<Extension Id="[^"]+" Version="[^"]*"\/>/g) || []).length === 2);
    ok('CEP 版本未被误改', mf.indexOf('Version="6.0"') >= 0);
    ok('PPRO Host 版本未被误改', mf.indexOf('Version="12.0"') >= 0);
}

// ============================================================
console.log('\n=== 坑 2：gmssl/sm2.py 不硬依赖 Cryptodome ===');
{
    const p = path.join(ROOT, 'py', 'libs', 'gmssl', 'sm2.py');
    ok('sm2.py 存在', fs.existsSync(p));
    if (fs.existsSync(p)) {
        const s = fs.readFileSync(p, 'utf8');
        // 不能出现「裸的」Cryptodome 导入（必须包在 try/except 里或优先 Crypto）
        const naked = /^\s*from Cryptodome\./m.test(s) && !/try:\s*\n\s*from Crypto\./.test(s);
        ok('sm2.py 非裸导入 Cryptodome', !naked);
        ok('sm2.py 优先使用 Crypto', /try:\s*\n\s*from Crypto\.Util\.asn1/.test(s));
    }
    // 插件自有代码不应 import Cryptodome（flurl 走 Crypto.*）
    const flurlDir = path.join(ROOT, 'py', 'liushen', 'flurl');
    let bad = [];
    if (fs.existsSync(flurlDir) && fs.statSync(flurlDir).isDirectory()) {
        fs.readdirSync(flurlDir).filter(function (f) { return f.endsWith('.py'); }).forEach(function (f) {
            const s = fs.readFileSync(path.join(flurlDir, f), 'utf8');
            if (/^\s*(from|import)\s+Cryptodome/m.test(s)) bad.push(f);
        });
    }
    ok('flurl 不依赖 Cryptodome', bad.length === 0, bad.join(', '));
    // Cryptodome 包应已移出（重复副本）
    ok('冗余 Cryptodome 副本已移除',
       !fs.existsSync(path.join(ROOT, 'py', 'libs', 'Cryptodome')));
}

// ============================================================
console.log('\n=== 坑 3：本地服务管理共用 js/localsvc.js ===');
{
    const lp = path.join(JS, 'localsvc.js');
    ok('localsvc.js 存在', fs.existsSync(lp));
    const idx = read('index.html');
    ok('index.html 已引入 localsvc.js', idx.indexOf('js/localsvc.js') >= 0);

    // 加载顺序：localsvc 必须在三个使用方之前
    const order = ['js/localsvc.js', 'js/music.js', 'js/listen.js', 'js/video.js']
        .map(function (s) { return idx.indexOf(s); });
    ok('localsvc 先于 music/bgm 加载', (function () {
    var i1 = idx.indexOf('js/localsvc.js'), i2 = idx.indexOf('js/music.js'), i3 = idx.indexOf('js/listen.js');
    return i1 >= 0 && i2 > i1 && i3 > i1;
})());

    // 三个板块应委托到共享模块
    ['music.js', 'video.js'].forEach(function (f) {
        const s = fs.readFileSync(path.join(JS, f), 'utf8');
        ok(f + ' 调用 __vhLocalSvc.create', /__vhLocalSvc\.create\(/.test(s));
        ok(f + ' api 委托 svc.api', /return svc\.api\(/.test(s));
        ok(f + ' ensureServer 委托', /return svc\.ensureServer\(/.test(s));
        // 不应再各自实现探活重试（旧实现里有 spawnXxx() + setTimeout 的固定组合）
        ok(f + ' 不再各自实现探活重试',
           !/return api\('\/health'\)\.then/.test(s));
    });

    const lv = fs.readFileSync(lp, 'utf8');
    ok('localsvc 导出 findNode 与 create',
       /window\.__vhLocalSvc\s*=\s*\{\s*findNode:\s*findNode,\s*create:\s*create/.test(lv));
    ok('localsvc 支持 healthTimeout 单独配置', /healthTimeout/.test(lv));
    ok('localsvc 支持 emptyAsObject 配置', /emptyAsObject/.test(lv));
    ok('localsvc 支持自定义错误文案', /errorStatusMessage/.test(lv) && /errorNetMessage/.test(lv));
}

// ============================================================
console.log('\n=== 附加：更新弹窗 kind 兼容 ===');
{
    const up = read('js/updater.js');
    // 与 changelog 里的 kind 约定保持一致：两种写法都要有标签与配色
    ['feat', 'fix', 'impr', 'impro', 'note', 'chore'].forEach(function (k) {
        ok('KIND_LABEL 含 ' + k, new RegExp("KIND_LABEL = [^}]*\\b" + k + ": '[^']+'").test(up));
        ok('KIND_COLOR 含 ' + k, new RegExp("KIND_COLOR = [^}]*\\b" + k + ": '#[a-f0-9]{6}'").test(up));
    });
}

// ============================================================
console.log('\n=== 坑 4：关键链路失败落盘 ===');
{
    const el = read('js/errorlog.js');
    ok('errorlog 提供 bindUI', /bindUI:\s*function/.test(el));
    ok('bindUI 只在 err/warn 落盘', /errLevels\.indexOf/.test(el) && /warnLevels\.indexOf/.test(el));

    // 各关键板块应把失败写入 __vhLog
    const targets = [
        ['export.js', /__vhLog\.err\('\[export\]/, '导出'],
        ['video.js', /__vhLog\.err\('\[video\]/, '视频下载'],
        ['enhance.js', /__vhLog\.err\('\[enhance\]/, '超分/去字幕'],
        ['media.js', /__vhLog\.err\('\[media\]/, '素材导入'],
        ['listen.js', /__vhLog\.err\('\[listen\]/, '听歌识曲']
    ];
    targets.forEach(function (t) {
        const s = fs.readFileSync(path.join(JS, t[0]), 'utf8');
        ok(t[2] + ' 失败落盘', t[1].test(s));
    });
}

// ============================================================
console.log('\n=== 听歌识曲 · 独立面板 ===');
{
    const idx=read('index.html'),css=read('css/atelier.css');
    const listen=read('js/listen.js');
    ok('工作台保留原快捷入口',idx.includes('data-tab="bgm">听歌识曲')&&idx.includes('js/listen.js'));
    ok('不加载追剧和客户端',!/myhongguo|bgm-online|drama-player|bgmV"|js\/bgm\.js/i.test(idx));
    ok('不再启动短剧服务',!read('js/main.js').includes('__bgmEnsure'));
    ok('离开面板终止采集',listen.includes('vh:panelchange')&&listen.includes('proc.kill()'));
    ok('不保存原始录音',!listen.includes('writeFile')&&!read('py/listen_system.py').includes('wave.open'));
    ok('新界面无剧集控件',!css.includes('.bgm-player'));
    console.log('\n=== 坑 8：导出 AME 队列通道（不占用 PR 渲染）===');
    var expjs = read('js/export.js');
    var hostjsx = read('jsx/host.jsx');
    ok('AME 队列通道存在', /exportSequencesViaAme/.test(expjs));
    ok('逐版本「静音→入队」', /meEnqueueAME\([\s\S]{0,180}guard/.test(expjs) && /meGuardDelivery[\s\S]*?tracks\[i\]\.setMute\(next\)[\s\S]*?submit\(outputPath/.test(hostjsx));
    ok('全部入队后才开渲', /await exportOneSequence[\s\S]{0,1400}meStartBatch/.test(expjs));
    ok('AME 流程不调用 meExport', !/exportSequencesViaAme[\s\S]{0,2000}meExport\(/.test(expjs));
    ok('入队后恢复音轨', /finally\s*\{[\s\S]{0,300}setMute\(previous\[slot\]\)/.test(hostjsx) && !/meUnmuteAll\(/.test(expjs));
    ok('宿主 encodeSequence 只入队', /encodeSequence\([^;]*(,\s*1|REMOVE_AFTER)\s*,\s*false\)/.test(hostjsx));
    ok('宿主有 meStartBatch', /function meStartBatch/.test(hostjsx));
    ok('宿主有 meLaunchEncoder', /function meLaunchEncoder/.test(hostjsx));
    ok('AME 事件经 CSXSEvent 派发', /new CSXSEvent\(\)/.test(hostjsx) && /com\.vh\.ameJob/.test(hostjsx));
    ok('面板监听 AME 事件', /addEventListener\('com\.vh\.ameJob'/.test(expjs));
    ok('AME 完成有文件兜底', /waitAmeJob/.test(expjs) && /'file'/.test(expjs));
    ok('渲染通道可切换', /id="rnd-ame"/.test(idx) && /id="rnd-pr"/.test(idx));
    ok('通道选择持久化', /vh_export_channel/.test(expjs));
    ok('PR 直渲仍保留', /meExport\(/.test(expjs) && /exportAsMediaDirect/.test(hostjsx));
    ok('CSS 有通道选择器', /\.rnd-opt\s*\{/.test(css));
    ok('默认走 AME', /localStorage\.getItem\(CH_KEY\) === 'pr' \? 'pr' : 'ame'/.test(expjs));
    ok('默认勾选 ame 单选', /id="rnd-ame"[^>]*checked/.test(idx));
    ok('ME 完成后保留历史', /REMOVE_AFTER = 0/.test(hostjsx) && /wa, REMOVE_AFTER, false/.test(hostjsx));
    ok('进度有心跳（已用时间自走）', /startProgTicker/.test(expjs) && /stopProgTicker/.test(expjs));
    ok('入队阶段不虚占进度', /var ENQ_END = 5;/.test(expjs) && /var RND_END = 99;/.test(expjs));
    ok('剩余时间按任务均速估算', /function estRemain/.test(expjs));
    ok('进度量纲自适应', /raw > 0 && raw <= 1\) \? raw \* 100 : raw/.test(expjs));

    console.log('\n=== 坑 9：素材浏览「我的电脑」盘符可展开 ===');
    var mjs = read('js/media.js');
    ok('盘符支持展开子目录', /ensureChildren\(node\)\.forEach\(walk\)/.test(mjs));
    ok('盘符树按 expandedSet 展开', /if \(expandedSet\[abs\]\)/.test(mjs));
    ok('盘符点击展开并刷右栏', /expandedSet\[abs\] = true;[\s\S]{0,240}renderFilePanel\(abs\)/.test(mjs));
    ok('盘符卷标有缓存', /_driveLabelsCache/.test(mjs));
    ok('卷标缓存命中不重跑', /if \(_driveLabelsCache\) \{ applyDriveLabels\(rows\); return; \}/.test(mjs));
    ok('卷标并发去重', /_driveLabelsPending/.test(mjs));
    ok('ensureChildren 支持 COMPUTER', /node\.abs === 'COMPUTER'/.test(mjs));

    console.log('\n=== 识曲与音乐库 ===');
    var musSel = read('js/music.js');
    ok('默认使用音乐库目录',listen.includes("localStorage.getItem('mllibDir')"));
    ok('允许临时改存其他目录',listen.includes('showOpenDialog')&&listen.includes('vh.listen.dir'));
    ok('选择器已抽出公用', /function pickDirDialog/.test(musSel) && /window\.__vhPickDir = pickDirDialog/.test(musSel));
    ok('音乐库原行为保留', /function chooseDlDir\(cb\) \{\s*pickDirDialog/.test(musSel));
    ok('下载完成后支持 CEP 拖入时间线',listen.includes('com.adobe.cep.dnd.file.0'));
    ok('禁止覆盖音乐文件',read('js/listen-file.js').includes('COPYFILE_EXCL'));
    console.log('\n=== 坑 11：含 iframe 面板切走不黑屏 ===');
    var mjs2 = read('js/main.js');
    ok('有 IFRAME_PANELS 名单', /IFRAME_PANELS/.test(mjs2));
    ok('名单含审片/超分/反馈/管理台', /shenpian: 1[\s\S]{0,90}upscale: 1[\s\S]{0,90}feedback: 1[\s\S]{0,90}admin: 1/.test(mjs2));
    ok('bgm 不在名单（识曲页无需 iframe）', !/IFRAME_PANELS = \{[^}]*bgm/.test(mjs2));
    ok('iframe 面板切走保留布局', /IFRAME_PANELS\[key\][\s\S]{0,320}visibility = 'hidden'/.test(mjs2));
    ok('iframe 面板切走移出可视区', /left = '-99999px'/.test(mjs2));
    ok('普通面板仍 display:none', /display = 'none';/.test(mjs2) && /at-pane-hidden/.test(mjs2));
    ok('普通面板分支存在（无 iframe）', /el\.style\.display = 'none';/.test(mjs2));
    ok('切回时清隐藏态', /classList\.remove\('at-pane-hidden'\)/.test(mjs2));
    ok('切回后触发重排', /at-pane-hidden[\s\S]{0,900}dispatchEvent\(new Event\('resize'\)\)/.test(mjs2));
    ok('CSS 有 at-pane-hidden', /\.tab-panel\.at-pane-hidden/.test(css));

    console.log('\n=== 坑 12：影视板块已移除===');
    var mj = read('js/main.js');
    var idx2 = read('index.html');
    ok('index.html 无影视面板 DOM', !/id="panel-movie"/.test(idx2));
    ok('index.html 无影视组按钮', !/data-group="movie"/.test(idx2));
    ok('index.html 无影视子tab', !/data-tab="movie"/.test(idx2));
    ok('index.html 无直播子tab', !/data-tab="mvlive"/.test(idx2));
    ok('index.html 不再引入 hls.js', !/hls\.light\.min\.js/.test(idx2));
    ok('index.html 不再引入 movie.js', !/js\/movie\.js/.test(idx2));
    ok('main.js 未注册影视面板', !/panel-movie/.test(mj));
    ok('main.js 未注册直播面板', !/panel-mvlive/.test(mj));
    ok('main.js 无影视分组', !/members:\s*\['movie'/.test(mj));
    ok('CSS 无影视样式', !/\.mv-card\s*\{/.test(css) && !/\.mv-catbar\s*\{/.test(css));
    ok('js/movie.js 已移除', !fs.existsSync(path.join(ROOT, 'js/movie.js')));
    ok('js/movie-sites.js 已移除', !fs.existsSync(path.join(ROOT, 'js/movie-sites.js')));
    ok('js/movie-live.js 已移除', !fs.existsSync(path.join(ROOT, 'js/movie-live.js')));
    ok('js/movie-tvbox.js 已移除', !fs.existsSync(path.join(ROOT, 'js/movie-tvbox.js')));
}

console.log('\n=== 坑 14：语音克隆三模式 + 音色库 ==='); {
    var cjs = read('js/clone.js');
    var cidx = read('index.html');
    var ccss = read('css/atelier.css');
    var ccli = read('py/cosyvoice_cli.py');
    // 三模式
    ok('有模式切换行', /id="modeRow"/.test(cidx));
    ok('三个模式按钮', (cidx.match(/class="vc-mode/g) || []).length >= 3);
    ok('JS 有模式状态机', /var mode = 'clone'/.test(cjs) && /function setMode/.test(cjs));
    ok('JS 传递 mode 给 CLI', /mode: mode,/.test(cjs));
    ok('cross 模式不传 ref_text', /mode === 'cross'\) \? '' : refText/.test(cjs));
    ok('指令输入框存在', /id="instructText"/.test(cidx));
    ok('指令常用词条', /id="instructChips"/.test(cidx) && /\.vc-chip/.test(ccss));
    ok('instruct 模式才显指令框', /instructWrap\.style\.display = \(mode === 'instruct'\)/.test(cjs));
    ok('cross 模式有提示块', /id="crossWrap"/.test(cidx));
    // 音色库
    ok('音色库下拉存在', /id="voiceLibSel"/.test(cidx));
    ok('保存/使用/删除按钮', /id="btnSaveVoice"/.test(cidx) && /id="btnUseVoice"/.test(cidx) && /id="btnDelVoice"/.test(cidx));
    ok('音色库存 localStorage', /vh_clone_voices/.test(cjs));
    ok('音色文件落到 collect/voices', /'collect', 'voices'/.test(cjs));
    ok('有保存/载入/删除实现', /function saveCurrentVoice/.test(cjs) && /function useVoice/.test(cjs) && /function delVoice/.test(cjs));
    ok('按钮可用性按模式算', /function updateCloneEnabled/.test(cjs));
    // CLI
    ok('CLI 支持三模式常量', /MODES = \('clone', 'instruct', 'cross'\)/.test(ccli));
    ok('CLI 有 instruct 分支', /inference_instruct2/.test(ccli));
    ok('CLI 有 cross 分支', /inference_cross_lingual/.test(ccli));
    ok('CLI 有 clone 分支', /inference_zero_shot/.test(ccli));
    // 关键：不使用 spk_id（实测会污染缓存 / 让 instruct 忽略指令）
    var cliCalls = ccli.split('\n').filter(function (l) { return /inference_/.test(l) && l.indexOf('#') !== 0 && l.indexOf('*') < 0; });
    ok('CLI 调用不传 zero_shot_spk_id', cliCalls.length > 0 && cliCalls.every(function (l) { return l.indexOf('zero_shot_spk_id') < 0; }), cliCalls.join(' | '));
    // 关键：指令必须包成官方格式，否则指令会被念出来
    ok('CLI 有官方指令前缀常量', /SYS_PREFIX\s*=\s*'You are a helpful assistant\.\s*'/.test(ccli));
    ok('CLI 有 endofprompt 标记', /EO_PROMPT\s*=\s*'<\|endofprompt\|>'/.test(ccli));
    ok('instruct 拼接前缀+标记', /SYS_PREFIX \+ instruct_text \+ EO_PROMPT/.test(ccli));
    ok('cross 拼接前缀+标记', /SYS_PREFIX \+ EO_PROMPT \+ tts_text/.test(ccli));
    ok('CSS 有模式按钮样式', /\.vc-mode\s*\{/.test(ccss) && /\.vc-mode\.active/.test(ccss));
}

// ============================================================
console.log('\n=== 坑 15：语音克隆结果行（波形/试听/拖拽/导入/插入）==='); {
    var rjs = read('js/clone.js');
    var ridx = read('index.html');
    var rcss = read('css/atelier.css');
    ok('有结果列表容器', /id="vcResultList"/.test(ridx));
    ok('结果列表复用 sep-res 外观', /class="sep-res-list"/.test(ridx));
    ok('行可拖拽', /row\.setAttribute\('draggable', 'true'\)/.test(rjs));
    ok('拖拽用 CEP DnD 协议', /com\.adobe\.cep\.dnd\.file\.0/.test(rjs));
    ok('试听按钮存在', /sep-res-play/.test(rjs) && /toggleVcPlay/.test(rjs));
    ok('波形用 wavesurfer', /WaveSurfer\.create/.test(rjs));
    ok('试听走 Blob 不用 file://', /vcReadAsBlob/.test(rjs) && /loadBlob/.test(rjs));
    ok('波形容器 sep-res-wave', /sep-res-wave/.test(rjs));
    ok('双击导入素材箱', /addEventListener\('dblclick'/.test(rjs));
    ok('生成后入列', /vcResults\.unshift/.test(rjs));
    ok('结果上限 30 条', /vcResults\.length > 30/.test(rjs));
    // 重构：不再有旧播放器元素
    ok('已移除旧试听按钮', !/id="btnPlay"/.test(ridx));
    ok('已移除旧 seekBar', !/id="seekBar"/.test(ridx));
    ok('无旧的 playerPanel 可见面板', /id="playerPanel" style="display:none;"/.test(ridx));
    ok('无 bindPlayerEvents', !/bindPlayerEvents/.test(rjs));
    ok('无 el.btnPlay 死引用', !/el\.btnPlay/.test(rjs));
    ok('无 el.btnImport 死引用', !/el\.btnImport\b/.test(rjs));
    // 重构：折叠区降低噪声
    ok('有折叠区 vc-fold', /class="vc-fold"/.test(ridx));
    ok('有分隔线 vc-sep', /class="vc-sep"/.test(ridx));
    ok('CSS 有 vc-fold 样式', /\.vc-fold/.test(rcss));
    ok('CSS 有 vc-sep 样式', /\.vc-sep/.test(rcss));
    ok('CSS 结果行兼容克隆面板', /:is\(#panel-sep, #panel-clone\) \.sep-res-/.test(rcss));
}

// ============================================================
console.log('\n=== 附加：改动文件语法自检 ===');{
    const files = ['js/localsvc.js', 'js/errorlog.js', 'js/export.js', 'js/video.js',
                   'js/music.js', 'js/listen.js', 'js/listen-match.js', 'js/listen-file.js', 'js/enhance.js', 'js/media.js', 'js/updater.js',
                   'js/progress.js', 'js/clone.js', 'js/audiocpp.js', 'js/audiocpp-create.js'];
    files.forEach(function (f) {
        let err = null;
        try { new Function(read(f)); } catch (e) { err = e.message; }
        ok(f + ' 语法可解析', !err, err || '');
    });
}

console.log('\n----------------------------------------');
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail === 0 ? 0 : 1);
