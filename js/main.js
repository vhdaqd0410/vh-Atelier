// vh-Atelier 整合插件 - 两级导航切换逻辑
// 工作台（组）→ 子功能（面板）。分组与子功能共用同一个切换入口。
(function () {
    var panels = {
        media: document.getElementById('panel-media'),
        subtitle: document.getElementById('panel-subtitle'),
        check: document.getElementById('panel-check'),
        separate: document.getElementById('panel-sep'),
        clone: document.getElementById('panel-clone'),
        voiceconv: document.getElementById('panel-voiceconv'),
        audiocpp: document.getElementById('panel-audiocpp'),
        sfx: document.getElementById('panel-sfx'),
        musiclib: document.getElementById('panel-musiclib'),
        music: document.getElementById('panel-music'),
        soundtrack: document.getElementById('panel-soundtrack'),
        bgm: document.getElementById('panel-bgm'),
        export: document.getElementById('panel-export'),
        progress: document.getElementById('panel-progress'),
        script: document.getElementById('panel-script'),
        shenpian: document.getElementById('panel-shenpian'),
        upscale: document.getElementById('panel-upscale'),
        prconv: document.getElementById('panel-prconv'), batchxml: document.getElementById('panel-batchxml'),
        colorxml: document.getElementById('panel-colorxml'),
        breeze: document.getElementById('panel-breeze'),
        feedback: document.getElementById('panel-feedback'),
        ai: document.getElementById('panel-ai'),
        admin: document.getElementById('panel-admin')
    };

    // 声音的入口由标记定义。工坊五种任务使用各自的导航与滚动位置，共用一个引擎和结果状态。
    var soundTabs = Array.prototype.slice.call(document.querySelectorAll('.sound-options .tab'));
    var soundTasks = document.querySelectorAll('#soundTasks [data-sound]');
    var soundRows = document.querySelectorAll('.sound-options');
    var lastTool = {};
    var studioModes = {};
    soundTabs.forEach(function (tab) {
        var task = tab.parentNode.dataset.tools;
        if (!lastTool[task]) lastTool[task] = tab;
        if (tab.dataset.studio) studioModes[tab.dataset.tab] = tab.dataset.studio;
    });
    function syncSound(name) {
        var tab = soundTabs.find(function (item) { return item.dataset.tab === name; });
        if (!tab) return;
        var task = tab.parentNode.dataset.tools;
        lastTool[task] = tab;
        soundTasks.forEach(function (btn) { btn.setAttribute('aria-pressed', String(btn.dataset.sound === task)); });
        soundRows.forEach(function (row) { row.hidden = row.dataset.tools !== task; });
    }
    soundTasks.forEach(function (btn) {
        btn.addEventListener('click', function () {
            var tab = lastTool[btn.dataset.sound];
            if (tab && !tab.classList.contains('active')) tab.click();
        });
    });

    // 组定义：组名 → { members: [tab名...], default: 默认tab }
    var groups = {
        media: { members: ['media'], default: 'media' },
        progress: { members: ['progress'], default: 'progress' },
        sub: { members: ['subtitle', 'check'], default: 'subtitle' },
        audio: { members: soundTabs.map(function (tab) { return tab.dataset.tab; }), default: 'separate' },
        deliver: { members: ['export'], default: 'export' },
        script: { members: ['script'], default: 'script' },
        shenpian: { members: ['shenpian'], default: 'shenpian' },
        upscale: { members: ['upscale'], default: 'upscale' },
        prconv: { members: ['prconv', 'colorxml', 'batchxml'], default: 'prconv' },
        feedback: { members: ['feedback'], default: 'feedback' },
        ai: { members: ['ai'], default: 'ai' },
        admin: { members: ['admin'], default: 'admin' }
    };
    // tab 归属映射
    var groupOf = {};
    Object.keys(groups).forEach(function (g) {
        groups[g].members.forEach(function (m) { groupOf[m] = g; });
    });

    var groupBtns = document.querySelectorAll('.ws-group');
    var subTabBars = document.querySelectorAll('.ws-subtabs');
    var allTabs = document.querySelectorAll('.ws-subtabs .tab');
    var activeName = 'progress';
    var scrollPositions = {};

    // 每个组当前选中哪个 tab（切走再切回能记住）
    var currentInGroup = {};
    Object.keys(groups).forEach(function (g) { currentInGroup[g] = groups[g].default; });

    // 含 iframe 的面板：切走时不能 display:none
    // 原因：display:none 会把 iframe 压成 0×0，CEP 的 Chromium 会丢弃跨域
    //       iframe 的合成层，切回来就是黑屏（只能手动刷新）。
    //       改用「保留尺寸的隐藏」：绝对定位 + visibility:hidden + 移出可视区。
    var IFRAME_PANELS = { shenpian: 1, upscale: 1, feedback: 1, admin: 1 };

    // 真正显示某个 panel
    function showPanel(name) {
        Object.keys(panels).forEach(function (key) {
            var el = panels[key];
            if (!el) return;
            if (key === name) {
                // 显示：清掉两种隐藏态
                var wasHidden = el.classList.contains('at-pane-hidden');
                el.classList.remove('at-pane-hidden');
                el.style.display = '';
                el.style.position = '';
                el.style.visibility = '';
                el.style.left = '';
                el.style.top = '';
                el.style.width = '';
                el.style.height = '';
                // 保险：从「保留尺寸隐藏」恢复时，触发一次重排 + resize，
                // 让 CEF 重算合成层，避免个别版本下 iframe 仍显示为空白。
                if (wasHidden && IFRAME_PANELS[key]) {
                    setTimeout(function () {
                        try {
                            // 强制回流
                            void el.offsetHeight;
                            var fr = el.querySelector('iframe');
                            if (fr) { void fr.offsetHeight; }
                            window.dispatchEvent(new Event('resize'));
                        } catch (e) {}
                    }, 40);
                }
            } else if (IFRAME_PANELS[key]) {
                // 含 iframe：保留布局尺寸的隐藏（iframe 不被卸载/丢弃合成层）
                el.classList.add('at-pane-hidden');
                el.style.display = '';
                el.style.position = 'absolute';
                el.style.visibility = 'hidden';
                el.style.left = '-99999px';
                el.style.top = '0';
                el.style.width = '100%';
            } else {
                // 普通面板：display:none 即可（无 iframe，无副作用）
                el.classList.remove('at-pane-hidden');
                el.style.position = '';
                el.style.visibility = '';
                el.style.left = '';
                el.style.top = '';
                el.style.width = '';
                el.style.display = 'none';
            }
        });
    }

    // 高亮子 tab（只在该 tab 所属的组条内高亮）
    function syncTabHighlight(name) {
        allTabs.forEach(function (t) {
            t.classList.toggle('active', t.dataset.tab === name);
            t.setAttribute('aria-pressed', String(t.dataset.tab === name));
        });
    }

    // 高亮组按钮
    function syncGroupHighlight(group) {
        groupBtns.forEach(function (b) {
            b.classList.toggle('active', b.dataset.group === group);
            b.setAttribute('aria-pressed', String(b.dataset.group === group));
        });
    }

    // 显示某个组的子 tab 条
    function showGroupBar(group) {
        subTabBars.forEach(function (bar) {
            bar.style.display = (bar.dataset.group === group && bar.childElementCount > 1) ? '' : 'none';
        });
    }

    // 懒启动钩子
    function lazyInit(name) {
        if (name === 'clone' && window.__cloneEngineOnShow) {
            try { window.__cloneEngineOnShow(); } catch (e) {}
        }
        // 交付面板：切到时自动刷新序列列表（序列可能已变）
        if (name === 'export' && window.__exportOnShow) {
            try { window.__exportOnShow(); } catch (e) {}
        }
        if (name === 'music' && window.__musicOnShow) {
            try { window.__musicOnShow(); } catch (e) {}
        }
        if (name === 'soundtrack' && window.__soundtrackOnShow) window.__soundtrackOnShow();
        // 字幕识别：切到时刷新序列列表（PR 里可能新建/改名过序列）
        if (name === 'subtitle' && window.__subtitleOnShow) {
            try { window.__subtitleOnShow(); } catch (e) {}
        }
        if (name === 'batchxml' && window.__vhBatchXml && window.__vhBatchXml.onShow) {
            try { window.__vhBatchXml.onShow(); } catch (e) {}
        }
        if (name === 'ai' && window.__vhAI && window.__vhAI.onShow) {
            try { window.__vhAI.onShow(); } catch (e) {}
        }
        if (name === 'bgm' && window.__bgmOnShow) {
            try { window.__bgmOnShow(); } catch (e) {}
        }
        // 音效库
        if (name === 'sfx' && window.__sfxOnShow) {
            try { window.__sfxOnShow(); } catch (e) {}
        }

        // 剧本：切到剧本 tab 时若面板是空的（没在阅读、也没首页），渲染剧本库首页
        if (name === 'script' && window.__atShowScriptHome) {
            try { window.__atShowScriptHome(); } catch (e) {}
        }
        // 审片：切到时 iframe 若未加载则自动加载分秒帧
        if (name === 'shenpian' && window.__spAutoLoad) {
            try { window.__spAutoLoad(); } catch (e) {}
        }
        // 素材库：切到时自动刷新（保持目录状态）
        if (name === 'media' && window.__mediaOnShow) {
            try { window.__mediaOnShow(); } catch (e) {}
        }
        // 本地页无需加载服务或查询云端任务。
        var showEnhanceCloud = name === 'upscale' && !document.getElementById('atCloud')?.hidden;
        if (showEnhanceCloud && window.__upscaleAutoLoad) {
            try { window.__upscaleAutoLoad(); } catch (e) {}
        }
        // 超分面板：切到时刷新序列列表
        if (showEnhanceCloud && window.__enhanceOnShow) {
            try { window.__enhanceOnShow(); } catch (e) {}
        }
        // 反馈中心：切到时把 iframe 拉起来
        if (name === 'feedback' && window.__feedbackPanelOnShow) {
            try { window.__feedbackPanelOnShow(); } catch (e) {}
        }
        // 管理台：切到时把 iframe 拉起来并刷新待处理数
        if (name === 'admin' && window.__adminPanelOnShow) {
            try { window.__adminPanelOnShow(); } catch (e) {}
        }
        if (name === 'prconv' && window.__prconvOnShow) {
            try { window.__prconvOnShow(); } catch (e) {}
        }
        if (name === 'colorxml' && window.__vhColorXmlOnShow) {
            try { window.__vhColorXmlOnShow(); } catch (e) {}
        }
    }

    // 切到某个 tab（面板 + 组条 + 高亮同步）
    function switchTab(name) {
        var target = studioModes[name] ? 'audiocpp' : name;
        if (!panels[target]) return;
        var g = groupOf[name];
        if (!g) return;
        var changed = name !== activeName;
        if (changed) scrollPositions[activeName] = window.pageYOffset;
        activeName = name;
        currentInGroup[g] = name;
        if (g === 'audio') syncSound(name);
        showPanel(target);
        showGroupBar(g);
        syncGroupHighlight(g);
        syncTabHighlight(name);
        if (studioModes[name] && window.__acOnShow) window.__acOnShow(studioModes[name]);
        syncPanelArea();
        if (changed) {
            window.scrollTo(0, scrollPositions[name] || 0);
            document.dispatchEvent(new CustomEvent('vh:panelchange', { detail: name }));
        }
        lazyInit(name);
    }

    // 切工作台：显示该组子 tab 条 + 切到该组记忆的 tab
    function switchGroup(g) {
        if (!groups[g]) return;
        var target = currentInGroup[g] || groups[g].default;
        var button = g === 'audio' && soundTabs.find(function (item) { return item.dataset.tab === target; });
        if (button) button.click();
        else switchTab(target);
    }

    // 专注仅在本次使用中生效，找功能和当前面板的子导航仍可用。
    var focusToggle = document.getElementById('atFocus');
    var heading = document.getElementById('atHeading');
    function updateHeading() {
        var compact = document.body.classList.contains('at-focused');
        var active = document.querySelector('.ws-subtabs .tab.active') || document.querySelector('.ws-group.active');
        var title = active ? active.textContent.replace(/\d+\+?$/, '').trim() : '';
        if (heading) {
            heading.textContent = compact ? title : 'vh-Atelier';
            heading.title = heading.textContent;
        }
    }
    if (focusToggle) {
        focusToggle.addEventListener('click', function () {
            var compact = document.body.classList.toggle('at-focused');
            focusToggle.setAttribute('aria-pressed', String(compact));
            focusToggle.title = compact ? '退出专注模式，展开导航' : '专注模式，收起时间线和主导航';
            updateHeading();
            syncStickyOffsets();
            window.dispatchEvent(new Event('resize'));
        });
        document.addEventListener('vh:panelchange', updateHeading);
    }

    // 首屏沿用进度页，不提前触发其他面板的加载钩子。
    showGroupBar(activeName);
    syncGroupHighlight(activeName);
    syncTabHighlight(activeName);

    // 事件：组按钮
    groupBtns.forEach(function (b) {
        b.addEventListener('click', function () {
            switchGroup(b.dataset.group);
        });
    });
    // 事件：子 tab
    allTabs.forEach(function (t) {
        t.addEventListener('click', function () {
            switchTab(t.dataset.tab);
        });
    });

    // ---------- 启动预热：打开插件后陆续拉起本地服务 ----------
    // 目的：不再等用户点进某个板块才启动该服务，减少首次操作时的等待。
    // 策略：面板先渲染（不阻塞 UI），随后错峰预热，避免三个 node 同时抢占启动。
    var warmupStarted = false;
    function warmupServices() {
        if (warmupStarted) return;
        warmupStarted = true;
        var tasks = [
            // [名称, 全局钩子名, 延迟 ms]
            ['网易云', '__ncmEnsure', 300],
            ['视频下载', '__videoEnsure', 2200],
        ];
        tasks.forEach(function (t) {
            var name = t[0], hook = t[1], delay = t[2];
            setTimeout(function () {
                try {
                    var fn = window[hook];
                    if (typeof fn === 'function') {
                        var r = fn();
                        if (r && typeof r.then === 'function') {
                            r.then(function () {
                                console.log('[warmup] ' + name + ' 服务就绪');
                            }).catch(function (e) {
                                console.log('[warmup] ' + name + ' 服务未就绪: ' + (e && e.message));
                            });
                        }
                    }
                } catch (e) {
                    console.log('[warmup] ' + name + ' 预热异常: ' + (e && e.message));
                }
            }, delay);
        });
    }

    // 面板渲染完成后再预热（用 requestIdleCallback 兜底，避免与首屏争资源）
    function scheduleWarmup() {
        var run = function () { setTimeout(warmupServices, 400); };
        try {
            if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 3000 });
            else setTimeout(run, 800);
        } catch (e) { setTimeout(run, 800); }
    }
    if (document.readyState === 'complete') scheduleWarmup();
    else window.addEventListener('load', scheduleWarmup);
    // 兜底：即便 load 事件错过也要预热
    setTimeout(function () { try { warmupServices(); } catch (e) {} }, 4000);

    // ---------- 导航常驻：按真实高度校准 sticky 偏移 ----------
    // 三层导航（顶栏 / 工作台组栏 / 子标签栏）吸顶，偏移量按实际高度动态计算，
    // 避免写死像素导致字体或缩放变化时错位。
    var headBar = document.querySelector('.top-head');
    var groupBar = document.querySelector('.ws-groups');
    function syncPanelArea() {
        var panel = panels[activeName];
        if (!panel || !/^(sfx|music|musiclib|soundtrack|script|media|admin)$/.test(activeName)) return;
        var top = Math.ceil(panel.getBoundingClientRect().top + window.pageYOffset);
        panel.style.setProperty('--at-panel-area', 'max(330px, calc(100vh - ' + (top + 10) + 'px))');
    }
    function syncStickyOffsets() {
        try {
            if (headBar && groupBar) {
                var h1 = Math.ceil(headBar.getBoundingClientRect().height);
                var h2 = Math.ceil(groupBar.getBoundingClientRect().height);
                document.documentElement.style.setProperty('--sticky-top-head', h1 + 'px');
                document.documentElement.style.setProperty('--sticky-top-groups', (h1 + h2) + 'px');
                syncPanelArea();
            }
        } catch (e) {}
    }
    syncStickyOffsets();
    if (window.ResizeObserver && headBar && groupBar) {
        var stickyObserver = new ResizeObserver(syncStickyOffsets);
        stickyObserver.observe(headBar);
        stickyObserver.observe(groupBar);
        subTabBars.forEach(function (bar) { stickyObserver.observe(bar); });
        ['#tlBar', '.sub'].forEach(function (selector) {
            var el = document.querySelector(selector);
            if (el) stickyObserver.observe(el);
        });
    } else {
        window.addEventListener('resize', syncStickyOffsets);
    }
    window.__atSyncSticky = syncStickyOffsets;

    // 暴露给其他板块调用：字幕识别 → 字幕校对 联动时切 tab
    window.__atSwitchTab = switchTab;
    // 剧本工作台（常驻）：切过去并确保面板有内容；无内容时显示剧本库首页
    // 剧本库首页由 progress.js 提供（__atShowScriptHome），面板无阅读器时切到该组就展示它
    window.__atShowScriptGroup = function () {
        var btn = document.querySelector('.ws-group[data-group="script"]');
        if (btn) btn.style.display = '';
        // 若面板是空的（没有正在阅读的剧本），先渲染剧本库首页
        var panel = document.getElementById('panel-script');
        var hasReader = panel && panel.querySelector('#scriptReaderBox');
        if (panel && !hasReader && window.__atShowScriptHome) {
            try { window.__atShowScriptHome(); } catch (e) {}
        }
        switchGroup('script');
    };
    // 关闭剧本阅读：切回进度（按钮常驻，不隐藏）
    window.__atHideScriptGroup = function () {
        if (currentInGroup['script'] && groupBtns.length) {
            var active = null;
            groupBtns.forEach(function (b) { if (b.classList.contains('active')) active = b.dataset.group; });
            if (active === 'script') switchGroup('progress');
        }
        delete currentInGroup['script'];
    };
    window.__atIsScriptGroupActive = function () {
        var active = null;
        groupBtns.forEach(function (b) { if (b.classList.contains('active')) active = b.dataset.group; });
        return active === 'script';
    };
    // 供 progress.js 调用：直接切到剧本组（已渲染好内容时用）
    window.__atSwitchToScript = function () {
        switchGroup('script');
    };
})();
