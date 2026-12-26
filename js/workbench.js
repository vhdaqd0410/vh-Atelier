// 工作台快捷入口。沿用现有按钮的点击事件，包含各面板自己的延迟初始化。
(function () {
    'use strict';
    var find = document.getElementById('atFindBtn');
    var dialog = document.getElementById('atFinder');
    var input = document.getElementById('atQuery');
    var results = document.getElementById('atResults');
    var count = document.getElementById('atMatchCount');
    var close = document.getElementById('atFindClose');
    var more = document.getElementById('atMoreBtn');
    var menu = document.getElementById('atMore');
    var priorFocus;
    var recent = [];
    var entries = [];
    var matches = [];
    var selected = -1;

    function toggleMenu(open) {
        menu.hidden = !open;
        more.setAttribute('aria-expanded', String(open));
    }
    more.addEventListener('click', function () { toggleMenu(menu.hidden); });
    document.addEventListener('click', function (event) {
        if (!menu.hidden && !more.contains(event.target)) toggleMenu(false);
    });
    document.addEventListener('focusin', function (event) {
        if (!menu.hidden && !menu.contains(event.target) && event.target !== more) toggleMenu(false);
    });

    // 名称和归属以现有导航为准，别名只补常用叫法。
    var aliases = {
        progress: '项目 缺集 剪辑师 工作台', script: '台词 人名条 分集 翻译 docx pdf',
        media: '素材库 文件 导入', upscale: '去字幕 放大 清晰度 降噪',
        subtitle: '语音转文字 转录 srt whisper', check: '校对 纠错',
        separate: '分离 人声分离 消音 伴奏 分轨 Spleeter 双轨 二轨 2轨', clone: '配音 tts cosyvoice',
        voiceconv: '变声', breeze: '配音 Breeze 朗读 tts 声音设计 声音克隆 语气导演 参考音', musiclib: '配乐 bgm',
        sfx: '音效库 特效音 拟音 sfx', music: '网易云音乐', bgm: '听歌识曲 音乐识别 扒歌 bgm',
        soundtrack: '声轨 多平台 歌曲 歌手 soundtrack musicdl',
        audiocpp: '音频工坊 拆声音 人声分离 三轨分离 拆分 分轨 3轨 DBS audio.cpp',
        'ac-sfx': '音频工坊 文字转音效 Stable Audio audio.cpp',
        'ac-music': '音频工坊 作曲 ACE-Step audio.cpp',
        'ac-create': '音频工坊 创造声音 录制 分层配方 二维声场',
        'ac-voice': '音频工坊 生成 配音 克隆 TTS audio.cpp', shenpian: '分秒帧 审核',
        export: '导出 渲染 队列 ame', colorxml: '调色 扁平化', prconv: '工程 降级',
        ai: '聊天 助手', admin: '管理台'
    };
    document.querySelectorAll('.ws-group').forEach(function (group) {
        var key = group.dataset.group;
        var title = group.textContent.replace(/\d+\+?$/, '').trim();
        var tabs = document.querySelectorAll('.ws-subtabs[data-group="' + key + '"] .tab');
        function add(button) {
            var name = button.dataset.tab || key;
            var label = button === group ? title : button.textContent.trim();
            var task = button.parentNode.dataset.tools;
            var category = task && document.querySelector('#soundTasks [data-sound="' + task + '"]');
            var groupLabel = category ? '声音 · ' + category.textContent.trim() : title;
            entries.push({
                name: name, title: groupLabel, label: label, button: button, group: group,
                index: (label + ' ' + groupLabel + ' ' + (aliases[name] || '')).toLowerCase()
            });
        }
        if (tabs.length) tabs.forEach(add);
        else add(group);
    });

    var episode=document.getElementById('epOpen');
    if (episode) entries.push({name:'episode',title:'时间线',label:'本集',group:find,button:episode,
        index:'本集 时间线 查找台词 台词定位 对白 本集用声 音乐 音效 波形 试听 时间码 字幕 srt'});
    var health=document.getElementById('atHealth');
    if(health)entries.push({name:'health',title:'检查与诊断',label:'使用体检',group:find,button:health,
        index:'使用体检 环境检查 模型校验 诊断单 修复 引擎'});
    var models=document.getElementById('atModels');
    if(models)entries.push({name:'modelManager',title:'插件设置',label:'模型管理中心',group:find,button:models,
        index:'模型管理中心 模型下载 本地模型 引擎 安装 cosyvoice3 whisper funasr audio.cpp'});
    // CEP 的注册会覆盖原列表。切离音效库就把它的搜索键交还给 Premiere。
    var currentTab='progress', finderKey='Alt+/';
    function readFinderKey(){
        if(window.VHKeys){
            try{
                var cfg=window.VHKeys.load(), n=cfg.taps&&cfg.taps.finder;
                finderKey=cfg.keys.finder||'';
                if(finderKey&&n>1)finderKey=(n===2?'双击 ':'三击 ')+finderKey;
            }catch(e){}
        }
        find.title=finderKey?'查找功能（'+finderKey+'）':'查找功能';
    }
    readFinderKey();
    document.addEventListener('vh:keysChanged',function(){readFinderKey();registerKeys(currentTab);});
    function registerKeys(name) {
        currentTab=name;
        if (!window.CSInterface) return;
        var keys = finderKey==='Alt+/' ? [{ keyCode: 191, altKey: true }] : [];
        if (name === 'sfx') {
            keys.push({ keyCode: 191 }, { keyCode: 70, ctrlKey: true }, { keyCode: 70, metaKey: true });
        }
        try { new CSInterface().registerKeyEventsInterest(JSON.stringify(keys)); } catch (e) {}
    }
    registerKeys('progress');
    // 仅保留当前面板会话的最近访问顺序，不保存输入或项目内容。
    document.addEventListener('vh:panelchange', function (event) {
        registerKeys(event.detail);
        recent = recent.filter(function (id) { return id !== event.detail; });
        recent.unshift(event.detail);
        recent.length = Math.min(recent.length, 5);
    });

    function select(index) {
        if (!matches.length) return;
        var previous = results.children[selected];
        if (previous) previous.setAttribute('aria-selected', 'false');
        selected = (index + matches.length) % matches.length;
        var row = results.children[selected];
        row.setAttribute('aria-selected', 'true');
        input.setAttribute('aria-activedescendant', row.id);
        row.scrollIntoView({ block: 'nearest' });
    }
    function render() {
        var text = input.value.trim().toLowerCase();
        var words = text.split(/\s+/);
        matches = entries.filter(function (entry) {
            return !entry.group.hidden && entry.group.style.display !== 'none' &&
                words.every(function (word) { return entry.index.indexOf(word) >= 0; });
        });
        function rank(entry) {
            if (text) return entry.label.toLowerCase().indexOf(text) === 0 ? -1 : 0;
            var i = recent.indexOf(entry.name);
            return i < 0 ? recent.length : i;
        }
        matches.sort(function (a, b) { return rank(a) - rank(b); });
        selected = -1;
        results.textContent = '';
        input.removeAttribute('aria-activedescendant');
        count.textContent = matches.length + ' 项功能';
        if (!matches.length) {
            results.textContent = '没有匹配的功能，试试「字幕」或「导出」';
            return;
        }
        matches.forEach(function (entry, index) {
            var row = document.createElement('div');
            row.id = 'atResult-' + entry.name;
            row.setAttribute('role', 'option');
            row.dataset.index = index;
            var icon = entry.group.querySelector('svg');
            if (icon) row.appendChild(icon.cloneNode(true));
            row.appendChild(document.createTextNode(entry.label));
            var hint = document.createElement('span');
            var current = entry.button.classList.contains('active');
            var prefix = current ? '当前' : (!text && recent.indexOf(entry.name) >= 0 ? '最近' : '');
            hint.textContent = [prefix, entry.title !== entry.label ? entry.title : ''].filter(Boolean).join(' · ');
            row.appendChild(hint);
            results.appendChild(row);
        });
        results.scrollTop = 0;
        select(0);
    }
    window.__vhFinder={
        items:function(){return entries.filter(function(e){return !e.group.hidden&&e.group.style.display!=='none';}).map(function(e){
            return {name:e.name,title:e.label,detail:e.title,text:e.index};
        });},
        activate:function(name){var e=entries.find(function(x){return x.name===name;});if(e)e.button.click();}
    };
    function openFinder() {
        toggleMenu(false);
        priorFocus = document.activeElement;
        dialog.hidden = false;
        input.value = '';
        render();
        input.focus();
        requestAnimationFrame(function(){if(!dialog.hidden&&document.activeElement!==input)input.focus({preventScroll:true});});
    }
    function closeFinder() {
        dialog.hidden = true;
        if (priorFocus && priorFocus.isConnected) priorFocus.focus({ preventScroll: true });
    }
    function activate(index) {
        var entry = matches[index];
        if (!entry) return;
        closeFinder();
        entry.button.click();
        if(entry.button===models||entry.button===episode)return;
        var anchor = entry.group.offsetWidth ? entry.group : find;
        anchor.focus({ preventScroll: true });
    }
    find.addEventListener('click', openFinder);
    close.addEventListener('click', closeFinder);
    dialog.addEventListener('click', function (event) {
        if (event.target === dialog) closeFinder();
    });
    input.addEventListener('input', render);
    results.addEventListener('mousedown', function (event) { event.preventDefault(); });
    results.addEventListener('click', function (event) {
        var row = event.target.closest('[role="option"]');
        if (row) activate(Number(row.dataset.index));
    });
    document.addEventListener('keydown', function (event) {
        var prefs=document.getElementById('vhSettings');
        if(prefs && !prefs.hidden)return;
        if (!dialog.hidden) {
            // 输入法选字、空格及 Esc 都不能落到后台的播放器或剧本。
            event.stopImmediatePropagation();
            if (event.isComposing || event.keyCode === 229) return;
            if (event.key === 'Escape') closeFinder();
            else if (event.key === 'ArrowDown') select(selected + 1);
            else if (event.key === 'ArrowUp') select(selected - 1);
            else if (event.key === 'Tab') (event.target === input ? close : input).focus();
            else if (event.key === 'Enter' && event.target === input) activate(selected);
            else return;
        } else if (!menu.hidden && event.key === 'Escape') {
            toggleMenu(false);
            more.focus();
        } else if (finderKey==='Alt+/' && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
                   (event.code === 'Slash' || event.keyCode === 191) && !event.isComposing && !event.repeat) {
            openFinder();
        } else return;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);
})();
