/* 声轨面板 · 原生实现（主体文档 + CSS 前缀隔离，参照 SoundTrack 网页版视觉） */
(function () {
'use strict';
var API = 'http://47.122.108.231:5000';
var DL_DIR_KEY = 'soundtrack_dl_dir';
var host = document.getElementById('panel-soundtrack');
if (!host) return;
if (host.dataset.stReady === '1') return;
host.dataset.stReady = '1';
var root = host;
var CSS = "#panel-soundtrack{\n  --ink:#14121b; --ink-2:#1b1826; --ink-3:#241f31; --ink-4:#2d2740;\n  --line:rgba(255,255,255,.07); --line-2:rgba(255,255,255,.12);\n  --text:#ECE6F7; --muted:#8a82a3; --muted-2:#5f5879;\n  --amber:#FFB46B; --coral:#FF6B9D; --mint:#5FE3C0;\n  --grad:linear-gradient(100deg,var(--amber),var(--coral));\n  --player-h:88px;\n  --font-d:'Space Grotesk',sans-serif;\n  --font-b:'Inter',sans-serif;\n  --font-m:'JetBrains Mono',monospace;\n}\n#panel-soundtrack, #panel-soundtrack *{box-sizing:border-box;margin:0;padding:0}\n#panel-soundtrack .st-app{\n  font-family:var(--font-b); color:var(--text); background:var(--ink);\n  -webkit-font-smoothing:antialiased; overflow:hidden;\n  background-image:\n    radial-gradient(900px 500px at 78% -8%, rgba(255,107,157,.10), transparent 60%),\n    radial-gradient(800px 600px at 0% 0%, rgba(255,180,107,.07), transparent 55%);\n}\n#panel-soundtrack .grain{position:absolute;inset:0;pointer-events:none;z-index:1;opacity:.035;mix-blend-mode:overlay;\n  background-image:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\");}\n#panel-soundtrack button{font-family:inherit;cursor:pointer;border:none;background:none;color:inherit}\n#panel-soundtrack ::-webkit-scrollbar{width:10px;height:10px}\n#panel-soundtrack ::-webkit-scrollbar-thumb{background:var(--ink-4);border-radius:10px;border:3px solid transparent;background-clip:content-box}\n#panel-soundtrack ::-webkit-scrollbar-track{background:transparent}\n#panel-soundtrack .st-app{display:grid;grid-template-rows:auto auto 1fr var(--player-h);height:100%}\n#panel-soundtrack .topbar{display:flex;align-items:center;gap:28px;padding:18px 30px 14px;position:relative;z-index:3}\n#panel-soundtrack .brand{display:flex;align-items:center;gap:14px;flex-shrink:0}\n#panel-soundtrack .brand-mark{display:flex;align-items:flex-end;gap:3px;height:30px;width:34px}\n#panel-soundtrack .brand-mark span{flex:1;background:var(--grad);border-radius:2px;height:40%;\n  animation:eq 1.1s ease-in-out infinite}\n#panel-soundtrack .brand-mark span:nth-child(1){animation-delay:0s;height:55%}\n#panel-soundtrack .brand-mark span:nth-child(2){animation-delay:.15s;height:90%}\n#panel-soundtrack .brand-mark span:nth-child(3){animation-delay:.3s;height:35%}\n#panel-soundtrack .brand-mark span:nth-child(4){animation-delay:.45s;height:75%}\n#panel-soundtrack .brand-mark span:nth-child(5){animation-delay:.6s;height:50%}\n#panel-soundtrack @keyframes eq{0%,100%{transform:scaleY(.4)}50%{transform:scaleY(1)}}\n#panel-soundtrack .brand-mark span{transform-origin:bottom}\n#panel-soundtrack .brand-text h1{font-family:var(--font-d);font-weight:700;font-size:22px;letter-spacing:1px;line-height:1}\n#panel-soundtrack .brand-text p{font-family:var(--font-m);font-size:10.5px;color:var(--muted);letter-spacing:.5px;margin-top:4px}\n#panel-soundtrack .search{flex:1;max-width:620px;margin-left:auto;display:flex;align-items:center;gap:10px;\n  background:var(--ink-2);border:1px solid var(--line);border-radius:14px;padding:7px 8px 7px 16px;\n  transition:border-color .2s,box-shadow .2s}\n#panel-soundtrack .search:focus-within{border-color:var(--line-2);box-shadow:0 0 0 4px rgba(255,107,157,.08)}\n#panel-soundtrack .search-icon{color:var(--muted);flex-shrink:0}\n#panel-soundtrack .search input{flex:1;background:none;border:none;outline:none;color:var(--text);font-size:15px;font-family:var(--font-b)}\n#panel-soundtrack .search input::placeholder{color:var(--muted-2)}\n#panel-soundtrack .search button{background:var(--grad);color:#1a1020;font-weight:600;font-size:14px;\n  padding:9px 22px;border-radius:9px;letter-spacing:.5px;transition:transform .12s,filter .2s}\n#panel-soundtrack .search button:hover{filter:brightness(1.08)}\n#panel-soundtrack .search button:active{transform:scale(.96)}\n#panel-soundtrack .search button:disabled{filter:grayscale(.4) brightness(.7);cursor:wait}\n#panel-soundtrack .sourcebar{display:flex;align-items:center;gap:14px;padding:0 30px 16px;position:relative;z-index:3}\n#panel-soundtrack .sourcebar-label{font-family:var(--font-m);font-size:10.5px;letter-spacing:1.5px;text-transform:uppercase;color:var(--muted-2)}\n#panel-soundtrack .chips{display:flex;gap:8px;flex-wrap:wrap}\n#panel-soundtrack .chip{display:flex;align-items:center;gap:7px;padding:6px 13px;border-radius:20px;\n  background:var(--ink-2);border:1px solid var(--line);font-size:13px;color:var(--muted);\n  transition:all .16s;user-select:none}\n#panel-soundtrack .chip:hover{color:var(--text);border-color:var(--line-2)}\n#panel-soundtrack .chip .dot{width:7px;height:7px;border-radius:50%;background:var(--muted-2);transition:all .16s}\n#panel-soundtrack .chip.on{color:var(--text);border-color:transparent;background:var(--ink-4)}\n#panel-soundtrack .chip.on .dot{background:var(--mint);box-shadow:0 0 8px var(--mint)}\n#panel-soundtrack .sourcebar-hint{margin-left:auto;font-family:var(--font-m);font-size:11.5px;color:var(--muted);\n  display:flex;align-items:center;gap:8px;min-height:16px}\n#panel-soundtrack .sourcebar-hint .spin{width:11px;height:11px;border:2px solid var(--line-2);border-top-color:var(--coral);\n  border-radius:50%;animation:spin .7s linear infinite}\n#panel-soundtrack @keyframes spin{to{transform:rotate(360deg)}}\n#panel-soundtrack .results-wrap{overflow-y:auto;padding:0 18px 30px;position:relative;z-index:2}\n#panel-soundtrack .results-head,\n#panel-soundtrack .row{display:grid;\n  grid-template-columns:52px minmax(160px,1.6fr) minmax(80px,1fr) 64px 78px 88px 96px;\n  align-items:center;gap:14px;padding:0 14px}\n#panel-soundtrack .results-head{position:sticky;top:0;background:linear-gradient(var(--ink),var(--ink) 70%,transparent);\n  padding-top:6px;padding-bottom:12px;z-index:2;\n  font-family:var(--font-m);font-size:10px;letter-spacing:1.5px;text-transform:uppercase;color:var(--muted-2)}\n#panel-soundtrack .col-dur,\n#panel-soundtrack .col-size{text-align:right}\n#panel-soundtrack .results{list-style:none;display:flex;flex-direction:column;gap:2px}\n#panel-soundtrack .row{height:60px;border-radius:12px;transition:background .15s;cursor:default;\n  animation:reveal .42s cubic-bezier(.2,.7,.3,1) both}\n#panel-soundtrack @keyframes reveal{from{opacity:0;transform:translateY(9px)}to{opacity:1;transform:none}}\n#panel-soundtrack .row:hover{background:var(--ink-2)}\n#panel-soundtrack .row.playing{background:linear-gradient(90deg,rgba(255,107,157,.10),rgba(255,180,107,.04));\n  box-shadow:inset 2px 0 0 var(--coral)}\n#panel-soundtrack .r-cover{width:44px;height:44px;border-radius:8px;background:var(--ink-3);overflow:hidden;position:relative;flex-shrink:0}\n#panel-soundtrack .r-cover img{width:100%;height:100%;object-fit:cover;display:block}\n#panel-soundtrack .r-cover .ph{position:absolute;inset:0;display:grid;place-items:center;color:var(--muted-2);font-size:18px}\n#panel-soundtrack .r-cover .eq{position:absolute;inset:0;display:none;align-items:center;justify-content:center;gap:2px;background:rgba(20,15,30,.55)}\n#panel-soundtrack .row.playing .r-cover .eq{display:flex}\n#panel-soundtrack .row.playing .r-cover .ph,\n#panel-soundtrack .row.playing .r-cover img{filter:brightness(.5)}\n#panel-soundtrack .r-cover .eq i{width:3px;height:40%;background:var(--coral);border-radius:2px;animation:eq .9s ease-in-out infinite;transform-origin:bottom}\n#panel-soundtrack .r-cover .eq i:nth-child(2){animation-delay:.2s}\n#panel-soundtrack .r-cover .eq i:nth-child(3){animation-delay:.4s}\n#panel-soundtrack .r-title{min-width:0}\n#panel-soundtrack .r-title .name{font-weight:500;font-size:14.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n#panel-soundtrack .r-title .artist{font-size:12.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}\n#panel-soundtrack .r-album{font-size:13px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n#panel-soundtrack .r-dur,\n#panel-soundtrack .r-size{font-family:var(--font-m);font-size:12px;color:var(--muted);text-align:right}\n#panel-soundtrack .r-size.lossless{color:var(--mint)}\n#panel-soundtrack .r-src{font-family:var(--font-m);font-size:10px;letter-spacing:.5px}\n#panel-soundtrack .r-src .tag{padding:3px 8px;border-radius:6px;background:var(--ink-3);color:var(--muted);text-transform:uppercase}\n#panel-soundtrack .r-act{display:flex;gap:6px;justify-content:flex-end;opacity:0;transition:opacity .15s}\n#panel-soundtrack .row:hover .r-act,\n#panel-soundtrack .row.playing .r-act{opacity:1}\n#panel-soundtrack .r-act button{width:32px;height:32px;border-radius:9px;background:var(--ink-3);color:var(--text);\n  display:grid;place-items:center;transition:all .14s}\n#panel-soundtrack .r-act button:hover{background:var(--ink-4)}\n#panel-soundtrack .r-act .a-play:hover{background:var(--grad);color:#1a1020}\n#panel-soundtrack .r-act .a-dl.busy{pointer-events:none}\n#panel-soundtrack .r-act .a-dl.busy svg{animation:spin .8s linear infinite}\n#panel-soundtrack .placeholder{display:flex;flex-direction:column;align-items:center;justify-content:center;\n  text-align:center;padding:8vh 20px;color:var(--muted)}\n#panel-soundtrack .placeholder-viz{display:flex;align-items:flex-end;gap:5px;height:54px;margin-bottom:26px}\n#panel-soundtrack .placeholder-viz span{width:6px;background:var(--grad);border-radius:3px;opacity:.65;\n  animation:eq 1.3s ease-in-out infinite;transform-origin:bottom}\n#panel-soundtrack .placeholder-viz span:nth-child(1){height:30%;animation-delay:0s}\n#panel-soundtrack .placeholder-viz span:nth-child(2){height:65%;animation-delay:.1s}\n#panel-soundtrack .placeholder-viz span:nth-child(3){height:95%;animation-delay:.2s}\n#panel-soundtrack .placeholder-viz span:nth-child(4){height:50%;animation-delay:.3s}\n#panel-soundtrack .placeholder-viz span:nth-child(5){height:80%;animation-delay:.4s}\n#panel-soundtrack .placeholder-viz span:nth-child(6){height:40%;animation-delay:.5s}\n#panel-soundtrack .placeholder-viz span:nth-child(7){height:60%;animation-delay:.6s}\n#panel-soundtrack .placeholder h2{font-family:var(--font-d);font-weight:600;font-size:24px;color:var(--text);margin-bottom:10px}\n#panel-soundtrack .placeholder p{font-size:14px;max-width:380px;line-height:1.6}\n#panel-soundtrack .player{display:grid;grid-template-columns:minmax(220px,1fr) minmax(360px,1.6fr) minmax(220px,1fr);\n  align-items:center;gap:24px;padding:0 26px;background:rgba(20,18,30,.86);\n  backdrop-filter:blur(20px);border-top:1px solid var(--line);position:relative;z-index:4}\n#panel-soundtrack .player[data-empty=\"true\"] .np-center,\n#panel-soundtrack .player[data-empty=\"true\"] .np-right{opacity:.4;pointer-events:none}\n#panel-soundtrack .np-meta{display:flex;align-items:center;gap:13px;min-width:0}\n#panel-soundtrack .np-cover{width:52px;height:52px;border-radius:10px;overflow:hidden;background:var(--ink-3);flex-shrink:0;\n  box-shadow:0 6px 20px rgba(0,0,0,.4)}\n#panel-soundtrack .np-cover img{width:100%;height:100%;object-fit:cover;display:block}\n#panel-soundtrack .np-cover-fallback{width:100%;height:100%;display:grid;place-items:center;color:var(--muted-2);font-size:22px}\n#panel-soundtrack .np-text{min-width:0}\n#panel-soundtrack .np-title{font-weight:600;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n#panel-soundtrack .np-artist{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:3px}\n#panel-soundtrack .np-lyric-btn{width:30px;height:30px;border-radius:8px;border:1px solid var(--line);\n  font-family:var(--font-d);font-size:13px;color:var(--muted);flex-shrink:0;transition:all .15s}\n#panel-soundtrack .np-lyric-btn:hover,\n#panel-soundtrack .np-lyric-btn.on{color:var(--text);border-color:var(--coral);background:rgba(255,107,157,.12)}\n#panel-soundtrack .np-center{display:flex;flex-direction:column;align-items:center;gap:9px}\n#panel-soundtrack .transport{display:flex;align-items:center;gap:16px}\n#panel-soundtrack .t-btn{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;color:var(--muted);transition:all .14s}\n#panel-soundtrack .t-btn:hover{color:var(--text);transform:scale(1.08)}\n#panel-soundtrack .t-btn.play{width:46px;height:46px;background:var(--grad);color:#1a1020;box-shadow:0 4px 18px rgba(255,107,157,.35)}\n#panel-soundtrack .t-btn.play:hover{filter:brightness(1.08);transform:scale(1.05)}\n#panel-soundtrack .seek{display:flex;align-items:center;gap:11px;width:100%}\n#panel-soundtrack .time{font-family:var(--font-m);font-size:11px;color:var(--muted);min-width:36px}\n#panel-soundtrack .time:last-child{text-align:right}\n#panel-soundtrack .seek-track{flex:1;height:5px;background:var(--ink-4);border-radius:3px;position:relative;cursor:pointer}\n#panel-soundtrack .seek-fill{position:absolute;left:0;top:0;bottom:0;width:0;background:var(--grad);border-radius:3px}\n#panel-soundtrack .seek-knob{position:absolute;top:50%;left:0;width:12px;height:12px;border-radius:50%;background:#fff;\n  transform:translate(-50%,-50%) scale(0);transition:transform .12s;box-shadow:0 1px 6px rgba(0,0,0,.5)}\n#panel-soundtrack .seek-track:hover .seek-knob{transform:translate(-50%,-50%) scale(1)}\n#panel-soundtrack .np-right{display:flex;align-items:center;gap:18px;justify-content:flex-end}\n#panel-soundtrack .viz{width:220px;height:44px}\n#panel-soundtrack .vol{display:flex;align-items:center;gap:8px;color:var(--muted)}\n#panel-soundtrack .vol-track{width:78px;height:5px;background:var(--ink-4);border-radius:3px;position:relative;cursor:pointer}\n#panel-soundtrack .vol-fill{position:absolute;left:0;top:0;bottom:0;width:75%;background:var(--muted);border-radius:3px}\n#panel-soundtrack .vol:hover .vol-fill{background:var(--text)}\n#panel-soundtrack .lyrics-panel,\n#panel-soundtrack .dl-drawer{position:fixed;top:0;bottom:var(--player-h);width:340px;background:var(--ink-2);\n  border-left:1px solid var(--line);z-index:6;display:flex;flex-direction:column;\n  transform:translateX(100%);transition:transform .3s cubic-bezier(.4,0,.2,1)}\n#panel-soundtrack .lyrics-panel{right:0}\n#panel-soundtrack .dl-drawer{right:0}\n#panel-soundtrack .lyrics-panel.open,\n#panel-soundtrack .dl-drawer.open{transform:none;box-shadow:-20px 0 50px rgba(0,0,0,.4)}\n#panel-soundtrack .lyrics-head,\n#panel-soundtrack .dl-head{display:flex;align-items:center;justify-content:space-between;padding:22px 24px 14px;\n  font-family:var(--font-d);font-weight:600;font-size:16px}\n#panel-soundtrack .lyrics-head button,\n#panel-soundtrack .dl-head button{font-size:16px;color:var(--muted);width:28px;height:28px;border-radius:8px}\n#panel-soundtrack .lyrics-head button:hover,\n#panel-soundtrack .dl-head button:hover{color:var(--text);background:var(--ink-3)}\n#panel-soundtrack .lyrics-scroll{flex:1;overflow-y:auto;padding:20px 26px 40px;scroll-behavior:smooth}\n#panel-soundtrack .lyrics-scroll .lr{font-size:15px;line-height:1.5;color:var(--muted-2);padding:9px 0;transition:color .25s,transform .25s;transform-origin:left}\n#panel-soundtrack .lyrics-scroll .lr.active{color:var(--text);font-weight:600;transform:scale(1.04)}\n#panel-soundtrack .lyrics-scroll .empty{color:var(--muted-2);font-size:14px;margin-top:30px;text-align:center}\n#panel-soundtrack .dl-list{list-style:none;flex:1;overflow-y:auto;padding:6px 18px 30px;display:flex;flex-direction:column;gap:10px}\n#panel-soundtrack .dl-item{background:var(--ink-3);border-radius:12px;padding:13px 15px}\n#panel-soundtrack .dl-item .dl-name{font-size:13px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n#panel-soundtrack .dl-item .dl-bar{height:5px;background:var(--ink);border-radius:3px;margin:10px 0 7px;overflow:hidden}\n#panel-soundtrack .dl-item .dl-bar i{display:block;height:100%;width:0;background:var(--grad);border-radius:3px;transition:width .25s}\n#panel-soundtrack .dl-item .dl-stat{display:flex;justify-content:space-between;font-family:var(--font-m);font-size:10.5px;color:var(--muted)}\n#panel-soundtrack .dl-item.done .dl-bar i{background:var(--mint)}\n#panel-soundtrack .dl-item.done .dl-stat .s{color:var(--mint)}\n#panel-soundtrack .dl-item.error .dl-bar i{background:#ff5a6e;width:100%!important}\n#panel-soundtrack .dl-item.error .dl-stat .s{color:#ff8a96}\n#panel-soundtrack .dl-item .dl-save{margin-top:9px;font-size:12px;color:var(--mint);font-weight:500;display:inline-block}\n#panel-soundtrack .dl-item .dl-save:hover{text-decoration:underline}\n#panel-soundtrack .dl-empty{color:var(--muted-2);font-size:13px;text-align:center;margin-top:40px}\n#panel-soundtrack .dl-fab{position:absolute;right:22px;bottom:calc(var(--player-h) + 18px);z-index:5;\n  width:48px;height:48px;border-radius:14px;background:var(--ink-3);border:1px solid var(--line);\n  color:var(--text);display:grid;place-items:center;box-shadow:0 8px 24px rgba(0,0,0,.4);transition:all .15s}\n#panel-soundtrack .dl-fab:hover{background:var(--ink-4);transform:translateY(-2px)}\n#panel-soundtrack .dl-fab .badge{position:absolute;top:-5px;right:-5px;min-width:19px;height:19px;padding:0 5px;border-radius:10px;\n  background:var(--grad);color:#1a1020;font-size:11px;font-weight:700;display:none;place-items:center}\n#panel-soundtrack .dl-fab.has .badge{display:grid}\n#panel-soundtrack .toast{position:absolute;left:50%;bottom:calc(var(--player-h) + 24px);transform:translateX(-50%) translateY(20px);\n  background:var(--ink-4);color:var(--text);padding:11px 20px;border-radius:11px;font-size:13.5px;\n  border:1px solid var(--line-2);opacity:0;pointer-events:none;transition:all .3s;z-index:20;box-shadow:0 10px 30px rgba(0,0,0,.4)}\n#panel-soundtrack .toast.show{opacity:1;transform:translateX(-50%)}\n@media (max-width:880px){\n#panel-soundtrack .results-head .col-album,\n#panel-soundtrack .results-head .col-size,\n#panel-soundtrack .r-album,\n#panel-soundtrack .r-size{display:none}\n#panel-soundtrack .results-head,\n#panel-soundtrack .row{grid-template-columns:48px 1fr 56px 80px 84px}\n#panel-soundtrack .np-right{display:none}\n#panel-soundtrack .search button{padding:9px 16px}\n#panel-soundtrack .lyrics-panel,\n#panel-soundtrack .dl-drawer{width:100%}\n}\n@media (prefers-reduced-motion:reduce){\n#panel-soundtrack, #panel-soundtrack *{animation:none!important;transition:none!important}\n}\n\n#panel-soundtrack{overflow:hidden;position:relative}\n#panel-soundtrack .st-app{position:relative;overflow:hidden;width:100%;max-width:100%;min-width:0;box-sizing:border-box;height:100%}\n#panel-soundtrack .st-app > *{min-width:0;max-width:100%}\n#panel-soundtrack .topbar{flex-wrap:wrap;gap:10px;padding:14px 16px}\n#panel-soundtrack .brand{flex-shrink:1;min-width:0}\n#panel-soundtrack .brand-text{min-width:0}\n#panel-soundtrack .brand-text p{display:none}\n#panel-soundtrack .search{flex:1 1 100%;max-width:none;margin-left:0;min-width:0;padding:6px 6px 6px 12px}\n#panel-soundtrack .search input{min-width:0}\n#panel-soundtrack .dl-drawer,#panel-soundtrack .lyrics-panel{position:absolute;top:0;bottom:var(--player-h);right:0;width:min(360px,100%)}\n#panel-soundtrack .dl-fab{position:absolute}\n#panel-soundtrack .toast{position:absolute}\n#panel-soundtrack .grain{position:absolute}\n#panel-soundtrack .player{grid-template-columns:minmax(0,1fr) minmax(0,1.55fr);gap:10px;padding:0 14px}\n#panel-soundtrack .player .np-right{display:none}\n#panel-soundtrack .player .np-meta{min-width:0;overflow:hidden}\n#panel-soundtrack .player .np-title,#panel-soundtrack .player .np-artist{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n#panel-soundtrack .lyrics-head,#panel-soundtrack .dl-head{position:relative;min-height:56px;padding:20px 42px 12px 18px}\n#panel-soundtrack .lyrics-head button,#panel-soundtrack .dl-head button{position:absolute;right:14px;top:50%;transform:translateY(-50%)}\n#panel-soundtrack .lyrics-scroll{padding:18px 22px 40px}\n#panel-soundtrack .lyrics-scroll .lr{padding:8px 0;line-height:1.55}\n#panel-soundtrack .lyrics-scroll .lr.active{transform:none;color:var(--text)}\n#panel-soundtrack .dl-item .dl-stat{overflow:hidden}\n#panel-soundtrack .dl-item .dl-stat .s{white-space:nowrap}\n#panel-soundtrack .ic-pause{display:none}\n#panel-soundtrack .ic-play{display:block}\n";
var HTML = "<div class=\"st-app\"><div class=\"grain\"></div>\n\n<header class=\"topbar\">\n  <div class=\"brand\">\n    <div class=\"brand-mark\" id=\"brandMark\">\n      <span></span><span></span><span></span><span></span><span></span>\n    </div>\n    <div class=\"brand-text\">\n      <h1>声轨</h1>\n      <p>Soundtrack · powered by musicdl</p>\n    </div>\n  </div>\n\n  <form class=\"search\" id=\"searchForm\" autocomplete=\"off\">\n    <svg class=\"search-icon\" viewBox=\"0 0 24 24\" width=\"18\" height=\"18\"><circle cx=\"11\" cy=\"11\" r=\"7\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"/><line x1=\"16.5\" y1=\"16.5\" x2=\"21\" y2=\"21\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\"/></svg>\n    <input id=\"searchInput\" type=\"text\" placeholder=\"搜索歌曲、艺人…\" spellcheck=\"false\">\n    <button type=\"submit\" id=\"searchBtn\">搜索</button>\n  </form>\n</header>\n\n<div class=\"sourcebar\">\n  <span class=\"sourcebar-label\">音乐源</span>\n  <div class=\"chips\" id=\"chips\"></div>\n  <span class=\"sourcebar-hint\" id=\"searchStatus\"></span>\n</div>\n\n<main class=\"results-wrap\">\n  <div class=\"results-head\" id=\"resultsHead\" hidden>\n    <span class=\"col col-cover\"></span>\n    <span class=\"col col-title\">曲目</span>\n    <span class=\"col col-album\">专辑</span>\n    <span class=\"col col-dur\">时长</span>\n    <span class=\"col col-size\">大小</span>\n    <span class=\"col col-src\">来源</span>\n    <span class=\"col col-act\"></span>\n  </div>\n  <ul class=\"results\" id=\"results\"></ul>\n\n  <div class=\"placeholder\" id=\"placeholder\">\n    <div class=\"placeholder-viz\">\n      <span></span><span></span><span></span><span></span><span></span><span></span><span></span>\n    </div>\n    <h2>跨平台搜歌</h2>\n    <p>选择音乐源，输入歌名或歌手。</p>\n  </div>\n</main>\n\n<!-- Lyrics panel -->\n<aside class=\"lyrics-panel\" id=\"lyricsPanel\">\n  <div class=\"lyrics-head\">\n    <span>歌词</span>\n    <button id=\"lyricsClose\" aria-label=\"关闭歌词\">✕</button>\n  </div>\n  <div class=\"lyrics-scroll\" id=\"lyricsScroll\"></div>\n</aside>\n\n<!-- Downloads drawer -->\n<aside class=\"dl-drawer\" id=\"dlDrawer\">\n  <div class=\"dl-head\">\n    <span>下载</span>\n    <button id=\"dlClose\" aria-label=\"关闭下载面板\">✕</button>\n  </div>\n  <ul class=\"dl-list\" id=\"dlList\"></ul>\n</aside>\n\n<!-- Now playing bar -->\n<footer class=\"player\" id=\"player\" data-empty=\"true\">\n  <div class=\"np-meta\">\n    <div class=\"np-cover\" id=\"npCover\"><div class=\"np-cover-fallback\">♪</div></div>\n    <div class=\"np-text\">\n      <div class=\"np-title\" id=\"npTitle\">未在播放</div>\n      <div class=\"np-artist\" id=\"npArtist\">选择一首歌开始</div>\n    </div>\n    <button class=\"np-lyric-btn\" id=\"lyricsToggle\" title=\"歌词\">词</button>\n  </div>\n\n  <div class=\"np-center\">\n    <div class=\"transport\">\n      <button id=\"prevBtn\" class=\"t-btn\" aria-label=\"上一首\"><svg viewBox=\"0 0 24 24\" width=\"20\" height=\"20\"><path d=\"M7 5v14M19 5L9 12l10 7z\" fill=\"currentColor\"/></svg></button>\n      <button id=\"playBtn\" class=\"t-btn play\" aria-label=\"播放/暂停\">\n        <svg class=\"ic-play\" viewBox=\"0 0 24 24\" width=\"22\" height=\"22\"><path d=\"M8 5v14l11-7z\" fill=\"currentColor\"/></svg>\n        <svg class=\"ic-pause\" viewBox=\"0 0 24 24\" width=\"22\" height=\"22\" hidden><path d=\"M7 5h4v14H7zM13 5h4v14h-4z\" fill=\"currentColor\"/></svg>\n      </button>\n      <button id=\"nextBtn\" class=\"t-btn\" aria-label=\"下一首\"><svg viewBox=\"0 0 24 24\" width=\"20\" height=\"20\"><path d=\"M17 5v14M5 5l10 7L5 19z\" fill=\"currentColor\"/></svg></button>\n    </div>\n    <div class=\"seek\">\n      <span class=\"time\" id=\"curTime\">0:00</span>\n      <div class=\"seek-track\" id=\"seekTrack\"><div class=\"seek-fill\" id=\"seekFill\"></div><div class=\"seek-knob\" id=\"seekKnob\"></div></div>\n      <span class=\"time\" id=\"durTime\">0:00</span>\n    </div>\n  </div>\n\n  <div class=\"np-right\">\n    <canvas class=\"viz\" id=\"viz\" width=\"220\" height=\"44\"></canvas>\n    <div class=\"vol\">\n      <svg viewBox=\"0 0 24 24\" width=\"18\" height=\"18\"><path d=\"M4 9v6h4l5 5V4L8 9H4z\" fill=\"currentColor\"/></svg>\n      <div class=\"vol-track\" id=\"volTrack\"><div class=\"vol-fill\" id=\"volFill\"></div></div>\n    </div>\n  </div>\n</footer>\n\n<audio id=\"audio\" crossorigin=\"anonymous\"></audio>\n<div class=\"toast\" id=\"toast\"></div></div>";
(function () {
  var st = document.createElement('style');
  st.id = 'stStyle';
  st.textContent = CSS;
  document.head.appendChild(st);
})();
host.innerHTML = HTML;
function panelVisible() {
  try { return host.offsetParent !== null && !host.classList.contains('at-pane-hidden'); } catch (e) { return true; }
}

'use strict';

/* ------------------------------------------------------------------ */
/* state + refs                                                        */
/* ------------------------------------------------------------------ */
const $ = (s) => root.querySelector(s);
const audio = $('#audio');
const tracks = new Map();          // token -> payload
let queue = [];                    // ordered tokens (play order)
let currentToken = null;
let searchES = null;
let sources = [];

/* ------------------------------------------------------------------ */
/* sources / chips                                                     */
/* ------------------------------------------------------------------ */
let sourceRequest = null;
function ensureSources() {
  if (sources.length) return Promise.resolve(true);
  if (sourceRequest) return sourceRequest;
  setStatus(true, '正在连接音乐源…');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  sourceRequest = loadSources(controller.signal).then(() => {
    setStatus(false, '');
    $('#searchBtn').textContent = '搜索';
    return true;
  }).catch(() => {
    sources = [];
    $('#searchBtn').textContent = '重试';
    setStatus(false, '音乐源连接失败');
    return false;
  }).finally(() => { clearTimeout(timeout); sourceRequest = null; });
  return sourceRequest;
}
async function loadSources(signal) {
  const response = await fetch(API + '/api/sources', {signal});
  if (!response.ok) throw new Error('连接失败');
  const list = await response.json();
  if (!Array.isArray(list) || !list.length) throw new Error('没有可用的音乐源');
  sources = list;
  const wrap = $('#chips');
  wrap.innerHTML = '';
  sources.forEach(src => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip' + (src.default ? ' on' : '');
    chip.dataset.id = src.id;
    const dot = document.createElement('span');
    dot.className = 'dot';
    chip.append(dot, document.createTextNode(src.label));
    chip.onclick = () => {
      chip.classList.toggle('on');
      if (!root.querySelectorAll('.chip.on').length) chip.classList.add('on');
    };
    wrap.appendChild(chip);
  });
  if (!activeSources().length) wrap.firstElementChild.classList.add('on');
}
function activeSources() {
  return [...root.querySelectorAll('.chip.on')].map(c => c.dataset.id);
}

/* ------------------------------------------------------------------ */
/* search (real-time SSE stream)                                       */
/* ------------------------------------------------------------------ */
$('#searchForm').addEventListener('submit', (e) => { e.preventDefault(); runSearch(); });

let searchRevision = 0;
async function runSearch() {
  const ticket = ++searchRevision;
  if (!sources.length && !(await ensureSources())) return;
  if (ticket !== searchRevision) return;
  const q = $('#searchInput').value.trim();
  if (!q) return;
  if (searchES) { searchES.close(); searchES = null; }

  tracks.clear(); queue = [];
  $('#results').innerHTML = '';
  $('#placeholder').hidden = true;
  $('#resultsHead').hidden = false;
  $('#searchBtn').disabled = true;

  const srcs = activeSources();
  const pending = new Set(srcs);
  let count = 0;
  let finished = false;
  setStatus(true, '搜索中…');

  const url = `${API}/api/search?q=${encodeURIComponent(q)}&sources=${srcs.join(',')}`;
  const es = new EventSource(url);
  searchES = es;

  es.addEventListener('result', (ev) => {
    if (es !== searchES) return;
    const t = JSON.parse(ev.data);
    tracks.set(t.token, t);
    queue.push(t.token);
    addRow(t);
    count++;
    setStatus(true, `已找到 ${count} 首…`);
  });
  es.addEventListener('source_start', () => {});
  es.addEventListener('source_done', (ev) => {
    const d = JSON.parse(ev.data);
    pending.delete(d.source);
  });
  es.addEventListener('source_error', (ev) => {
    const d = JSON.parse(ev.data);
    pending.delete(d.source);
  });
  es.addEventListener('done', () => {
    if (es !== searchES) return;
    finished = true;
    es.close(); searchES = null;
    $('#searchBtn').disabled = false;
    if (count === 0) {
      $('#resultsHead').hidden = true;
      $('#placeholder').hidden = false;
      $('#placeholder').querySelector('h2').textContent = '没有找到结果';
      $('#placeholder').querySelector('p').textContent = '换个关键词，或在上方启用更多音乐源。';
      setStatus(false, '');
    } else {
      setStatus(false, `共 ${count} 首`);
    }
  });
  es.onerror = () => {
    if (finished || es !== searchES) return;
    es.close(); searchES = null;
    $('#searchBtn').disabled = false;
    setStatus(false, count ? `共 ${count} 首` : '');
    if (count === 0) {
      $('#resultsHead').hidden = true;
      $('#placeholder').hidden = false;
      $('#placeholder h2').textContent = '搜索连接中断';
      $('#placeholder p').textContent = '关键词已保留，请重新搜索。';
    }
  };
}

function setStatus(busy, text) {
  const el = $('#searchStatus');
  el.innerHTML = (busy ? '<span class="spin"></span>' : '') + (text || '');
}

/* ------------------------------------------------------------------ */
/* result rows                                                         */
/* ------------------------------------------------------------------ */
function addRow(t) {
  const li = document.createElement('li');
  li.className = 'row';
  li.dataset.token = t.token;
  const cover = t.cover_url
    ? `<img src="${API}/api/cover/${encodeURIComponent(t.token)}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='grid'"><span class="ph" style="display:none">♪</span>`
    : `<span class="ph">♪</span>`;
  li.innerHTML = `
    <div class="r-cover">
      ${cover}
      <span class="eq"><i></i><i></i><i></i></span>
    </div>
    <div class="r-title">
      <div class="name">${esc(t.song_name)}</div>
      <div class="artist">${esc(t.singers)}</div>
    </div>
    <div class="r-album">${esc(t.album) || '—'}</div>
    <div class="r-dur">${esc(t.duration) || '—'}</div>
    <div class="r-size ${t.lossless ? 'lossless' : ''}">${esc(t.file_size) || '—'}</div>
    <div class="r-src"><span class="tag">${esc(t.source)}</span></div>
    <div class="r-act">
      <button class="a-play" title="播放">${ICON_PLAY}</button>
      <button class="a-dl" title="下载">${ICON_DL}</button>
    </div>`;
  li.querySelector('.a-play').onclick = (e) => { e.stopPropagation(); play(t.token); };
  li.querySelector('.a-dl').onclick = (e) => { e.stopPropagation(); startDownload(t.token, e.currentTarget); };
  li.ondblclick = () => play(t.token);
  li.setAttribute('draggable', 'true');
  li.addEventListener('dragstart', (e) => {
    const dest = li.dataset.dest;
    if (!dest) { e.preventDefault(); toast('先下载这首，才能拖进时间线'); return; }
    e.dataTransfer.setData('com.adobe.cep.dnd.file.0', dest);
    e.dataTransfer.setData('text/plain', dest);
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.dropEffect = 'copy';
  });
  $('#results').appendChild(li);
}

const ICON_PLAY = `<svg viewBox="0 0 24 24" width="16" height="16"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>`;
const ICON_DL = `<svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 3v10m0 0l-4-4m4 4l4-4M5 19h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ------------------------------------------------------------------ */
/* playback + Web Audio visualizer                                     */
/* ------------------------------------------------------------------ */
let audioCtx = null, analyser = null, srcNode = null, vizData = null, vizRAF = null;

function ensureAudioGraph() {
  if (audioCtx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  audioCtx = new AC();
  srcNode = audioCtx.createMediaElementSource(audio);
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 128;
  analyser.smoothingTimeConstant = 0.8;
  srcNode.connect(analyser);
  analyser.connect(audioCtx.destination);
  vizData = new Uint8Array(analyser.frequencyBinCount);
}


function play(token) {
  const t = tracks.get(token);
  if (!t) return;
  currentToken = token;
  ensureAudioGraph();
  if (audioCtx.state === 'suspended') audioCtx.resume();

  audio.src = `${API}/api/stream/${token}`;
  audio.play().catch(() => toast('无法播放该曲目'));

  // now-playing meta
  $('#player').dataset.empty = 'false';
  $('#npTitle').textContent = t.song_name;
  $('#npArtist').textContent = t.singers;
  const cv = $('#npCover');
  cv.innerHTML = `<div class="np-cover-fallback">♪</div>`;
  if (t.cover_url) {
    const img = new Image();
    img.onload = () => { if (currentToken === token) { cv.innerHTML = ''; cv.appendChild(img); } };
    img.src = `${API}/api/cover/${token}`;
  }

  root.querySelectorAll('.row.playing').forEach(r => r.classList.remove('playing'));
  const row = root.querySelector(`.row[data-token="${token}"]`);
  if (row) row.classList.add('playing');

  loadLyrics(token);
}

function step(dir) {
  if (!currentToken) return;
  const i = queue.indexOf(currentToken);
  const next = queue[i + dir];
  if (next) play(next);
}

$('#playBtn').onclick = () => {
  if (!currentToken) { if (queue.length) play(queue[0]); return; }
  if (audio.paused) { if (audioCtx?.state === 'suspended') audioCtx.resume(); audio.play().catch(() => toast('无法播放该曲目')); }
  else audio.pause();
};
$('#prevBtn').onclick = () => step(-1);
$('#nextBtn').onclick = () => step(1);
audio.addEventListener('ended', () => step(1));
audio.addEventListener('play', () => { syncPlayIcon(true); drawViz(); });
audio.addEventListener('pause', () => syncPlayIcon(false));

function syncPlayIcon(playing) {
  $('.ic-play').hidden = playing;
  $('.ic-pause').hidden = !playing;
  $('.ic-play').style.display = playing ? 'none' : 'block';
  $('.ic-pause').style.display = playing ? 'block' : 'none';
}

/* time + seek */
audio.addEventListener('loadedmetadata', () => { $('#durTime').textContent = fmt(audio.duration); });
audio.addEventListener('timeupdate', () => {
  const d = audio.duration || 0, c = audio.currentTime || 0;
  $('#curTime').textContent = fmt(c);
  const p = d ? (c / d) * 100 : 0;
  $('#seekFill').style.width = p + '%';
  $('#seekKnob').style.left = p + '%';
  syncLyric(c);
});
function fmt(s) { if (!isFinite(s)) return '0:00'; s = Math.floor(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

dragControl($('#seekTrack'), (ratio) => { if (audio.duration) audio.currentTime = ratio * audio.duration; });
const volFill = $('#volFill');
audio.volume = 0.75;
dragControl($('#volTrack'), (ratio) => { audio.volume = ratio; volFill.style.width = (ratio * 100) + '%'; });

function dragControl(track, onSet) {
  const handle = (e) => {
    const rect = track.getBoundingClientRect();
    const x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
    onSet(Math.min(1, Math.max(0, x / rect.width)));
  };
  let dragging = false;
  const down = (e) => { dragging = true; handle(e); e.preventDefault(); };
  track.addEventListener('mousedown', down);
  track.addEventListener('touchstart', down, { passive: false });
  window.addEventListener('mousemove', (e) => dragging && handle(e));
  window.addEventListener('touchmove', (e) => dragging && handle(e), { passive: false });
  window.addEventListener('mouseup', () => dragging = false);
  window.addEventListener('touchend', () => dragging = false);
}

/* visualizer */
function drawViz() {
  if (vizRAF !== null || audio.paused || !panelVisible()) return;
  const canvas = $('#viz'), ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.width = 220 * dpr, H = canvas.height = 44 * dpr;
  const render = () => {
    if (audio.paused || !panelVisible()) { vizRAF = null; return; }
    vizRAF = requestAnimationFrame(render);
    ctx.clearRect(0, 0, W, H);
    const bars = 40;
    let data;
    if (analyser && !audio.paused) { analyser.getByteFrequencyData(vizData); data = vizData; }
    const grad = ctx.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, '#FFB46B'); grad.addColorStop(1, '#FF6B9D');
    ctx.fillStyle = grad;
    const gap = 2 * dpr, bw = (W - gap * (bars - 1)) / bars;
    for (let i = 0; i < bars; i++) {
      let v;
      if (data) { v = (data[Math.floor(i * data.length / bars)] / 255); }
      else { v = 0.06 + 0.04 * Math.abs(Math.sin(Date.now() / 600 + i)); }
      const bh = Math.max(2 * dpr, v * H);
      const x = i * (bw + gap), y = (H - bh) / 2;
      const r = Math.min(bw / 2, 2 * dpr);
      roundRect(ctx, x, y, bw, bh, r); ctx.fill();
    }
  };
  render();
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ------------------------------------------------------------------ */
/* lyrics (synced LRC)                                                 */
/* ------------------------------------------------------------------ */
let lyricLines = [];   // {t, text}
let lyricActive = -1;

async function loadLyrics(token) {
  lyricLines = []; lyricActive = -1;
  const scroll = $('#lyricsScroll');
  scroll.innerHTML = '<div class="empty">加载歌词…</div>';
  try {
    const { lyric } = await fetch(`${API}/api/lyric/${token}`).then(r => r.json());
    if (token !== currentToken) return;
    lyricLines = parseLRC(lyric);
    if (!lyricLines.length) { scroll.innerHTML = '<div class="empty">暂无歌词</div>'; return; }
    scroll.innerHTML = '';
    lyricLines.forEach((l, i) => {
      const d = document.createElement('div');
      d.className = 'lr'; d.dataset.i = i; d.textContent = l.text;
      d.onclick = () => { if (audio.duration) audio.currentTime = l.t; };
      scroll.appendChild(d);
    });
  } catch { if (token === currentToken) scroll.innerHTML = '<div class="empty">暂无歌词</div>'; }
}
function parseLRC(text) {
  if (!text) return [];
  const out = [];
  for (const line of text.split('\n')) {
    const times = [...line.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    const content = line.replace(/\[[^\]]*\]/g, '').trim();
    if (!content) continue;
    for (const m of times) {
      const t = (+m[1]) * 60 + (+m[2]) + (m[3] ? (+('0.' + m[3])) : 0);
      out.push({ t, text: content });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}
function syncLyric(c) {
  if (!lyricLines.length) return;
  let idx = -1;
  for (let i = 0; i < lyricLines.length; i++) { if (lyricLines[i].t <= c + 0.2) idx = i; else break; }
  if (idx === lyricActive) return;
  lyricActive = idx;
  const scroll = $('#lyricsScroll');
  scroll.querySelectorAll('.lr.active').forEach(e => e.classList.remove('active'));
  const el = scroll.querySelector(`.lr[data-i="${idx}"]`);
  if (el) {
    el.classList.add('active');
    if ($('#lyricsPanel').classList.contains('open')) {
      const top = el.offsetTop - scroll.clientHeight / 2 + el.clientHeight / 2;
      scroll.scrollTo({ top, behavior: 'smooth' });
    }
  }
}
$('#lyricsToggle').onclick = () => {
  const p = $('#lyricsPanel');
  p.classList.toggle('open');
  $('#lyricsToggle').classList.toggle('on', p.classList.contains('open'));
  if (p.classList.contains('open')) $('#dlDrawer').classList.remove('open');
};
$('#lyricsClose').onclick = () => { $('#lyricsPanel').classList.remove('open'); $('#lyricsToggle').classList.remove('on'); };

/* ------------------------------------------------------------------ */
/* downloads                                                           */
/* ------------------------------------------------------------------ */
let dlCount = 0;
const fab = document.createElement('button');
fab.className = 'dl-fab'; fab.title = '下载列表';
fab.innerHTML = `${ICON_DL}<span class="badge">0</span>`;
fab.onclick = () => { $('#dlDrawer').classList.toggle('open'); $('#lyricsPanel').classList.remove('open'); };
root.querySelector('.st-app').appendChild(fab);
$('#dlClose').onclick = () => $('#dlDrawer').classList.remove('open');

function pickDir(cb) {
  if (window.__vhPickDir) { window.__vhPickDir({ title: '选择声轨下载目录', tip: '下载的歌曲会存到这里' }, cb); return; }
  cb(null);
}
function safeName(s) { return (s || 'track').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80); }

function startDownload(token, btn) {
  const t = tracks.get(token);
  if (!t) return;
  if (btn) btn.classList.add('busy');
  pickDir(function (dir) {
    if (!dir) { toast('未选择下载目录'); if (btn) btn.classList.remove('busy'); return; }
    localStorage.setItem(DL_DIR_KEY, dir);
    doDownload(t, token, dir, btn);
  });
}

function doDownload(t, token, dir, btn) {
  var fs, path, http;
  try { fs = require('fs'); path = require('path'); http = require('http'); }
  catch (e) {
    toast('无 Node 能力，改用浏览器下载');
    var a0 = document.createElement('a');
    a0.href = API + '/api/stream/' + token; a0.setAttribute('download', ''); a0.click();
    if (btn) btn.classList.remove('busy');
    return;
  }
  var fname = safeName(t.song_name) + (t.singers ? ' - ' + safeName(t.singers) : '') + '.' + (t.ext || 'mp3');
  var dest = path.join(dir, fname);
  try { if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true }); } catch (e) { }
  var item = addDlItem(t);
  var req = http.get(API + '/api/stream/' + token, function (res) {
    if (res.statusCode !== 200) {
      item.classList.add('error');
      item.querySelector('.prog').textContent = '失败 HTTP ' + res.statusCode;
      if (btn) btn.classList.remove('busy');
      return;
    }
    var total = parseInt(res.headers['content-length'] || '0', 10);
    var done = 0, t0 = Date.now();
    res.on('data', function (ch) {
      done += ch.length;
      var pct = total ? done / total * 100 : 0;
      item.querySelector('.dl-bar i').style.width = (total ? pct : 8) + '%';
      item.querySelector('.prog').textContent = mb(done) + (total ? ' / ' + mb(total) : '');
      var sp = done / ((Date.now() - t0) / 1000 || 1);
      item.querySelector('.s').textContent = mb(sp) + '/s';
    });
    var ws = fs.createWriteStream(dest);
    res.pipe(ws);
    ws.on('finish', function () {
      ws.close(function () {
        item.classList.add('done');
        item.querySelector('.dl-bar i').style.width = '100%';
        item.querySelector('.prog').textContent = mb(done);
        item.querySelector('.s').textContent = '完成';
        var a = document.createElement('a');
        a.className = 'dl-save'; a.textContent = '↓ 已保存'; a.href = '#';
        a.onclick = function (ev) { ev.preventDefault(); toast(dest); };
        item.appendChild(a);
        item.dataset.dest = dest;
        var row = root.querySelector('.row[data-token="' + token + '"]');
        if (row) { row.dataset.dest = dest; row.setAttribute('draggable', 'true'); row.classList.add('have-file'); }
        toast('已下载：' + fname);
        if (btn) { btn.classList.remove('busy'); btn.classList.add('done'); }
      });
    });
  });
  req.on('error', function (e) {
    item.classList.add('error');
    item.querySelector('.prog').textContent = '失败';
    item.querySelector('.s').textContent = (e.message || '').slice(0, 24);
    if (btn) btn.classList.remove('busy');
  });
}


function addDlItem(t) {
  const list = $('#dlList');
  const empty = list.querySelector('.dl-empty'); if (empty) empty.remove();
  const li = document.createElement('li');
  li.className = 'dl-item';
  li.innerHTML = `
    <div class="dl-name">${esc(t.song_name)} · ${esc(t.singers)}</div>
    <div class="dl-bar"><i></i></div>
    <div class="dl-stat"><span class="prog">准备中…</span><span class="s"></span></div>`;
  list.prepend(li);
  dlCount++; fab.classList.add('has'); fab.querySelector('.badge').textContent = dlCount;
  return li;
}

function mb(b) { return (b / 1048576).toFixed(1) + 'MB'; }

/* ------------------------------------------------------------------ */
/* misc                                                                */
/* ------------------------------------------------------------------ */
let toastTimer = null;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}
document.addEventListener('keydown', (e) => {
  if (!panelVisible()) return;
  var _t = (e.composedPath && e.composedPath()[0]) || e.target;
  if (_t && (_t.tagName === 'INPUT' || _t.tagName === 'TEXTAREA')) return;
  if (e.code === 'Space' && !e.repeat && _t.tagName !== 'BUTTON') { e.preventDefault(); $('#playBtn').click(); }
  if (e.code === 'ArrowRight' && e.altKey) step(1);
  if (e.code === 'ArrowLeft' && e.altKey) step(-1);
});

(function () {
  const drawer = $('#dlDrawer');
  if (!drawer) return;
  const head = drawer.querySelector('.dl-head');
  const row = document.createElement('div');
  row.className = 'dl-dir';
  row.style.cssText = 'margin:6px 18px 0;padding:8px 12px;border-radius:9px;background:var(--ink-3);font-size:12px;color:var(--muted);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
  const paint = () => { row.textContent = '\u{1F4C2} ' + (localStorage.getItem(DL_DIR_KEY) || '点击设置默认下载目录'); };
  paint();
  row.onclick = () => pickDir(function (d) { if (!d) return; localStorage.setItem(DL_DIR_KEY, d); paint(); toast('默认下载目录已设置'); });
  if (head) drawer.insertBefore(row, head.nextSibling); else drawer.insertBefore(row, drawer.firstChild);
})();

syncPlayIcon(!audio.paused);
window.__soundtrackOnShow = function () {
  ensureSources();
  drawViz();
};


})();
