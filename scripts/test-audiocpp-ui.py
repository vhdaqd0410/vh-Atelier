# -*- coding: utf-8 -*-
"""音频工坊面板冒烟测试（真实渲染）：折叠模型库 + 拆声音三轨入口存在且无 JS 报错

在插件目录下运行：python scripts/test-audiocpp-ui.py
"""
import json, os, re, subprocess, sys, tempfile, shutil
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

_HERE = os.path.dirname(os.path.abspath(__file__))
D = os.path.dirname(_HERE) if os.path.basename(_HERE).lower() == 'scripts' else _HERE
assert os.path.isfile(os.path.join(D, 'index.html')), '插件目录不对: ' + D

CHROME = [r'C:\Program Files\Google\Chrome\Application\chrome.exe',
          r'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
          r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe']
chrome = next((c for c in CHROME if os.path.exists(c)), None)
if not chrome:
    print('未找到 Chrome/Edge，跳过（退出码 0）')
    sys.exit(0)

js = open(os.path.join(D, 'js', 'audiocpp.js'), encoding='utf-8').read()
css = 'file:///' + os.path.join(D, 'css', 'atelier.css').replace('\\', '/')

STUB = r"""
<script>
window.__errs = [];
window.onerror = function(m, s, l, c, e) { window.__errs.push(String(m)); };
var FS = {
  existsSync: function () { return false; },
  readdirSync: function () { return []; },
  readFileSync: function () { return '{}'; },
  mkdirSync: function () {}, writeFileSync: function () {},
  createWriteStream: function () { return { on: function () {}, close: function () {} }; },
  openSync: function () { return 1; }
};
var CP = {
  exec: function () {}, execFile: function () { return { stderr: { on: function () {} } }; },
  spawn: function () { return { unref: function () {} }; }
};
window.require = function (n) {
  if (n === 'fs') return FS;
  if (n === 'child_process') return CP;
  if (n === 'path') return { join: function () { return Array.prototype.join.call(arguments, '/'); }, dirname: function (p) { return String(p).replace(/[\\/][^\\/]*$/, ''); }, sep: '\\' };
  if (n === 'os') return { tmpdir: function () { return 'C:/Temp'; } };
  if (n === 'http') return { request: function () { return { on: function () {}, setTimeout: function () {}, write: function () {}, end: function () {}, destroy: function () {} }; } };
  if (n === 'https') return { get: function () { return { on: function () {} }; } };
  return {};
};
window.CSInterface = function () {
  this.getSystemPath = function () { return 'C:/ext'; };
  this.evalScript = function () {};
};
window.SystemPath = { EXTENSION: 'EXTENSION' };
window.localStorage = { getItem: function () { return null; }, setItem: function () {} };
window.vhWave = { mount: function () { return {}; } };
</script>
"""

TPL = r'''<!DOCTYPE html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="__CSS__">
<style>html,body{margin:0;background:#0f1115;color:#e8ecf4;font:12px/1.6 "Microsoft YaHei",sans-serif}
#panel-audiocpp{width:460px;height:900px;overflow:auto;padding:14px;box-sizing:border-box}</style>
__STUB__
</head><body><div id="panel-audiocpp"></div>
<script>__JS__</script>
<script>
window.addEventListener('load', function () {
  setTimeout(function () {
    try { if (window.__acOnShow) window.__acOnShow(); } catch (e) { window.__errs.push('show:' + e.message); }
    setTimeout(function () {
      var root = document.getElementById('panel-audiocpp');
      var txt = (root.textContent || '');
      var folds = Array.prototype.map.call(root.querySelectorAll('details'), function (d) {
        return { t: (d.querySelector('summary') || {}).textContent || '', open: d.open };
      });
      var out = { errs: window.__errs, len: txt.length, folds: folds,
                  hasSep: txt.indexOf('拆声音') >= 0,
                  hasGen: txt.indexOf('生成（TTS') >= 0, hasCatalog: txt.indexOf('模型库') >= 0,
                  hasSfx: txt.indexOf('生成音效') >= 0,
                  hasMusic: txt.indexOf('生成音乐') >= 0,
                  cards: root.querySelectorAll('div').length };
      var pre = document.createElement('pre'); pre.id = '__probe';
      pre.textContent = JSON.stringify(out); document.body.appendChild(pre);
    }, 400);
  }, 300);
});
</script></body></html>'''

html = TPL.replace('__CSS__', css).replace('__STUB__', STUB).replace('__JS__', js)
tmp = tempfile.mkdtemp(prefix='vh_ac_')
f = os.path.join(tmp, 't.html')
open(f, 'w', encoding='utf-8').write(html)
r = subprocess.run([chrome, '--headless=new', '--disable-gpu', '--no-sandbox',
                    '--virtual-time-budget=4000', '--dump-dom', 'file:///' + f.replace('\\', '/')],
                   capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=120)
shutil.rmtree(tmp, ignore_errors=True)

m = re.search(r'<pre id="__probe">([\s\S]*?)</pre>', r.stdout or '')
if not m:
    print('[FAIL] 面板没有渲染出探针（可能启动就抛错）')
    print((r.stdout or '')[:600])
    sys.exit(1)

d = json.loads(m.group(1))
fails = []
if d['errs']:
    fails.append('JS 报错: ' + '; '.join(d['errs'][:3]))
if not d['hasSep']:
    fails.append('缺少「拆声音」区块')
if not d['hasGen']:
    fails.append('缺少「生成（TTS / 克隆）」区块')
if not d.get('hasSfx'):
    fails.append('缺少「生成音效」区块')
if not d.get('hasMusic'):
    fails.append('缺少「生成音乐」区块')
if not d['hasCatalog']:
    fails.append('缺少「模型库」')
for need in ('模型库', '运行日志'):
    hit = [x for x in d['folds'] if need in x['t']]
    if not hit:
        fails.append('「%s」没做成折叠' % need)
    elif hit[0]['open']:
        fails.append('「%s」默认展开（应默认收起）' % need)
print('折叠区:', json.dumps(d['folds'], ensure_ascii=False))
print('面板节点数:', d['cards'], '文本长度:', d['len'])
if fails:
    print('[FAIL] ' + ' | '.join(fails))
    sys.exit(1)
print('[OK] 音频工坊面板渲染正常：拆声音 + 生成 + 折叠模型库/日志')
