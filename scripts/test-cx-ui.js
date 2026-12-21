/* 用最小 DOM stub 跑 flatten-ui.js，验证绑定逻辑无运行时错误 */
const fs = require('fs');
const path = require('path');
const assert = require('assert').strict;

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

// 收集 HTML 里所有 id
const ids = new Set();
for (const m of html.matchAll(/id="([^"]+)"/g)) ids.add(m[1]);

// ---- 极简 DOM stub ----
class El {
  constructor(id) {
    this.id = id; this.value = ''; this.textContent = ''; this.innerHTML = '';
    this.style = {
      setProperty(k, v) { this[k] = v; },
      getPropertyValue(k) { return this[k] || ''; },
    };
    this.children = []; this._ev = {};
    this.classList = { toggle() {}, add() {}, remove() {}, contains() { return false; } };
    this.disabled = false; this.scrollTop = 0; this.scrollHeight = 0; this.clientHeight = 0;
    this.tagName = 'DIV';
  }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener(t, f) { (this._ev[t] = this._ev[t] || []).push(f); }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  setAttribute() {} getAttribute() { return null; }
  fire(t, props) { (this._ev[t] || []).forEach(f => f({ target: this, preventDefault() {}, ...props })); }
}
const store = {};
const layout = new El('cx-layout');
layout.getBoundingClientRect = () => ({ left: 10, width: 400 });
assert.match(html, /id="panel-colorxml"[^>]*>\s*<div class="cx-layout"/);
const document = Object.assign(new El('document'), {
  body: new El('body'),
  readyState: 'complete',
  getElementById(id) { return store[id] || null; },
  createElement(tag) { return new El(tag); },
  createTextNode(t) { const e = new El('#text'); e.textContent = t; return e; },
  querySelector(selector) { return selector === '#panel-colorxml .cx-layout' ? layout : null; },
});
const window = { cep: { fs: {} } };
const localStorage = {
  getItem(k) { return store['_ls_' + k] || null; },
  setItem(k, v) { store['_ls_' + k] = v; },
};
function CSInterface() {
  this.evalScript = (s, cb) => {
    assert.equal(s, 'fcListSequences()');
    cb('OK:' + JSON.stringify({ sequences: [{ name: '51' }, { name: '48 - 简化', active: true }] }));
  };
}

// 只创建 flatten-ui.js 需要的那几个元素（其余保持 null，代码里有判空）
const NEED = ['panel-colorxml', 'cxSeq', 'cxRefreshSeq', 'cxReadSeq', 'cxStatus', 'cxTracks',
  'cxTracksWrap', 'cxSummary', 'cxSummaryRow', 'cxOutDir', 'cxOutBrowse', 'cxOutName',
  'cxGo', 'cxOpenOut', 'cxClearLog', 'cxLog', 'cxLogStat', 'cxDropTrans', 'cxAll', 'cxNone',
  'cxSplit', 'cxPurgeTmp'];
for (const id of NEED) {
  assert.ok(ids.has(id), 'index.html 中未找到 ' + id);
  store[id] = new El(id);
}

// 不向面板提供真实文件系统、系统命令或 CEP。
const fakeRequire = (m) => {
  if (m === 'fs') return { existsSync: () => true, readFileSync: () => '', writeFileSync: () => {}, mkdirSync: () => {} };
  if (m === 'path') return { join: (...a) => a.join('/'), };
  if (m === 'os') return { tmpdir: () => '/tmp' };
  if (m === 'child_process') return { exec: () => {} };
  throw new Error('unexpected require: ' + m);
};

// 提供 window.__vhFlatten
window.__vhFlatten = {
  scan: () => ({ error: 'stub' }),
  flatten: () => ({ ok: false, msg: 'stub' }),
};

async function testBindings() {
  const code = fs.readFileSync(path.join(ROOT, 'js', 'flatten-ui.js'), 'utf8');
  // 在函数作用域里执行，模拟浏览器 IIFE
  new Function('window', 'document', 'localStorage', 'CSInterface', 'require', 'Promise', code)(
    window, document, localStorage, CSInterface, fakeRequire, Promise);
  await Promise.resolve();
  assert.equal(typeof window.__vhColorXmlOnShow, 'function');
  assert.equal(store.cxSeq.value, '48 - 简化', '默认选中 PR 当前序列');
  assert.equal(store.cxRefreshSeq.disabled, false, '加载完成后恢复刷新按钮');

  // 检查具体事件，避免回调绑错或重复绑定也算通过。
  for (const id of ['cxRefreshSeq', 'cxReadSeq', 'cxGo', 'cxOutBrowse', 'cxAll', 'cxNone',
      'cxOpenOut', 'cxClearLog', 'cxPurgeTmp']) {
    assert.equal(typeof store[id].onclick, 'function', id + ' 点击绑定');
  }
  for (const [id, event] of [['cxSeq', 'change'], ['cxOutName', 'input'], ['cxDropTrans', 'change']]) {
    assert.equal((store[id]._ev[event] || []).length, 1, id + ' ' + event);
  }
  const log = store.cxLog.children;
  assert.ok(log.some(line => line.className === 'cx-ln cx-ln-info'), '启动说明');
  assert.ok(log.some(line => line.children.some(c => c.textContent.includes('读取到 2 条序列'))));
  assert.equal(store.cxLogStat.textContent, log.length + ' 条');
  console.log('✓ 调色 XML 面板加载、按钮事件与初始日志');

  assert.equal(layout.style.getPropertyValue('--cx-left-w'), '46%');
  store.cxSplit.fire('mousedown');
  document.fire('mousemove', { clientX: 250 });
  document.fire('mouseup');
  assert.equal(layout.style.getPropertyValue('--cx-left-w'), '60%');
  assert.equal(localStorage.getItem('vh_cx_leftw'), '60');
  store.cxSplit.fire('dblclick');
  assert.equal(layout.style.getPropertyValue('--cx-left-w'), '46%');
  assert.equal(localStorage.getItem('vh_cx_leftw'), '46');
  console.log('✓ 分隔条拖动、记忆和双击复位');

  function choose(name, expected) {
    store.cxSeq.value = name;
    store.cxSeq.fire('change');
    assert.equal(store.cxOutName.value, expected);
  }
  choose('51', '51-调色');
  choose('48 - 简化', '48 - 简化-调色');
  store.cxOutName.value = '我的名字';
  store.cxOutName.fire('input');
  choose('51', '我的名字');
  window.__vhColorXmlOnShow();
  await Promise.resolve();
  assert.equal(store.cxSeq.value, '51', '重载后保留已选序列');
  assert.equal(store.cxOutName.value, '我的名字');
  store.cxOutName.value = '';
  store.cxOutName.fire('input');
  choose('99: /', '99_ _-调色');
  console.log('✓ 文件名自动填充、手动输入保护与重载');
}

testBindings().catch(err => { console.error(err); process.exitCode = 1; });
