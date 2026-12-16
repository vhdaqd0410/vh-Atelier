# -*- coding: utf-8 -*-
"""创造声音模块测试：声场参数映射（纯函数）+ 面板渲染（大羽分类/场景/配方）

运行：python scripts/test-audiocpp-create.py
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
    print('未找到 Chrome/Edge，跳过'); sys.exit(0)

js = open(os.path.join(D, 'js', 'audiocpp-create.js'), encoding='utf-8').read()

FILES = ["wind-soft.wav", "wind-gust.wav", "wind-storm.wav", "city-air.wav", "city-people.wav", "city-traffic.wav",
         "rain-1.wav", "rain-2.wav", "windowrain-1.wav", "forest-1.wav", "forest-2.wav", "night-1.wav", "night-2.wav",
         "sea-1.wav", "sea-2.wav", "river-1.wav", "river-2.wav", "fire-1.wav", "fire-2.wav",
         "carpass-1.wav", "motopass-1.wav", "wetpass-1.wav", "concrete-1.wav", "gravel-1.wav", "sand15-1.wav",
         "cotton-1.wav", "leather-1.wav", "nylon-1.wav", "door-1.wav", "knock-1.wav", "keys-1.wav",
         "glass-1.wav", "clink-1.wav", "cafe-1.wav", "mouse-1.wav", "mouse-2.wav", "camera-1.wav", "camera-2.wav",
         "camera-3.wav", "waterpour-1.wav", "bell-1.wav", "bell-2.wav", "ice-1.wav", "whoosh-1.wav", "whoosh-2.wav",
         "whoosh-3.wav", "wood15-1.wav", "wood15-2.wav", "wood15-3.wav"]

STUB = r"""
<script>
window.__errs = [];
window.onerror = function(m){ window.__errs.push(String(m)); };
var FILES = __FILES__;
var FS = {
  readdirSync: function (p) {
    if (String(p).indexOf('sound-design') >= 0) return FILES.slice();
    return ['sound-design-test'];
  },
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
  if (n === 'os') return {};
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
      out.near = m(0.05, 0.5, 'base'); out.far = m(0.95, 0.5, 'base');
      out.weak = m(0.5, 0.0, 'base'); out.strong = m(0.5, 1.0, 'base');
      out.detailWeak = m(0.5, 0.0, 'detail'); out.detailStrong = m(0.5, 1.0, 'detail');
      window.__acCreate.mount(document.getElementById('host'), { outDir: 'C:/ext/collect/audiocpp/creations', log: function(){}, insert: function(){} });
      var host = document.getElementById('host');
      out.text = host.textContent.slice(0, 600);
      out.pad = !!host.querySelector('div[style*="crosshair"]');
      out.buttons = host.querySelectorAll('button').length;
      // 模拟在声场上按下并拖动，验证「拖动即实时试听」
      var pad = host.querySelector('div[style*="crosshair"]');
      var r = pad.getBoundingClientRect();
      function fire(type, x, y) {
        var ev = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
        (type === 'mousedown' ? pad : window).dispatchEvent(ev);
      }
      fire('mousedown', r.left + r.width * 0.3, r.top + r.height * 0.7);
      fire('mousemove', r.left + r.width * 0.75, r.top + r.height * 0.25);
      fire('mouseup', r.left + r.width * 0.75, r.top + r.height * 0.25);
      // 点「雨天」场景，验证素材能解析出来（不是空）
      var nodes = host.querySelectorAll('div');
      var rain = Array.prototype.filter.call(nodes, function (d) { return d.textContent === '雨天'; })[0];
      if (rain) rain.click();
      out.afterRain = host.textContent.indexOf('rain-1.wav') >= 0;
      out.emptyLayer = host.textContent.indexOf('（无）') >= 0;
      // 切到「车辆」，验证二维轴文案跟着变
      var car = Array.prototype.filter.call(host.querySelectorAll('button'), function (b) { return b.textContent === '车辆'; })[0];
      if (car) car.click();
      out.carAxis = host.textContent.indexOf('疾驰') >= 0;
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
                    '--allow-file-access-from-files', '--virtual-time-budget=4000', '--dump-dom',
                    'file:///' + f.replace('\\', '/')],
                   capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=120)
shutil.rmtree(tmp, ignore_errors=True)
m = re.search(r'<pre id="__probe">([\s\S]*?)</pre>', r.stdout or '')
if not m:
    print('[FAIL] 无探针输出'); print((r.stdout or '')[:500]); sys.exit(1)
d = json.loads(m.group(1))
fails = []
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
txt = d.get('text') or ''
if not d.get('liveText'): fails.append('拖动后没有进入实时试听状态')
if not d.get('afterRain'): fails.append('雨天场景没解析到素材（rain-1.wav 未出现）')
if d.get('emptyLayer'): fails.append('有声音层显示「（无）」')
if not d.get('carAxis'): fails.append('切到「车辆」后二维轴文案没变（应为疾驰/缓行）')
for need in ('环境音', '风与气流', '雨天', '篝火燃烧', '主体', '细节', '氛围'):
    if need not in txt: fails.append('缺少「%s」' % need)
print('near/far cutoff:', round(near.get('cutoff') or 0), round(far.get('cutoff') or 0))
if fails:
    print('[FAIL] ' + ' | '.join(fails)); sys.exit(1)
print('[OK] 创造声音：大羽分类/场景 + 声场映射 + 三层配方 均正常')
