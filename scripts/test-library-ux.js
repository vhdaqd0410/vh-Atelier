// 在隔离的内存目录和虚拟时钟上运行两个真实面板，不读写用户配置或启动 PR。
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function element(tag = 'div') {
    const handlers = {};
    return {
        tagName: tag.toUpperCase(), style: {}, dataset: {}, value: '', className: '',
        children: [], offsetParent: {}, classList: { toggle() {} },
        addEventListener(type, fn) { (handlers[type] ||= []).push(fn); },
        emit(type, data = {}) {
            const event = { target: this, stopPropagation() {}, preventDefault() { this.defaultPrevented = true; }, ...data };
            (handlers[type] || []).forEach(fn => fn(event));
            return event;
        },
        appendChild(child) { child.parentNode = this; this.children.push(child); },
        removeChild(child) { this.children.splice(this.children.indexOf(child), 1); child.parentNode = null; },
        querySelector(selector) { return this.children.find(c => c.className.split(' ').includes(selector.slice(1))); },
        querySelectorAll() { return []; },
        getAttribute(key) { return Object.hasOwn(this,key) ? this[key] : null; },
        setAttribute(key, value) { this[key] = String(value); },
        getBoundingClientRect() { return { left: 0, width: 100 }; },
        focus() { this.focused = true; }, select() {}
    };
}

const libraryRoot = process.argv[2] || path.join(__dirname,'..');
function fixture(panel, subfolder = false) {
    const sfx = panel === 'sfx';
    const prefix = sfx ? 'sfx' : 'mllib';
    const ids = {};
    const get = id => (ids[id] ||= element());
    const search = get(prefix + 'Search');
    const vol = get(sfx ? 'sfxVol' : 'mlpVol');
    vol.value = '0.8';
    const names = ['A雨.wav', 'B风.wav', 'C雨.wav'];
    const root = 'Z:\\虚拟音频';
    const store = { sfxDir: root, mllibDir: root, mllibSort: 'name', mllibSortAsc: '1' };
    const disk = new Map();
    const target = root + '\\旁白';
    if(subfolder) store.mllibCurDir=target;
    const stats = [];
    const asFile = name => ({name, isFile:()=>true, isDirectory:()=>false});
    const files = {
        existsSync: p => p === root || disk.has(p), mkdirSync() {}, appendFileSync() {},
        writeFileSync(p,v){ disk.set(p,v); }, readFileSync(p){ return disk.get(p); },
        openSync(p){ assert(!disk.has(p));disk.set(p,'');return 1; },closeSync(){},
        unlinkSync(p){ disk.delete(p); }, renameSync(a,b){disk.set(b,disk.get(a));disk.delete(a);},
        statSync: p => { stats.push(p); return {isDirectory:()=>p===root||p===target}; },
        readdirSync: (p, opts) => subfolder && p===root ? [{name:'旁白',isFile:()=>false,isDirectory:()=>true}] : opts ? names.map(asFile) : names
    };
    const document = Object.assign(element(), { getElementById: get, createElement: element });
    const timers = new Map(), intervals = new Set();
    const tick = () => intervals.forEach(fn => fn());
    const flush = () => {
        for (const [fn, delay] of [...timers]) {
            if (delay <= 500 && timers.delete(fn)) fn();
        }
    };
    const plays = [];
    const context = {
        document, localStorage: { getItem: k => store[k], setItem(k, v) { store[k] = v; } },
        require: name => ({ fs: files, path: path.win32, child_process: {} })[name],
        CSInterface: class {
            getSystemPath() { return 'Z:\\虚拟插件'; }
            getExtensionID(){return 'test';}
            addEventListener(k,fn){document.addEventListener(k,fn);}
            dispatchEvent(ev){document.emit(ev.type,{data:ev.data});}
        }, SystemPath: {}, CSEvent:class{constructor(type){this.type=type;}}, process:{pid:1},
        setTimeout(fn, delay) { timers.set(fn, delay); return fn; },
        clearTimeout(fn) { timers.delete(fn); }, setInterval(fn) { intervals.add(fn); return fn; },
        clearInterval(fn) { intervals.delete(fn); },
        XMLHttpRequest: class { open() {} send() { this.status = 200; this.onload(); } },
        WaveSurfer: {
            create() {
                const handlers = {};
                return {
                    on(type, fn) { handlers[type] = fn; }, ready() { handlers.ready(); },
                    finish() { this.playing = false; handlers.finish(); },
                    play() { this.playing = true; plays.push(this); }, pause() { this.playing = false; },
                    getDuration: () => 10, getCurrentTime: () => 0, isPlaying() { return this.playing; },
                    setVolume(value) { this.volume = value; }, seekTo(ratio) { this.ratio = ratio; },
                    destroy() {}, loadBlob() {}
                };
            }
        }
    };
    context.window = context;
    vm.runInNewContext(fs.readFileSync(path.join(libraryRoot,'js','audio-actions.js'),'utf8'),context);
    const file = path.join(libraryRoot, 'js', panel + '.js');
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
    flush();
    const rows = get(prefix + 'List').children;
    if(subfolder) assert.equal(store.mllibCurDir,target,'打开音乐库后应停留在上次选中的子目录');
    assert.equal(rows.length, 3, get(prefix + 'Status').textContent);
    return { get, search, document, vol, mute: get(sfx ? 'btnSfxVol' : 'btnMlVol'), rows, plays, flush, timers, tick };
}

