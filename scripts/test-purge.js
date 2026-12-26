/* 用真实文件系统验证清理逻辑：只删本功能的目录，不碰其他文件 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert').strict;

const ROOT = path.resolve(__dirname, '..');
const code = fs.readFileSync(path.join(ROOT, 'js', 'tmp-clean.js'), 'utf8');
const TMP_PREFIX = 'vh_cx_';
const temp = fs.realpathSync(os.tmpdir());
const sandbox = fs.mkdtempSync(path.join(temp, 'vh-test-purge-'));

// 运行真实模块。即使临时目录解析逻辑改动，也禁止读写沙箱外的路径。
const guardedFs = {};
const violations = [];
for (const method of ['existsSync', 'readdirSync', 'statSync', 'lstatSync', 'unlinkSync', 'rmdirSync']) {
  guardedFs[method] = p => {
    const resolved = path.resolve(p);
    if (resolved !== sandbox && !resolved.startsWith(sandbox + path.sep)) {
      violations.push(p);
      throw new Error('访问测试目录外的路径 ' + p);
    }
    return fs[method](resolved);
  };
}

function testPurge() {
  const window = {};
  const modules = { fs: guardedFs, path, os: { tmpdir: () => sandbox } };
  new Function('window', 'require', code)(window, name => modules[name]);
  const api = window.__vhTmp;
  assert.ok(api, 'tmp-clean.js 未导出 window.__vhTmp');

  const d1 = path.join(sandbox, 'vh_cx_111');
  const d2 = path.join(sandbox, 'vh_cx_222');
  fs.mkdirSync(path.join(d1, '子目录'), { recursive: true });
  fs.mkdirSync(d2);
  fs.writeFileSync(path.join(d1, 'a.xml'), 'x'.repeat(1000));
  fs.writeFileSync(path.join(d1, '子目录', 'FCP 转换结果.txt'), 'y'.repeat(500));
  fs.writeFileSync(path.join(d2, 'b.xml'), 'z'.repeat(2000));

  // 其他命名空间或类型不符的同前缀条目都要保持原样。
  const keep = ['someone_else/keep.txt', 'vh_cx_file.txt', 'vh_link_dir/keep.txt', 'vh_link_1.srt',
    'ws_subtitle_backup/keep.txt', 'vc_clone_backup/keep.txt', 'vc_clone/clone_1.wav'];
  for (const name of keep) {
    const p = path.join(sandbox, name);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, name);
  }
  // 目录联接与目标都在测试目录中。顶层和子目录里的联接都不应跟随。
  const link = path.join(sandbox, 'vh_cx_link');
  const parent = path.join(sandbox, '嵌套联接');
  fs.mkdirSync(parent);
  for (const p of [link, path.join(parent, 'link')]) {
    fs.symlinkSync(path.join(sandbox, 'someone_else'), p, process.platform === 'win32' ? 'junction' : 'dir');
  }
  assert.equal(api.rmTree(parent), 0);

  // 读取序列后的即时清理用 rmTree；另两个残留目录交给定向 purge。
  const immediate = path.join(sandbox, 'vh_cx_333');
  fs.mkdirSync(immediate);
  fs.writeFileSync(path.join(immediate, 'c.xml'), 'demo');
  assert.equal(api.rmTree(immediate), 1);
  assert.equal(fs.existsSync(immediate), false);
  assert.equal(api.rmTree(immediate), 0);

  const before = api.scan();
  const cx = before.groups.find(g => g.prefix === TMP_PREFIX);
  assert.ok(cx, '未识别调色 XML 临时目录');
  assert.deepEqual(cx.items.map(i => i.name).sort(), ['vh_cx_111', 'vh_cx_222']);
  assert.deepEqual([cx.count, cx.files, cx.bytes], [2, 3, 3500]);
  assert.deepEqual(before.groups.flatMap(g => g.items.map(i => i.name)).sort(),
    ['vh_cx_111', 'vh_cx_222', 'vh_link_1.srt']);
  console.log('✓ 即时清理与定向清理前统计，2 个目录 / 3 个文件 / 3500 字节');

  const removed = api.purge([TMP_PREFIX]);
  assert.deepEqual([removed.dirs, removed.files, removed.bytes], [2, 3, 3500]);
  assert.deepEqual(removed.groups.map(g => g.prefix), [TMP_PREFIX]);
  assert.equal(fs.existsSync(d1), false);
  assert.equal(fs.existsSync(d2), false);
  const after = api.scan();
  assert.deepEqual(after.groups.map(g => g.prefix), ['vh_link_']);
  assert.deepEqual(after.total, { n: 1, bytes: Buffer.byteLength('vh_link_1.srt') });
  assert.deepEqual(api.purge([TMP_PREFIX]), { dirs: 0, files: 0, bytes: 0, groups: [] });
  assert.deepEqual(api.purge(['ws_subtitle', 'vc_clone']), { dirs: 0, files: 0, bytes: 0, groups: [] });
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  for (const name of keep) assert.equal(fs.readFileSync(path.join(sandbox, name), 'utf8'), name);
  assert.deepEqual(violations, []);
  console.log('✓ 重复清理无副作用，保留其他命名空间、同前缀不同类型条目与无关文件');
}

try {
  testPurge();
} finally {
  assert.equal(path.dirname(fs.realpathSync(sandbox)), temp);
  assert.match(path.basename(sandbox), /^vh-test-purge-[A-Za-z0-9]{6}$/);
  fs.rmSync(sandbox, { recursive: true, force: true });
}
