'use strict';
// 主进程负责本机渲染和文件写入。输出目录不与云端下载任务共用。
const fs = require('fs');
const path = require('path');
const fsp = fs.promises;
const video = /\.(mp4|mov|mkv|avi|m4v|webm|ts|mxf)$/i;
const targets = new Set(['auto','720','1080','1440','2160','2x']);

async function readRange(timeline, kind) {
  if (!timeline) throw Error('请先打开时间线。');
  const name = await timeline.GetName();
  const first = await timeline.GetStartFrame(), end = await timeline.GetEndFrame();
  let startFrame, endFrame;
  if (kind === 'inout') {
    let marks;
    try { marks = (await timeline.GetMarkInOut())?.video; } catch { /* 旧版本不支持 */ }
    if (!Number.isInteger(marks?.in) || !Number.isInteger(marks?.out)) {
      throw Error('未读到视频入出点，请在时间线上设置完整标记，或改用选中片段。');
    }
    // Timeline.GetMarkInOut 相对时间线起点，渲染标记使用绝对帧号。
    startFrame = first + marks.in;
    endFrame = first + marks.out;
  } else if (kind === 'selection') {
    let clips;
    try { clips = await timeline.GetSelectedClips(); } catch { /* 旧版本不支持 */ }
    if (!clips?.length) throw Error('请在时间线上选中要处理的片段。');
    startFrame = Infinity;
    endFrame = -Infinity;
    for (const clip of clips) {
      startFrame = Math.min(startFrame, Math.round(await clip.GetStart()));
      // GetEnd 不包含尾帧，MarkOut 包含尾帧。
      endFrame = Math.max(endFrame, Math.round(await clip.GetEnd()) - 1);
    }
  } else throw Error('请选择有效的处理范围。');
  if (!Number.isSafeInteger(startFrame) || !Number.isSafeInteger(endFrame) ||
      startFrame < first || endFrame >= end || endFrame <= startFrame) {
    throw Error('处理区间超出时间线，或不足两帧。');
  }
  return {name, startFrame, endFrame};
}

function outputName(dir, name) {
  const stem = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0,85) || '视频';
  let n = 1, output;
  do {
    output = path.join(dir, stem+'_RTX'+(n === 1 ? '' : '_'+n)+'.mp4');
    n++;
  } while (fs.existsSync(output));
  return output;
}

function createService({host, engine, defaultFolder, notify = () => {}}) {
  let job = null, results = [], origin = '', importing = false;
  const installed = () => engine.installed();
  const currentRange = async kind => readRange(await (await host.getProject()).GetCurrentTimeline(), kind);
  const identity = async () => {
    try { return String((await (await host.getProject()).GetUniqueId()) || ''); }
    catch { return ''; } // 文件超分允许在未打开工程时使用。
  };
  async function checkProject() {
    if (origin && await identity() !== origin) throw Error('项目已切换，请回到原项目。');
  }
  function check(task) {
    if (task.stop) throw Error('已停止，保留已完成的视频。');
  }
  async function exclusive(work) {
    if (job || importing) throw Error('已有本地任务，请稍后再试。');
    const task = job = {};
    try { return await work(task); }
    finally { job = null; }
  }
  function interrupt() {
    if (job) engine.interrupt(job);
  }
  function install(archive) {
    return exclusive(task => engine.install({
      task, archive, onProgress: (text, percent) => notify({text, percent})
    }));
  }
  async function sources(config) {
    const {source, names, files, preset} = config;
    if (source === 'file') {
      if (!Array.isArray(files) || !files.length) throw Error('请先选择视频。');
      return [...new Set(files)].map(input => {
        if (typeof input !== 'string' || !path.isAbsolute(input) || !video.test(input)) throw Error('请选择本地视频文件。');
        return {input, name:path.parse(input).name};
      });
    }
    if (!['timeline','selection','inout'].includes(source)) throw Error('请选择处理范围。');
    if (!origin) throw Error('请先打开达芬奇项目。');
    let list;
    if (source === 'timeline') {
      if (!Array.isArray(names) || !names.length) throw Error('请勾选时间线。');
      list = [...new Set(names)].map(name => ({name}));
    } else {
      const range = await currentRange(source);
      list = [{name:range.name, range}];
    }
    const {timelines} = await host.listTimelines();
    for (const item of list) {
      const count = timelines.filter(t => t.name === item.name).length;
      if (!count) throw Error('未找到时间线，请刷新后重试。');
      if (count > 1) throw Error('所选时间线有重名，请先在达芬奇中区分名称。');
    }
    if (!preset || !(await host.listRenderPresets()).includes(preset)) throw Error('请选择可用的视频导出预设。');
    return list;
  }
  async function render(item, preset, dir, update, task) {
    await checkProject();
    check(task);
    const project = await host.getProject();
    if (await project.IsRenderingInProgress?.()) throw Error('达芬奇正在渲染，请稍后重试。');
    check(task);
    const version = {name:'本地超分', localRTX:true, outDir:dir, preset, enabled:true, subtitleMode:'none', range:item.range};
    const snapshot = await host.startExport({
      items:[{timeline:item.name, versions:[version]}], deleteJob:true, openDeliver:false
    }, tick => update('正在渲染 '+item.name, tick.percent || 0));
    check(task);
    const result = snapshot.results?.[0];
    if (!result?.ok) throw Error(result?.error || '渲染未成功，请检查导出预设。');
    const candidates = (await fsp.readdir(dir, {withFileTypes:true})).filter(x => x.isFile() && video.test(x.name));
    if (candidates.length !== 1) throw Error('导出结果不是单个视频，请使用单个文件的 H.264 视频预设。');
    return path.join(dir, candidates[0].name);
  }
  function run(config) {
    return exclusive(async task => {
      if (!installed()) throw Error('请先安装 RTX 组件。');
      const {folder, target, preset} = config;
      if (!targets.has(target)) throw Error('请选择目标尺寸。');
      const dir = folder || defaultFolder;
      if (typeof dir !== 'string' || !path.isAbsolute(dir)) throw Error('请选择输出目录。');
      const previous = origin;
      origin = await identity();
      let list;
      try {
        list = await sources(config);
        check(task);
        await fsp.mkdir(dir, {recursive:true});
      } catch (e) { origin = previous; throw e; }
      results = [];
      notify({reset:true});
      for (const [i, item] of list.entries()) {
        check(task);
        const output = outputName(dir, item.name);
        const update = (text,percent) => {
          if (!task.stop) notify({text:(i+1)+' / '+list.length+' · '+text, percent});
        };
        let temp;
        try {
          let input = item.input;
          if (!input) {
            temp = await fsp.mkdtemp(path.join(dir, '.atelier-src-'));
            input = await render(item, preset, temp, update, task);
          }
          check(task);
          await engine.run({task, input, output, target, onProgress:update});
          results.push(output);
          notify({output});
        } finally {
          // 只移除本次在输出目录下独占新建的临时目录。
          if (temp) await fsp.rm(temp, {recursive:true, force:true}).catch(() => {});
        }
      }
      return results.slice();
    });
  }
  async function importResults() {
    if (job || importing || !results.length) throw Error('暂无可导入的结果。');
    importing = true;
    try {
      await checkProject();
      const imported = await host.importFilesToPool(results.slice(), '本地超分');
      return {count:imported.count, total:results.length};
    } finally { importing = false; }
  }
  return {installed, install, run, interrupt, importResults, currentRange, firstOutput: () => results[0]};
}
module.exports = {createService, readRange};
