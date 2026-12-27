'use strict';
// 本机自用版的入口与安全边界。无显卡的开发机也可以运行。
const fs = require('fs');
const os = require('os');
const vm = require('vm');
const path = require('path');
const assert = require('assert').strict;
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
async function testSequence(rootDir) {
  // 只替换宿主接口，执行面板实际使用的导出桥。
  const view = {};
  const preset = path.join(rootDir, '无字幕.epr');
  const output = path.join(rootDir, '底版.mp4');
  const project = path.join(rootDir, '剪辑.prproj');
  const sequences = [{name:'第一集', uid:'s1'}, {name:'第一集', uid:'s2'}];
  const calls = [];
  function CSInterface() {
    this.evalScript = (script, reply) => {
      calls.push(script);
      if (script === 'meListSequences()') return reply('OK:' + JSON.stringify(sequences));
      if (script.startsWith('meActivateSequence(')) return reply('OK:第一集');
      if (script.startsWith('meExport(')) {
        fs.writeFileSync(output, '源文件');
        return reply('OK:' + output);
      }
      throw Error('本地导出意外调用 ' + script);
    };
  }
  vm.runInNewContext(read('js/enhance.js'), {
    window:view, document:{getElementById:() => null}, CSInterface, require, console, setTimeout
  });
  const render = () => view.AtelierRTXSource.exportVideo('第一集', preset, output, null, project);
  fs.writeFileSync(preset, 'preset');
  try {
    await assert.rejects(render(), /重名/);
    assert.deepEqual(calls, ['meListSequences()']);
    sequences.pop();
    await render();
    assert.equal(calls[2], 'meActivateSequence("第一集",' + JSON.stringify(project) + ',"s1")');
    assert.equal(fs.readFileSync(output, 'utf8'), '源文件');
  } finally {
    fs.unlinkSync(preset);
    if (fs.existsSync(output)) fs.unlinkSync(output);
  }
}

async function check() {
  const html = read('index.html');
  assert.ok(html.includes('id="atTabLocal" aria-pressed="true"'), '默认进入本地超分');
  assert.ok(/id="atCloud"[^>]+hidden/.test(html), '选择云端前不显示云端面板');
  assert.ok(html.includes('id="enService"') && html.includes('id="enMode"'));
  assert.ok(!/id="atLocked"|cloud-access-ui|id="enService"[^>]*data-customer/.test(html));
  assert.ok(html.indexOf('js/rtx-panel.js') > html.indexOf('js/enhance.js'));
  assert.ok(read('js/enhance.js').includes('window.AtelierRTXSource'));
  assert.ok(!/ProClient|mountCloudAccess|https?:|pyEnhance|confirmUpload/.test(read('js/rtx-panel.js')));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vh-rtx-'));
  const output = path.join(tmp, '旧片.mp4');
  const {createRTX} = require('../js/rtx-engine');
  const engine = createRTX({home: tmp, ffmpeg: path.join(tmp, 'ffmpeg.exe')});
  try {
    await testSequence(tmp);
    const input = path.join(tmp, '素材.mp4');
    assert.equal(engine.installed(), false);
    fs.writeFileSync(output, 'original');
    await assert.rejects(engine.run({input, output}), /已存在/);
    assert.equal(fs.readFileSync(output, 'utf8'), 'original');
    await assert.rejects(engine.run({input, output: path.join(tmp, '新片.mp4')}), /安装 RTX/);
    const task = {};
    engine.interrupt(task);
    await assert.rejects(engine.run({input, output, task}), e => task.stop && !e.message.includes('已存在'));
  } finally {
    if (fs.existsSync(output)) fs.unlinkSync(output);
    fs.rmdirSync(tmp);
  }
  console.log('PASS 本地 RTX 与自用云端分离，组件缺失、停止和不覆盖测试通过');
}
check().catch(e => { console.error(e); process.exitCode = 1; });
