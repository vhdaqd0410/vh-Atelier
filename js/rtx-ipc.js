'use strict';
const path = require('path');
const {pathToFileURL} = require('url');
const {createRTX} = require('./rtx-engine');
const {createService} = require('./rtx-service');

function registerRTX({app, ipcMain, dialog, shell, getWindow, host, root}) {
  const entry = pathToFileURL(path.join(root, 'index.html')).href;
  const defaultFolder = path.join(app.getPath('videos'), '本地超分');
  const engine = createRTX({ffmpeg:path.join(root,'bin','ffmpeg-win32-x64.exe')});
  const service = createService({
    host, engine, defaultFolder,
    notify: data => {
      const win = getWindow();
      if (win && !win.isDestroyed() && win.webContents.getURL().split('#')[0] === entry) {
        win.webContents.send('rtx:progress', data);
      }
    }
  });
  async function pick(kind) {
    const folder = kind === 'folder', archive = kind === 'archive';
    const options = folder ? {title:'选择超分结果目录', properties:['openDirectory','createDirectory']} : {
      title: archive ? '选择 NVEncC_9.45_x64.7z' : '选择要提升清晰度的视频',
      properties: archive ? ['openFile'] : ['openFile','multiSelections'],
      filters: archive ? [{name:'NVEncC', extensions:['7z']}] :
        [{name:'视频', extensions:['mp4','mov','mkv','avi','m4v','webm','ts','mxf']}]
    };
    const result = await dialog.showOpenDialog(getWindow(), options);
    return result.canceled ? [] : result.filePaths;
  }
  async function request(action, payload) {
    switch (action) {
      case 'status': return {installed:service.installed(), defaultFolder};
      case 'files': return pick('video');
      case 'folder': return (await pick('folder'))[0];
      case 'install': return service.install();
      case 'offline': {
        const archive = (await pick('archive'))[0];
        if (archive) return service.install(archive);
        return null;
      }
      case 'range': return service.currentRange(payload);
      case 'run': return service.run(payload);
      case 'stop': return service.interrupt();
      case 'import': return service.importResults();
      case 'reveal':
        if (service.firstOutput()) shell.showItemInFolder(service.firstOutput());
        return;
      default: throw Error('未知的本地超分操作。');
    }
  }
  ipcMain.handle('rtx:request', async (event, action, payload) => {
    try {
      const contents = getWindow()?.webContents;
      if (!contents || event.sender !== contents || !event.senderFrame ||
          event.senderFrame !== contents.mainFrame || event.senderFrame.url.split('#')[0] !== entry) {
        throw Error('请在本机插件主页使用本地超分。');
      }
      return {ok:true, data:await request(action, payload)};
    } catch (e) { return {ok:false, error:e.message || String(e)}; }
  });
  return service;
}
module.exports = {registerRTX};
