'use strict';
(() => {
  const $ = id => document.getElementById(id);
  if (!$('atLocal')) return;
  const host = window.vhHost;
  const source = $('atSource'), preset = $('atPreset');
  const basename = name => name.split(/[\\/]/).pop();
  let files = [], folder = '', busy = false, stopping = false, loading = false;
  const message = (text, bad = false) => {
    const node = $('atStatus');
    node.hidden = !text;
    node.textContent = text;
    node.classList.toggle('at-error', bad);
  };
  const label = (id, text, title = text) => {
    $(id).textContent = text;
    $(id).title = title;
  };
  const guard = action => async () => {
    try { await action(); }
    catch (e) { message(e.message || String(e), true); }
  };
  const unwrap = async reply => {
    const result = await reply;
    if (!result?.ok) throw Error(result?.error || '达芬奇未返回结果，请重开插件。');
    return result.data;
  };
  const request = (action, payload) => unwrap(host.rtx(action, payload));
  const updateEngine = guard(async () => {
    $('atGo').disabled = true;
    const status = await request('status');
    $('atEngine').hidden = status.installed;
    $('atGo').disabled = !status.installed;
    if (!folder) label('atDir', '视频文件夹 / 本地超分', status.defaultFolder);
  });
  function tab(local) {
    if (local === !$('atLocal').hidden) return;
    $('atTabLocal').setAttribute('aria-pressed', String(local));
    $('atTabCloud').setAttribute('aria-pressed', String(!local));
    $('atLocal').hidden = !local;
    $('atCloud').hidden = local;
    if (local) {
      if (host?.rtx && !busy) updateEngine();
    } else window.__upscaleAutoLoad?.();
  }
  $('atTabLocal').onclick = () => tab(true);
  $('atTabCloud').onclick = () => tab(false);
  if (!host?.rtx || !host?.onRTXProgress) {
    $('atGo').disabled = true;
    message('请关闭并重新打开达芬奇插件以启用本地超分。', true);
    return;
  }

  const unsubscribe = host.onRTXProgress(data => {
    if (data.reset) {
      $('atResult').hidden = true;
      $('atReady').replaceChildren();
    }
    if (data.output) {
      const row = document.createElement('div');
      row.textContent = basename(data.output);
      row.title = data.output;
      $('atReady').appendChild(row);
      $('atResult').hidden = false;
    }
    if (data.text && !stopping) {
      message(data.text);
      $('atProgress').value = data.percent || 0;
    }
  });
  window.addEventListener('unload', () => {
    unsubscribe();
    if (busy) host.rtx('stop').catch(() => {});
  }, {once:true});
  function toggle(running) {
    busy = running;
    $('atInputs').disabled = running;
    for (const id of ['atInstall','atSide','atImport']) $(id).disabled = running;
    $('atStop').hidden = !running;
    $('atStop').disabled = false;
    $('atGo').hidden = running;
    $('atProgress').hidden = !running;
    $('atProgress').value = 0;
  }
  const run = action => guard(async () => {
    if (busy || loading) return;
    stopping = false;
    toggle(true);
    message('');
    try { await action(); }
    catch (e) { message(stopping ? '已停止，保留已完成的视频。' : e.message, !stopping); }
    finally { toggle(false); await updateEngine(); }
  });
  $('atStop').onclick = guard(async () => {
    if (!busy) return;
    stopping = true;
    message('正在停止，如果正在渲染，将等待本次导出结束。');
    $('atStop').disabled = true;
    await request('stop');
  });
  const install = action => run(async () => {
    const gpu = await request(action);
    if (gpu) message(gpu.name+' · 已就绪');
  });
  $('atInstall').onclick = install('install');
  $('atSide').onclick = install('offline');
  $('atPick').onclick = guard(async () => {
    const picked = await request('files');
    if (!picked?.length) return;
    files = [...new Set(picked)];
    label('atFile', files.length > 1 ? '已选择 '+files.length+' 个视频' : basename(files[0]), files.join('\n'));
  });
  $('atFolder').onclick = guard(async () => {
    const dir = await request('folder');
    if (!dir) return;
    folder = dir;
    label('atDir', dir);
    $('atDefault').hidden = false;
  });
  $('atDefault').onclick = () => { folder = ''; $('atDefault').hidden = true; updateEngine(); };

  async function refresh() {
    const seqs = $('atSeqs');
    const previous = preset.value;
    const selected = new Set([...seqs.querySelectorAll('input:checked')].map(x => x.value));
    loading = true;
    $('atInputs').disabled = true;
    preset.replaceChildren();
    seqs.replaceChildren();
    try {
      const names = await unwrap(host.renderPresets());
      for (const name of names) preset.add(new Option(name, name));
      if (!names.length) throw Error('请先在达芬奇中保存单个文件的视频导出预设。');
      preset.value = names.includes(previous) ? previous : names.find(n => /h\.?264/i.test(n)) || names[0];
      if (source.value !== 'timeline') return;
      const list = (await unwrap(host.listTimelines())).timelines;
      if (!list.length) throw Error('当前项目没有时间线。');
      for (const item of list) {
        const row = document.createElement('label'), input = document.createElement('input');
        input.type = 'checkbox';
        input.value = item.name;
        input.checked = selected.size ? selected.has(item.name) : item.current;
        const title = document.createElement('span');
        title.textContent = item.name + (item.current ? ' · 当前' : '');
        row.append(input, title);
        seqs.appendChild(row);
      }
    } finally {
      loading = false;
      $('atInputs').disabled = false;
    }
  }
  $('atRefresh').onclick = guard(refresh);
  $('atGrab').onclick = guard(async () => {
    const picked = await request('range', source.value);
    label('atClip', picked.name+' · '+(picked.endFrame-picked.startFrame+1)+' 帧');
    message('开始时会重新读取当前区间。');
  });
  source.onchange = guard(async () => {
    const full = source.value === 'timeline', file = source.value === 'file';
    $('atPickLine').hidden = !file;
    $('atFull').hidden = !full;
    $('atPart').hidden = full || file;
    $('atPresetLine').hidden = file;
    label('atClip', source.value === 'selection' ? '选中片段的首尾范围' : '时间线视频入出点');
    message('');
    if (!file) await refresh();
  });
  $('atGo').onclick = run(async () => {
    const names = [...$('atSeqs').querySelectorAll('input:checked')].map(x => x.value);
    const outputs = await request('run', {
      source:source.value, files, names, preset:preset.value, target:$('atTarget').value, folder
    });
    message('已完成 '+outputs.length+' 个视频，可导入达芬奇媒体池。');
  });
  $('atReveal').onclick = guard(() => request('reveal'));
  $('atImport').onclick = guard(async () => {
    if (busy) return;
    $('atImport').disabled = true;
    try {
      const {count, total} = await request('import');
      message('已导入「本地超分」媒体池文件夹 '+count+' / '+total+' 个视频。', count !== total);
    } finally { $('atImport').disabled = false; }
  });
  window.addEventListener('focus', () => { if (!$('atLocal').hidden && !busy) updateEngine(); });
  updateEngine();
})();
