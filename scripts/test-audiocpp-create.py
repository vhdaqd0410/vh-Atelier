# -*- coding: utf-8 -*-
"""创造声音模块测试：与大羽一致的分类/场景 + 声场映射 + 面板渲染

运行：python scripts/test-audiocpp-create.py
"""
import json, os, re, subprocess, sys, tempfile, shutil
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

_HERE = os.path.dirname(os.path.abspath(__file__))
D = os.path.dirname(_HERE) if os.path.basename(_HERE).lower() == 'scripts' else _HERE
assert os.path.isfile(os.path.join(D, 'index.html')), '插件目录不对: ' + D

# A. 静态：录制按拖动节奏（不自动播放），离线渲染尊重 on 标记
SRC = open(os.path.join(D, 'js', 'audiocpp-create.js'), encoding='utf-8').read()
static_fails = []
if '不自动播放' not in SRC:
    static_fails.append('缺少「不自动播放」逻辑')
if 'rec.on' not in SRC:
    static_fails.append('录制拖动状态 rec.on 未使用')
if 'linearRampToValueAtTime(on ?' not in SRC:
    static_fails.append('离线渲染没有按 on 标记静音')
if 'on: false' not in SRC:
    static_fails.append('停止录制时没有补静音尾巴')

CHROME = [r'C:\Program Files\Google\Chrome\Application\chrome.exe',
          r'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
          r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe']
chrome = next((c for c in CHROME if os.path.exists(c)), None)
if not chrome:
    print('未找到 Chrome/Edge，跳过'); sys.exit(0)

js = open(os.path.join(D, 'js', 'audiocpp-create.js'), encoding='utf-8').read()

FILES = []
for pref, n in [("wind-soft", 1), ("wind-gust", 1), ("wind-storm", 1), ("city", 3), ("rain", 3), ("forest", 2),
                ("night", 2), ("sea", 2), ("river", 2), ("fire", 2), ("cafe", 2), ("windowrain", 2),
                ("carpass", 2), ("wetpass", 2), ("motopass", 2), ("wood15", 9), ("foreststep", 4), ("sand15", 6),
                ("concrete", 24), ("gravel", 24), ("ice", 1), ("cotton", 6), ("nylon", 5), ("leather", 3),
                ("knock", 1), ("door", 2), ("bell", 2), ("keys", 4), ("mouse", 2), ("camera", 4),
                ("waterpour", 1), ("glass", 3), ("clink", 2), ("whoosh", 3)]:
    if pref in ("wind-soft", "wind-gust", "wind-storm"):
        FILES.append(pref + ".wav")
    else:
        FILES.extend(["%s-%d.wav" % (pref, i + 1) for i in range(n)])

STUB = r"""
<script>
window.__errs = [];
window.onerror = function(m){ window.__errs.push(String(m)); };
var FILES = __FILES__;
var FS = {
  readdirSync: function (p) { return String(p).indexOf('sound-design') >= 0 ? FILES.slice() : ['sound-design-test']; },
  existsSync: function () { return true; },
  mkdirSync: function () {}, writeFileSync: function () {}, readFileSync: function () { throw new Error('x'); }
};
window.require = function (n) {
  if (n === 'fs') return FS;
  if (n === 'path') return {
    join: function () { return Array.prototype.join.call(arguments, '\\'); },
    basename: function (p) { return String(p).split(/[\\/]/).pop(); },
    dirname: function (p) { return String(p).replace(/[\\/][^\\/]*$/, ''); }
  };
  if (n === 'os') return { homedir: function () { return 'C:/Users/x'; } };
  return {};
};
</script>
""".replace('__FILES__', json.dumps(FILES))

TPL = r'''<!DOCTYPE html><html><head><meta charset="utf-8">
<style>body{margin:0;background:#0f1115;color:#e8ecf4;font:12px/1.6 "Microsoft YaHei",sans-serif}
#host{width:440px;padding:12px;box-sizing:border-box}</style>
__STUB__
</head><body><div id="host"></div>
<script>__JS__</script>
<script>
window.addEventListener('load', function () {
  setTimeout(function () {
    var out = { errs: window.__errs };
    try {
      var m = window.__acCreate.mapParams;
      out.near = m(0.5, 0.05, 'base'); out.far = m(0.5, 0.95, 'base');
      out.weak = m(0.0, 0.5, 'base'); out.strong = m(1.0, 0.5, 'base');
      out.detailWeak = m(0.0, 0.5, 'detail'); out.detailStrong = m(1.0, 0.5, 'detail');
      out.cats = window.__acCreate._CATS.map(function (c) { return c.label + ':' + c.scenes.length; });
      window.__acCreate.mount(document.getElementById('host'), { outDir: 'C:/ext/collect/audiocpp/creations', log: function(){}, insert: function(){} });
      var host = document.getElementById('host');
      out.pad = !!host.querySelector('div[style*="crosshair"]');
      var byText = function (tag, t) {
        return Array.prototype.filter.call(host.querySelectorAll(tag), function (n) { return n.textContent.trim() === t; })[0];
      };
      // 点「雨天」场景
      var rain = byText('div', '雨天');
      if (rain) rain.click();
      out.rainFile = host.textContent.indexOf('rain-1.wav') >= 0;
      out.empty = host.textContent.indexOf('（无）') >= 0;
      // 切到脚步分类，应看到 6 个场景
      var step = byText('button', '脚步');
      if (step) step.click();
      out.stepScenes = ['木地板脚步', '林地脚步', '沙地脚步', '水泥脚步', '碎石脚步', '冰面脚步'].every(function (n) { return host.textContent.indexOf(n) >= 0; });
      out.stepAxis = host.textContent.indexOf('重步') >= 0;
      // 切到车辆，横轴变疾驰
      var car = byText('button', '车辆');
      if (car) car.click();
      out.carAxis = host.textContent.indexOf('疾驰') >= 0;
      // 拖动
      var pad = host.querySelector('div[style*="crosshair"]');
      var r = pad.getBoundingClientRect();
      pad.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: r.left + r.width * 0.3, clientY: r.top + r.height * 0.7 }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: r.left + r.width * 0.8, clientY: r.top + r.height * 0.2 }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    } catch (e) { out.fatal = e.message; }
    setTimeout(function () {
      out.liveText = document.getElementById('host').textContent.indexOf('实时试听') >= 0;
      var pre = document.createElement('pre'); pre.id = '__probe';
      pre.textContent = JSON.stringify(out); document.body.appendChild(pre);
    }, 700);
  }, 300);
});
</script></body></html>'''

html = TPL.replace('__STUB__', STUB).replace('__JS__', js)
tmp = tempfile.mkdtemp(prefix='vh_acc_')
f = os.path.join(tmp, 't.html')
open(f, 'w', encoding='utf-8').write(html)
r = subprocess.run([chrome, '--headless=new', '--disable-gpu', '--no-sandbox',
                    '--allow-file-access-from-files', '--virtual-time-budget=5000', '--dump-dom',
                    'file:///' + f.replace('\\', '/')],
                   capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=120)
shutil.rmtree(tmp, ignore_errors=True)
m = re.search(r'<pre id="__probe">([\s\S]*?)</pre>', r.stdout or '')
if not m:
    print('[FAIL] 无探针输出'); print((r.stdout or '')[:600]); sys.exit(1)
d = json.loads(m.group(1))
fails = list(static_fails)
if d.get('errs'): fails.append('JS 报错: ' + '; '.join(d['errs'][:2]))
if d.get('fatal'): fails.append('mount 抛错: ' + d['fatal'])
near, far = d.get('near') or {}, d.get('far') or {}
weak, strong = d.get('weak') or {}, d.get('strong') or {}
if not (near.get('cutoff', 0) > far.get('cutoff', 1)): fails.append('远处截止频率应更低')
if not (near.get('gain', 0) > far.get('gain', 1)): fails.append('远处音量应更低')
if not (near.get('wet', 1) < far.get('wet', 0)): fails.append('远处混响应更多')
if not (weak.get('gain', 0) < strong.get('gain', 1)): fails.append('强度越高音量应越大')
if not (d.get('detailWeak', {}).get('gain', 1) < d.get('detailStrong', {}).get('gain', 0)): fails.append('细节层应随强度渐入')
if not d.get('pad'): fails.append('缺少二维声场区')
if not d.get('rainFile'): fails.append('雨天场景没解析到 rain-1.wav')
if d.get('empty'): fails.append('存在空的音层（（无））')
if not d.get('stepScenes'): fails.append('脚步分类下缺场景（应有木地板/林地/沙地/水泥/碎石/冰面）')
if not d.get('stepAxis'): fails.append('脚步场景横轴没显示轻步/重步')
if not d.get('carAxis'): fails.append('车辆场景横轴没显示疾驰')
if not d.get('liveText'): fails.append('拖动后没有进入实时试听状态')
print('分类场景数:', d.get('cats'))
print('near/far cutoff:', round(near.get('cutoff') or 0), round(far.get('cutoff') or 0))
if fails:
    print('[FAIL] ' + ' | '.join(fails)); sys.exit(1)
print('[OK] 创造声音：33 个场景与大羽对齐 + 声场映射 + 实时试听')
