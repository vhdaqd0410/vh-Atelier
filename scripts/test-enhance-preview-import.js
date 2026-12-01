// 超分面板：结果预览 + 已下载未导入的补导入；字幕语言联动模型
// 一部分是静态接线检查，一部分用真实临时目录验证 findLocalResult 的匹配逻辑。
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  [OK] ' + name); }
  else { fail++; console.log('  [FAIL] ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
}

const enh = fs.readFileSync(path.join(ROOT, 'js', 'enhance.js'), 'utf8');

// ---------- A. 状态机与接线 ----------
ok('已下载未导入的状态被持久化', /q\.status === 'queued' \|\| q\.status === 'downloaded'/.test(enh));
ok('面板重开恢复 dlPath', /dlPath: q\.dlPath \|\| ''/.test(enh) && /status: \(q\.status === 'downloaded'\)/.test(enh));
ok('工程不一致时记成 downloaded 并保留路径', /q\.dlPath = f;/.test(enh) && /q\.status = 'downloaded';/.test(enh));
ok('有「导入到当前工程」按钮', enh.indexOf('导入到当前工程') >= 0);
ok('补导入走 importToBin（不是重新下载）', /async function importQueued\(q\)[\s\S]{0,1200}importToBin\(\[q\.dlPath\]/.test(enh));
ok('补导入成功后清掉记录', /q\.status = 'imported';[\s\S]{0,120}delete q\.dlPath;/.test(enh));
ok('任务行有预览按钮', /playTaskPreview\(t\.ID/.test(enh) && enh.indexOf('▶ 预览') >= 0);
ok('预览优先本地、其次云端', /findLocalResult\(/.test(enh) && /getTaskPlayUrl\(/.test(enh));
ok('py 有 url 子命令（云端直链预览）', /\['login', 'account', 'check', 'upload', 'tasks', 'folders', 'download',/.test(
  fs.readFileSync(path.join(ROOT, 'py', 'enhance_client.py'), 'utf8')) &&
  fs.readFileSync(path.join(ROOT, 'py', 'enhance_client.py'), 'utf8').indexOf("elif args.cmd == 'url':") >= 0);

// 扒歌：红果客户端快捷入口
const idxHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
ok('扒歌面板有「红果客户端」按钮', idxHtml.indexOf('btnBgmOpenApp') >= 0);
const bgm = fs.readFileSync(path.join(ROOT, 'js', 'bgm.js'), 'utf8');
ok('绑定了打开红果的动作', /on\('btnBgmOpenApp', openHongguoApp\)/.test(bgm));
ok('会先找安装目录里的 exe 再启动', /function findHongguoExe/.test(bgm) && /红果免费短剧/.test(bgm));

// 字幕语言联动（A 版没有字幕面板则跳过）
const subPath = path.join(ROOT, 'js', 'subtitle.js');
if (fs.existsSync(subPath)) {
  const sub = fs.readFileSync(subPath, 'utf8');
  ok('中文 → FunASR', /if \(lang === 'zh'\) \{[\s\S]{0,300}el\.selModel\.value = 'funasr-zh'/.test(sub));
  ok('英文/其它 → 回默认 faster-whisper', /else if \(lang === 'auto'\) \{[\s\S]{0,120}fw-medium/.test(sub) || /else \{[\s\S]{0,160}fw-medium/.test(sub));
} else {
  console.log('  [SKIP] 该版本没有 subtitle.js（无字幕识别面板）');
}

// ---------- B. findLocalResult 真实文件匹配 ----------
const s = enh.indexOf('  function findLocalResult(');
const e = enh.indexOf('  function fileUrl(');
if (s < 0 || e <= s) {
  ok('取到 findLocalResult 源码', false);
} else {
  const code = enh.slice(s, e);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vhenh-'));
  const mk = (name, ageMs) => {
    const f = path.join(dir, name);
    fs.writeFileSync(f, 'x');
    const t = new Date(Date.now() - ageMs);
    fs.utimesSync(f, t, t);
    return f;
  };
  const f1 = mk('1_720p_1201-1438-7524.mp4', 5000);
  mk('10_720p_9999-9999-9999.mp4', 0);          // 集 10，不能被当成集 1
  const f1new = mk('1_720p_1201-1500-8888.mp4', 0); // 集 1 的更新一份
  mk('1_erased_x.mp4', 0);                      // 去字幕版

  const ctx = { fs, path, console };
  vm.createContext(ctx);
  vm.runInContext(code + '\n;globalThis.__f=findLocalResult;', ctx);
  const F = ctx.__f;

  ok('按集名匹配且取最新那份', F('1', false, [dir]) === f1new, F('1', false, [dir]));
  ok('不会把集 10 当集 1', F('1', false, [dir]) !== path.join(dir, '10_720p_9999-9999-9999.mp4'));
  ok('去字幕模式用 _erased', /1_erased_x\.mp4$/.test(F('1', true, [dir]) || ''));
  ok('目录不存在不抛错', F('1', false, ['Z:/NO_SUCH_DIR_XYZ']) === '');
  ok('集名为空返回空', F('', false, [dir]) === '');

  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (err) {}
}

// ---------- C. 红果 exe 定位（本机有装才验）----------
const HG_DIR = 'C:\\Users\\Admin\\AppData\\Local\\红果免费短剧';
if (fs.existsSync(HG_DIR)) {
  const s2 = bgm.indexOf('    // ===== 打开本地「红果免费短剧」客户端（备选方案）=====');
  const e2 = bgm.indexOf('    function bind() {', s2);
  if (s2 < 0 || e2 <= s2) {
    ok('取到红果定位源码', false);
  } else {
    const ctx2 = {
      fs, path, console,
      localStorage: { getItem: () => null, setItem: () => {} },
      childProcess: { spawn: () => ({ unref: () => {} }) },
      flash: () => {}
    };
    vm.createContext(ctx2);
    vm.runInContext(bgm.slice(s2, e2) + '\n;globalThis.__hg=findHongguoExe;', ctx2);
    const exe = ctx2.__hg();
    ok('能在安装目录里定位到客户端 exe', !!exe && fs.existsSync(exe), exe);
    ok('不会误选卸载程序', !!exe && !/uninstall/i.test(exe), exe);
  }
} else {
  console.log('  [SKIP] 本机未安装红果客户端，跳过 exe 定位');
}

console.log('\n通过 ' + pass + ' / 失败 ' + fail);
process.exit(fail ? 1 : 0);