fixture('musiclib',true);
for (const panel of ['musiclib','sfx']) {
    const view=fixture(panel);
    if(panel==='musiclib') {
        view.get('btnMllibScope').emit('click');
        assert.equal(view.get('btnMllibScope').getAttribute('aria-pressed'),'true','音乐能切换全库搜索');
    }
    view.search.value='虚拟音频 雨';
    view.search.emit('input');view.flush();
    assert.equal(view.rows.length,2,'可组合文件夹和文件名搜索');
}
if(process.argv[3]==='folders')process.exit(0);
for (const panel of ['sfx', 'musiclib']) {
    const sfx = panel === 'sfx';
    const { get, search, document, vol, mute, rows, plays, flush, timers, tick } = fixture(panel);
    const [a, b, c] = rows.map(row => row.__ws);
    rows[0].querySelector('.playbtn').emit('click');
    rows[1].querySelector('.wave').emit('click', { clientX: 40 });
    b.ready(); tick();
    a.ready(); tick();
    assert.deepEqual(plays, [b], '后点击的音频先解码完成，只播最后选择');
    assert.equal(b.ratio, 0.4);
    assert.equal(b.volume, 0.8);
    vol.value = '0';
    vol.emit('input');
    assert.equal(b.volume, 0, '音量 0 必须有效');
    vol.value = '0.3';
    vol.emit('input');
    mute.emit('click');
    assert.equal(b.volume, 0);
    rows[0].querySelector('.playbtn').emit('click');
    assert.equal(a.volume, 0, '换曲仍然静音');
    assert.equal(b.playing, false);
    vol.value = '0.6';
    vol.emit('input');
    assert.equal(a.volume, 0, '静音期间调整滑块保持静音');
    mute.emit('click');
    assert.equal(a.volume, 0.6, '再次点击恢复滑块音量');

    rows[2].querySelector('.playbtn').emit('click');
    search.emit('compositionstart');
    search.value = 'yu';
    search.emit('input', { isComposing: true });
    document.emit('keydown', { key: 'Escape', target: search, isComposing: true });
    assert.equal(search.value, 'yu', '输入法取消候选时保留搜索词');
    flush();
    assert.equal(rows.length, 3, '拼音输入过程不重建列表');
    search.value = '雨';
    search.emit('compositionend');
    search.emit('input');
    assert.equal(rows.length, 3, '等待连续输入结束');
    assert.equal([...timers.values()].filter(d => d <= 500).length, 1);
    flush();
    assert.equal(rows.length, 2);
    c.ready(); tick();
    assert.deepEqual(plays, [b, a], '筛选后已卸载的行不能补播');
    assert.ok(![...timers.values()].some(d => d >= 10000), '不留超时回调');

    if (sfx) {
        rows[0].querySelector('.star').emit('click');
        get('btnSfxFav').emit('click');
        assert.equal(rows.length, 1);
        search.value = '风';
        search.emit('input');
        flush();
        assert.equal(rows.length, 0, '收藏与关键词取交集');
        assert.match(get('sfxEmpty').textContent, /收藏.*匹配/);
        search.offsetParent = null;
        const key = document.emit('keydown', { ctrlKey: true, key: 'f' });
        assert.ok(!key.defaultPrevented && !search.focused, '隐藏面板不抢焦点');
        assert.ok(!document.emit('keydown', { key: '/' }).defaultPrevented);
        search.offsetParent = {};
        document.emit('keydown', { ctrlKey: true, key: 'f' });
        assert.equal(search.focused, true);
    } else {
        assert.match(get('btnMllibSortDir').textContent, /A→Z/);
        get('btnMllibSortDir').emit('click');
        assert.match(get('btnMllibSortDir').textContent, /Z→A/);
        assert.match(rows[0].dataset.path, /C雨/);
    }
    search.value = '新关键词';
    search.emit('input');
    document.emit('keydown', { target: search, key: 'Escape' });
    assert.equal(search.value, '');
    assert.equal(rows.length, sfx ? 1 : 3);
    const first = rows[0];
    flush();
    assert.equal(rows[0], first, 'Esc 清空后无延迟刷新');
    if (sfx) {
        first.__ws.ready();
        first.querySelector('.wave').emit('click', { clientX: 70 });
        assert.equal(first.__ws.ratio, 0.7);
        first.__ws.finish();
        assert.equal(first.__ws.playing, false, '音效自然结束即停');
        first.querySelector('.playbtn').emit('click');
        assert.equal(first.__ws.ratio, 0, '自然结束后点同一行应从头播放');
    }
    console.log('[OK]', panel, '试听切换、音量、输入法、搜索和筛选');
}
