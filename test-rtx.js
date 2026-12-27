'use strict';
const assert = require('assert').strict;
const os = require('os');
const path = require('path');
const fs = require('fs');
const { readRange, createService } = require('./js/rtx-service');

async function check() {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.ok(html.includes('id="atTabLocal" aria-pressed="true"'));
  assert.ok(/id="atCloud"[^>]*hidden/.test(html) && html.includes('id="enMode"'));
  assert.ok(!/id="atLocked"|cloud-access-ui/.test(html));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'resolve-rtx-'));
  try {
    const timeline = {
      GetName: () => '第1集',
      GetStartFrame: () => 90000, GetEndFrame: () => 95000,
      GetMarkInOut: () => ({video: { in: 0, out: 119 }}),
      GetSelectedClips: () => [
        {GetStart: () => 90100, GetEnd: () => 90120},
        {GetStart: () => 90010, GetEnd: () => 90025}
      ]
    };
    const marks = await readRange(timeline, 'inout');
    assert.deepEqual([marks.name, marks.startFrame, marks.endFrame], ['第1集', 90000, 90119]);
    const clips = await readRange(timeline, 'selection');
    assert.deepEqual([clips.startFrame, clips.endFrame], [90010, 90119]);
    await assert.rejects(readRange({...timeline, GetMarkInOut: () => ({video:{in:12}})}, 'inout'), /入出点/);
    await assert.rejects(readRange({...timeline, GetSelectedClips: () => []}, 'selection'), /选中/);
    let identity = 'project-1', imports = 0;
    const project = {GetUniqueId: () => identity, GetCurrentTimeline: () => timeline};
    const host = {
      getProject: () => project,
      listTimelines: () => ({timelines: [{name: '第1集'}]}),
      listRenderPresets: () => ['H.264'],
      startExport: async ({items}) => {
        const v = items[0].versions[0];
        assert.equal(v.range.startFrame, 90000);
        assert.equal(v.range.endFrame, 90119);
        assert.equal(v.subtitleMode, 'none');
        fs.writeFileSync(path.join(v.outDir,'test.mp4'), 'source');
        return {results:[{ok:true}]};
      },
      importFilesToPool: async (files, folder) => {
        assert.equal(folder, '本地超分');
        assert.equal(files.length, 1);
        imports++;
        return {count: 1};
      }
    };
    const engine = {
      installed: () => true,
      run: async ({input, output}) => {
        fs.copyFileSync(input, output, fs.constants.COPYFILE_EXCL);
        return {output};
      },
      interrupt: task => { task.stop = true; }
    };
    const api = createService({host, engine, defaultFolder: tmp});
    const source = path.join(tmp, '视频.mp4');
    fs.writeFileSync(source, 'original');
    const args = {source:'file', files:[source], target:'auto'};
    await api.run(args);
    const second = await api.run(args);
    assert.equal(path.basename(second[0]), '视频_RTX_2.mp4');
    assert.equal(fs.readFileSync(source, 'utf8'), 'original');
    const outputs = await api.run({source:'inout', preset:'H.264', target:'720'});
    assert.equal(fs.readFileSync(outputs[0], 'utf8'), 'source');
    assert(!fs.readdirSync(tmp).some(x => x.startsWith('.atelier-')));
    identity = 'project-2';
    await assert.rejects(api.importResults(), /项目|工程/);
    assert.equal(imports, 0);
    identity = 'project-1';
    await api.importResults();
    assert.equal(imports, 1);
    await assert.rejects(api.run({...args, source:'cloud'}), /范围/);
    host.listTimelines = () => ({timelines:[{name:'第1集'},{name:'第1集'}]});
    await assert.rejects(api.run({source:'timeline', preset:'H.264', target:'auto', names:['第1集']}), /重名/);
    console.log('PASS 本地超分、帧区间、项目保护、独立临时目录和重名处理');
  } finally {
    fs.rmSync(tmp, {recursive:true,force:true});
  }
}
check().catch(error => {console.error(error);process.exitCode = 1;});
