// Legacy Premiere migration. No license, project or model files are changed.
(function legacyPremiere(cfg, layout, style) {
    'use strict';
    if (window.__vhLegacyCep) return;
    var baseId = cfg.product;
    var bg = /\/bg\/bg\.html$/i.test(location.pathname);
    var guide = /\/legacy-upgrade\.html$/i.test(location.pathname);
    var hostId = '';
    try {
        if (window.__adobe_cep__ && window.__adobe_cep__.getExtensionId) hostId = window.__adobe_cep__.getExtensionId();
    } catch (ignored) {}
    if (hostId && hostId !== baseId && hostId !== baseId + '.panel' && hostId !== baseId + '.bg') return;
    if (location.protocol === 'file:' && typeof require === 'function') {
        try {
            var rootPath = require('url').fileURLToPath(new URL(bg ? '../version.json' : 'version.json', location.href).href);
            var local = JSON.parse(require('fs').readFileSync(rootPath, 'utf8').replace(/^\uFEFF/, ''));
            if (local.product || local.channel || (local.branch && local.branch !== cfg.branch) ||
                (baseId === 'com.vh.atelier.pro' && parseInt(local.version, 10) >= 3)) return;
        } catch (ignored) {}
    }
    var key = 'vh.legacy.' + baseId + '.' + cfg.id + '.' + cfg.start + '.';
    var day = 86400000;
    var lastAction = 0;
    var host, shadow, blockStyle;
    var mode = '';
    var noticeOpen = false;
    var mounted = false;
    var offset = 0;
    var epoch = 0;
    var tick0 = 0;
    var lastKnown = 0;
    var lastDisplay = '';
    var requesting = false;
    function stored(name) {
        try { return localStorage.getItem(key + name) || ''; } catch (ignored) { return ''; }
    }
    function save(name, value) {
        try { localStorage.setItem(key + name, String(value)); } catch (ignored) {}
    }
    var withdrawn = stored('state') === 'withdrawn';
    var acknowledged = Number(stored('seen')) || 0;
    var saved = Number(stored('time')) || 0;
    if (saved >= cfg.start && saved <= cfg.end) lastKnown = saved;
    // Share the server clock across the cold-start guide and the panel.
    // A computer with a fast clock must not bounce between the two pages.
    var calibration = Number(stored('calibration')) || 0;
    if (calibration && Math.abs(Date.now() - calibration) < 600000) {
        var correction = Number(stored('offset')) || 0;
        if (isFinite(correction)) offset = correction;
    }
    function timerNow() {
        return window.performance && typeof window.performance.now === 'function' ? window.performance.now() : Date.now();
    }
    function clock() {
        var wall = Date.now() + offset;
        var live = epoch ? epoch + Math.max(0, timerNow() - tick0) : 0;
        lastKnown = Math.max(lastKnown, wall, live);
        return lastKnown;
    }
    function expired() {
        return !withdrawn && clock() >= cfg.end;
    }
    function stage(now) {
        if (withdrawn || now < cfg.start) return 0;
        if (now >= cfg.end) return 3;
        return cfg.end - now <= day ? 2 : 1;
    }
    function rememberTime() {
        if (!withdrawn && lastKnown >= cfg.start) save('time', Math.min(cfg.end, Math.floor(lastKnown)));
    }
    function sync() {
        if (requesting) return;
        requesting = true;
        var x = new XMLHttpRequest();
        function finish() { requesting = false; }
        try {
            x.open('GET', 'https://vh-atelier.xyz/license/api/legacy/cep?t=' + Date.now(), true);
            x.timeout = 6000;
            x.onload = function () {
                finish();
                if (x.status !== 200) return;
                var j;
                try { j = JSON.parse(x.responseText); } catch (ignored) { return; }
                if (!j || j.ok !== true || j.id !== cfg.id || j.start !== cfg.start || j.end !== cfg.end ||
                    typeof j.now !== 'number' || !isFinite(j.now) || j.now < cfg.start - 7 * day ||
                    (j.state !== 'withdrawn' && j.state !== 'enabled')) return;
                epoch = j.now;
                tick0 = timerNow();
                offset = epoch - Date.now();
                lastKnown = epoch;
                withdrawn = j.state === 'withdrawn';
                save('state', j.state);
                save('calibration', Date.now());
                save('offset', offset);
                save('time', Math.min(cfg.end, epoch));
                rememberTime();
                if (!bg) update();
            };
            x.onerror = x.ontimeout = x.onabort = finish;
            x.send();
        } catch (ignored) { finish(); }
    }
    window.__vhLegacyCep = Object.freeze({ expired: expired });
    if (bg) {
        sync();
        window.addEventListener('online',sync);
        window.setInterval(sync,120000);
        return;
    }

    function two(n) { return (n < 10 ? '0' : '') + n; }
    function left(t) {
        var remaining = Math.max(0, Math.min(172800, Math.ceil((cfg.end - t) / 1000)));
        return two(Math.floor(remaining / 3600)) + ':' + two(Math.floor(remaining / 60) % 60) + ':' + two(remaining % 60);
    }
    function label() {
        var beijing = new Date(cfg.end + 8 * 3600000);
        return (beijing.getUTCMonth() + 1) + ' 月 ' + beijing.getUTCDate() + ' 日 ' +
            two(beijing.getUTCHours()) + ':' + two(beijing.getUTCMinutes()) + '（北京时间）';
    }
    function elem(id) { return shadow.getElementById(id); }
    function clickSite(event) {
        var link = event.target.closest('a');
        if (!link || !/^https:\/\/vh-atelier\.xyz\/pro\//.test(link.href)) return;
        if (window.cep && window.cep.util && window.cep.util.openURLInDefaultBrowser) {
            event.preventDefault();
            try {
                var code = window.cep.util.openURLInDefaultBrowser(link.href);
                if (!code) return;
            } catch (ignored) {}
            elem('address').hidden = false;
            elem('address').textContent = '请用浏览器打开 ' + link.href;
        }
    }
    function draw(next) {
        mode=next;
        lastDisplay='';
        var full = next === 'notice' || next === 'expired';
        var finalView = next === 'expired';
        document.documentElement.setAttribute('data-vh-legacy-ui', next);
        host.hidden = !next;
        if (full && document.body && document.body.contains(document.activeElement) && document.activeElement.blur) {
            try { document.activeElement.blur(); } catch (ignored) {}
        }
        if (document.body && 'inert' in document.body) document.body.inert=full;
        if (!next) return;
        elem('mini').hidden = full;
        elem('panel').hidden = !full;
        elem('mini').title = cfg.label + '将于 ' + label() + ' 停用，点击查看升级指引';
        if (!full) return;
        elem('edition').textContent = cfg.label + (finalView ? '已停用' : '即将停用');
        elem('summary').textContent = finalView ?
            '两天升级期已结束。请安装新版后继续使用。已安装新版可直接按第 3 步打开。' :
            '到期后将无法继续使用旧版。请提前下载完整安装包，保存工程并退出 PR 后再安装。';
        elem('later').hidden = finalView;
        elem('guideSteps').hidden = !finalView;
        elem('timerBlock').hidden = finalView;
        elem('system').hidden = !finalView;
        elem('activate').hidden = finalView;
        elem('stopDate').textContent = '截止时间　' + label();
        elem('address').hidden = true;
        elem('panel').scrollTop = 0;
        if (finalView) rememberTime();
    }
    function update() {
        if (!mounted) return;
        var now = clock();
        var phase = stage(now);
        if (guide && phase !== 3) {
            if (Date.now() >= cfg.end && stored('state') !== 'withdrawn' &&
                (!stored('calibration') || Number(stored('offset')) !== offset)) {
                if (mode !== 'expired') draw('expired');
                elem('summary').textContent = '请校准电脑的日期和时间，并重新打开面板。';
                return;
            }
            location.replace('index.html');
            return;
        }
        var desired = phase === 3 ? 'expired' : phase === 0 ? '' :
            (noticeOpen || !acknowledged) ? 'notice' : 'bar';
        if (mode !== desired) draw(desired);
        if (phase !== 1 && phase !== 2) return;
        var text=left(now);
        if (lastDisplay === text) return;
        lastDisplay=text;
        elem('time').textContent=text;
        elem('miniTime').textContent=text;
        elem('meter').style.width=(Math.min(1,Math.max(0,(cfg.end-now)/(2*day)))*100)+'%';
    }
    function showNotice() {
        noticeOpen=true;
        update();
    }
    function resume() {
        var next=stage(clock());
        if (next === 1 || next === 2) {
            acknowledged=next;
            save('seen',next);
            noticeOpen=false;
            rememberTime();
        }
        update();
    }
    function fromGate(ev) {
        return host && (ev.target === host || (ev.composedPath && ev.composedPath().indexOf(host) >= 0));
    }
    function capture(ev) {
        if (expired() && mode !== 'expired') update();
        if (fromGate(ev)) {
            if (ev.type === 'keydown' || ev.type === 'keyup' || ev.type === 'keypress') ev.stopImmediatePropagation();
            return;
        }
        if (mode !== 'expired' && mode !== 'notice' && !expired()) return;
        if (ev.cancelable) ev.preventDefault();
        ev.stopImmediatePropagation();
    }
    function mount() {
        if (mounted) return;
        mounted=true;
        blockStyle=document.createElement('style');
        blockStyle.textContent =
            'html[data-vh-legacy-ui="expired"] body{display:none!important}' +
            'html[data-vh-legacy-ui="notice"] body{visibility:hidden!important;pointer-events:none!important}' +
            'html[data-vh-legacy-ui="bar"] body{padding-top:46px!important}' +
            'html[data-vh-legacy-ui="bar"] .top-head{top:32px!important}' +
            'html[data-vh-legacy-ui="bar"] .ws-groups{top:calc(var(--sticky-top-head,52px) + 32px)!important}' +
            'html[data-vh-legacy-ui="bar"] .tabs.ws-subtabs{top:calc(var(--sticky-top-groups,104px) + 32px)!important}' +
            'html[data-vh-legacy-ui="notice"],html[data-vh-legacy-ui="expired"]{overflow:hidden!important;background:#1b1f26!important}';
        document.head.appendChild(blockStyle);
        host=document.createElement('div');
        host.id='vhLegacyUpgrade';
        host.hidden=true;
        host.style.cssText='position:fixed!important;left:0!important;top:0!important;width:100%!important;z-index:2147483647!important;margin:0!important;padding:0!important;';
        shadow=host.attachShadow({mode:'open'});
        shadow.innerHTML='<style>'+style+'</style>'+layout;
        shadow.addEventListener('click',clickSite);
        elem('later').addEventListener('click',resume);
        elem('mini').addEventListener('click',showNotice);
        document.documentElement.appendChild(host);
        if (stage(clock()) > acknowledged) noticeOpen=true;
        update();
        sync();
        window.setInterval(update,500);
        window.setInterval(function(){rememberTime();sync();},120000);
        window.addEventListener('online',sync);
        window.addEventListener('pagehide',rememberTime);
        function awake() {
            update();
            if (timerNow()-lastAction>30000) {lastAction=timerNow();sync();}
        }
        window.addEventListener('focus',awake,true);
        window.addEventListener('pageshow',awake);
        document.addEventListener('visibilitychange',awake);
    }
    ['keydown','keyup','keypress','pointerdown','pointerup','mousedown','mouseup','click','dblclick',
     'contextmenu','wheel','dragstart','dragenter','dragover','drop','change','submit','touchstart','touchend'].forEach(function (name) {
        window.addEventListener(name,capture,{capture:true,passive:false});
    });
    if (!guide && expired()) {
        // Only a fresh startup navigates. A running editor keeps its existing work.
        var noBoot=document.createElement('meta');
        noBoot.httpEquiv='Content-Security-Policy';
        noBoot.content="script-src 'none'; frame-src 'none'; object-src 'none'";
        document.head.appendChild(noBoot);
        location.replace('legacy-upgrade.html');
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',mount);
    else mount();
})({"id":"premiere-legacy-202612","product":"com.vh.subtitle","branch":"vh-subtitle","start":1798344900000,"end":1798517700000,"label":"独立字幕版"},"<button id=\"mini\" type=\"button\" hidden><span>旧版停用倒计时　<b id=\"miniTime\"></b></span><strong>立即升级 ↗</strong></button>\n<main class=\"stage\" id=\"panel\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"heading\" hidden>\n<article class=\"notice\" aria-labelledby=\"heading\">\n <div class=\"inside\">\n  <header class=\"identity\">\n   <div class=\"brand\"><svg aria-hidden=\"true\" width=\"27\" height=\"24\" viewBox=\"0 0 32 28\"><path fill=\"#6dabfb\" d=\"M0 1h9l12 26h-9z\"/><path fill=\"#59d3bb\" d=\"M23 1h9L20 27h-9z\"/><path fill=\"#fff\" d=\"M14 0v8l6-4z\"/></svg><span>Atelier <span>Pro</span></span></div>\n   <span class=\"host\"><b aria-hidden=\"true\">Pr</b> Premiere Pro</span>\n  </header>\n  <svg class=\"track\" aria-hidden=\"true\" viewBox=\"0 0 360 34\" preserveAspectRatio=\"none\">\n   <defs><pattern id=\"ticks\" width=\"24\" height=\"8\" patternUnits=\"userSpaceOnUse\"><path stroke=\"#59646f\" d=\"M.5 0v7m6-7v3m6-3v3m6-3v3\"/></pattern></defs>\n   <rect width=\"360\" height=\"8\" fill=\"url(#ticks)\"/>\n   <g fill=\"#48515d\"><rect y=\"11\" width=\"58\" height=\"9\" rx=\"2\"/><rect x=\"61\" y=\"11\" width=\"34\" height=\"9\" rx=\"2\"/><rect x=\"98\" y=\"11\" width=\"44\" height=\"9\" rx=\"2\"/><rect x=\"23\" y=\"23\" width=\"119\" height=\"8\" rx=\"2\"/></g>\n   <path d=\"M147 0h12v5l-6 5-6-5z\" fill=\"#8ce8ce\"/><path d=\"M153 8v26\" stroke=\"#8ce8ce\" stroke-width=\"1.5\"/>\n   <g fill=\"#507ea9\"><rect x=\"164\" y=\"11\" width=\"81\" height=\"9\" rx=\"2\"/><rect x=\"248\" y=\"11\" width=\"32\" height=\"9\" rx=\"2\"/><rect x=\"283\" y=\"11\" width=\"77\" height=\"9\" rx=\"2\"/></g>\n   <g fill=\"#458d80\"><rect x=\"164\" y=\"23\" width=\"49\" height=\"8\" rx=\"2\"/><rect x=\"216\" y=\"23\" width=\"99\" height=\"8\" rx=\"2\"/><rect x=\"318\" y=\"23\" width=\"42\" height=\"8\" rx=\"2\"/></g>\n  </svg>\n  <div class=\"label\" id=\"edition\">旧版插件已停用</div>\n  <h1 id=\"heading\">请升级至 Atelier Pro</h1>\n  <p class=\"explain\" id=\"summary\">两天升级期已结束。请安装新版后继续使用。已安装新版可直接按第 3 步打开。</p>\n  <section class=\"clock-box\" id=\"timerBlock\">\n   <p>距离旧版停用还剩</p>\n   <time id=\"time\"></time>\n   <small id=\"stopDate\"></small>\n   <div class=\"meter\" aria-hidden=\"true\"><i id=\"meter\"></i></div>\n  </section>\n  <a class=\"cta\" id=\"primary\" href=\"https://vh-atelier.xyz/pro/?get=pr#download\" target=\"_blank\" rel=\"noopener noreferrer\"><span>前往官网下载 PR 版</span><svg aria-hidden=\"true\" width=\"17\" height=\"17\" viewBox=\"0 0 20 20\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M5 15 15 5M5 5h10v10\"/></svg></a>\n  <button type=\"button\" id=\"later\">继续使用旧版</button>\n  <p class=\"platform\" id=\"activate\">未开通 PR 版？请在「<a href=\"https://vh-atelier.xyz/pro/?account=1\" target=\"_blank\" rel=\"noopener noreferrer\">我的账号</a>」中激活。</p>\n  <div id=\"address\" hidden></div>\n  <p class=\"platform\" id=\"system\">Windows 64 位 · 需登录官网账号</p>\n  <ol class=\"steps\" id=\"guideSteps\">\n   <li><strong>登录官网，下载 PR 版完整安装包</strong><span>未开通 PR 版？请在「<a href=\"https://vh-atelier.xyz/pro/?account=1\" target=\"_blank\" rel=\"noopener noreferrer\">我的账号</a>」中激活。</span></li>\n   <li><strong>退出 Premiere Pro 后运行安装包</strong><span>请先保存工程，等导出完成再退出。</span></li>\n   <li><strong>重新打开工程，进入新版</strong><span>窗口 → 扩展 → <strong>vh-Atelier Pro</strong></span></li>\n  </ol>\n </div>\n <footer class=\"help\">\n  <a href=\"https://vh-atelier.xyz/pro/premiere.html#first\" target=\"_blank\" rel=\"noopener noreferrer\">查看安装指南</a>\n  <a href=\"https://vh-atelier.xyz/pro/support.html#wechat\" target=\"_blank\" rel=\"noopener noreferrer\">联系技术支持 ↗</a>\n </footer>\n</article>\n</main>\n","*{box-sizing:border-box}\n:host{color-scheme:dark}\n.stage{margin:0;background:#111419;color:#f4f6fb;font:14px/1.65 \"Segoe UI\",\"Microsoft YaHei UI\",\"Microsoft YaHei\",sans-serif;overflow-wrap:anywhere}\na{color:#88dcca;text-underline-offset:4px}\na:hover{color:#c0f5e8}\na:focus-visible,summary:focus-visible,button:focus-visible{outline:3px solid #89c0ff;outline-offset:4px}\n.stage{display:grid;height:100vh;place-items:safe center;overflow:auto;padding:clamp(12px,4vw,42px)}\n.notice{width:100%;max-width:436px;background:#1b1f26;border:1px solid #343a43;border-radius:18px;box-shadow:0 20px 60px #05050830}\n.inside{padding:26px 28px 23px}\n.identity,.brand,.label,.cta,.help,.host{display:flex;align-items:center}\n.identity,.help{justify-content:space-between;gap:10px;flex-wrap:wrap}\n.brand{font-size:18px;line-height:1.4;font-weight:650;letter-spacing:-.4px;gap:8px}\n.brand span span{color:#74ddc4}\n.host{gap:6px;font-size:12px;color:#bec5d0}\n.host b{font-size:12px;padding:0 4px;background:#161438;color:#b7afff;border-radius:4px}\n.track{display:block;width:100%;height:34px;margin:21px 0 20px}\n.label{gap:8px;color:#efc88e;font-size:12px;font-weight:600}\n.label:before{content:\"\";width:6px;height:6px;border-radius:50%;background:#efc88e}\n.notice h1,.notice h2{font-size:25px;line-height:1.4;margin:6px 0 8px;letter-spacing:-.6px}\n.explain{color:#c1c9d4;margin:0;line-height:1.75;text-wrap:pretty}\n.cta{margin-top:19px;padding:11px 12px;justify-content:center;gap:8px;color:#0e2420;background:#7cdec6;border-radius:8px;font-weight:700;text-decoration:none;font-size:15px;line-height:1.55;text-align:center}\n.cta:hover{color:#0a221d;background:#9bead7}\n.platform{margin:6px 0 0;text-align:center;color:#a2abba;font-size:12px}\n.steps{padding:0;margin:21px 0 0;list-style:none;counter-reset:guide}\n.steps li{counter-increment:guide;position:relative;padding-left:29px;color:#c9cfd9;font-size:13px}\n.steps li+li{margin-top:12px}\n.steps li:before{content:counter(guide);position:absolute;left:0;top:1px;border:1px solid #49525f;border-radius:50%;width:18px;line-height:18px;font:600 11px/18px \"Segoe UI\",sans-serif;text-align:center;color:#e1e7ed}\n.steps strong{color:#f3f6fa;font-weight:600}\n.steps li span{display:block;text-wrap:pretty}\n.help{padding:15px 28px 17px;border-top:1px solid #343a43;font-size:13px}\n.help a{text-decoration:none}\n.help a:hover{text-decoration:underline}\n.help a:last-child{color:#c3cad4}\n@media(max-width:470px){\n .stage{padding:0;height:100vh;background:#1b1f26;align-items:start}\n .notice{max-width:none;border:0;border-radius:0;box-shadow:none}\n .inside{padding:22px 20px}\n .help{padding:15px 20px 18px}\n .notice h1,.notice h2{font-size:23px}\n}\n@media(max-width:340px),(max-height:540px){\n .inside{padding:16px}\n .brand{font-size:16px;gap:6px}\n .host{font-size:11px}\n .track{height:24px;margin:12px 0}\n .notice h1,.notice h2{font-size:21px}\n .help{padding:12px 16px}\n .steps{margin-top:16px}\n .cta{margin-top:13px}\n}\n[hidden]{display:none!important}\n.notice h1,.explain{margin-block-start:0}\n.notice h1{margin:6px 0 8px}\n.explain{margin:0}\nbutton{cursor:pointer;font:inherit;box-sizing:border-box}\n.stage{width:100vw;justify-items:center;align-items:start}\n@media(min-height:705px) and (min-width:471px){.stage{align-items:center}}\n.clock-box{padding:12px 15px 13px;margin-top:16px;background:#242b33;border-radius:10px;border:1px solid #39434e}\n.clock-box p{color:#ccd2db;font-size:13px;margin:0}\n.clock-box time{display:block;color:#f9d9a7;font:600 32px/1.25 \"Segoe UI\",sans-serif;letter-spacing:1.2px;margin:0 0 4px;font-variant-numeric:tabular-nums}\n.clock-box small{color:#cdd5df;font-size:12px}\n.meter{height:3px;background:#444b56;margin-top:10px;border-radius:3px;overflow:hidden}\n.meter i{display:block;background:#f1c17d;height:100%;border-radius:3px}\n#later{width:100%;margin-top:10px;padding:8px;border-radius:7px;background:#272e38;color:#e0e6eb;border:1px solid #475261}\n#later:hover{background:#323b48}\n#address{margin-top:10px;font-size:13px;user-select:text;overflow-wrap:anywhere}\n#mini{width:100%;height:32px;display:flex;align-items:center;justify-content:space-between;gap:5px;white-space:nowrap;\n padding:0 12px;border:0;border-bottom:1px solid #63513b;background:#372f25;color:#f6d9ad;\n font:12px \"Segoe UI\",\"Microsoft YaHei UI\",sans-serif;text-align:left;overflow:hidden}\n#mini b{font-variant-numeric:tabular-nums;letter-spacing:.3px}\n#mini strong{font-size:12px;color:#f6ddb7;text-decoration:underline;text-underline-offset:2px}\n#mini:hover{background:#4c4030}\n@media(max-width:285px){#mini,#mini strong{padding:0 3px;font-size:11px}.clock-box time{font-size:27px}}\n@media(max-height:555px){.track{display:none}.label{margin-top:12px}.clock-box{margin-top:10px;padding:8px 12px}.clock-box time{font-size:26px}.inside{padding:12px 16px}.cta{padding:8px}.notice h1{margin:3px 0;font-size:20px}}\n");
