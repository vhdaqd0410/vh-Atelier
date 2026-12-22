// vh-Atelier 短剧扒歌 · 在线播放模块
// 作用：未下载的剧集直接在线看，不落盘、不转码、不占下载目录。
// 设计约束：
//   1) 不修改 bgm.js 里的任何既有函数，只增一个全局 window.vhBgmOnline
//   2) bgm.js 在 playEpisode 里会先判断 localMap；本模块由那个判断点调用（见接线说明）
//   3) 播放走 /stream 代理（manifest 已在服务端改写为绝对代理地址），因此这里直接
//      把 /stream?url=... 交给 hls.js，不做任何 URL 拼接
(function () {
    'use strict';

    var API = 'http://127.0.0.1:17941';
    var HLS_CDN = 'js/hls.light.min.js';
    var hlsLib = null;          // 已加载的 Hls 构造器
    var hlsLoading = null;      // 正在加载的 Promise
    var hlsInst = null;         // 当前 Hls 实例（切集时必须 destroy，否则内存泄漏 + 抢流）
    var currentKey = '';        // 当前播放标识（剧名:集号），防重复请求
    var pendingReq = null, generation = 0, release = null, request = null;
    function cancelled(){var e=new Error('已切换播放');e.cancelled=true;return e;}

    function $(id) { return document.getElementById(id); }

    function fetchJson(url, timeout) {
        return readJson(url, timeout || 20000);
    }

    function readJson(url, timeout) {
        return new Promise(function (resolve, reject) {
            var xhr = new XMLHttpRequest();
            if(url.indexOf('/play-url?')>=0)request=xhr;
            xhr.onabort=function(){reject(cancelled());};
            xhr.onloadend=function(){if(request===xhr)request=null;};
            xhr.open('GET', url, true);
            xhr.timeout = timeout || 20000;
            xhr.onload = function () {
                if (xhr.status !== 200) return reject(new Error('HTTP ' + xhr.status));
                try { resolve(JSON.parse(xhr.responseText)); }
                catch (e) { reject(new Error('返回不是 JSON')); }
            };
            xhr.onerror = function () { reject(new Error('网络错误')); };
            xhr.ontimeout = function () { reject(new Error('请求超时')); };
            xhr.send();
        });
    }

    // 动态加载 hls.js（本地文件，不打 CDN，CEP 离线可用）
    function ensureHls() {
        if (hlsLib) return Promise.resolve(hlsLib);
        if (hlsLoading) return hlsLoading;
        hlsLoading = new Promise(function (resolve, reject) {
            if (window.Hls && window.Hls.isSupported) {
                hlsLib = window.Hls;
                return resolve(hlsLib);
            }
            // CEP 开启 Node 后，UMD 可能把 Hls 导出到 CommonJS 而没有挂到 window。
            if(typeof require==='function'&&window.CSInterface){
                try{
                    var root=new CSInterface().getSystemPath(SystemPath.EXTENSION);
                    var ctor=require(require('path').join(root,HLS_CDN));
                    if(ctor&&ctor.isSupported){hlsLib=ctor;return resolve(ctor);}
                }catch(e){}
            }
            var s = document.createElement('script');
            s.src = HLS_CDN;
            s.onload = function () {
                if (window.Hls && window.Hls.isSupported) {
                    hlsLib = window.Hls;
                    resolve(hlsLib);
                } else {
                    reject(new Error('hls.js 已加载但不可用'));
                }
            };
            s.onerror = function () { reject(new Error('hls.js 加载失败')); };
            document.head.appendChild(s);
        });
        hlsLoading.catch(function () { hlsLoading = null; });
        return hlsLoading;
    }

    function destroyHls() {
        if(release){var dispose=release;release=null;dispose();}
        if (hlsInst) {
            try { hlsInst.destroy(); } catch (e) {}
            hlsInst = null;
        }
    }

    // 拿在线播放地址。返回 {url, source, title, isMerged, episode, episodeTo, count}
    function fetchPlayUrl(seriesName, epNo, seriesId, excluded) {
        var q = [];
        if(excluded&&excluded.length)q.push('exclude='+encodeURIComponent(excluded.join(',')));
        if (seriesName) q.push('name=' + encodeURIComponent(seriesName));
        if (seriesId) q.push('series_id=' + encodeURIComponent(seriesId));
        q.push('ep=' + encodeURIComponent(epNo || 1));
        return readJson(API + '/play-url?' + q.join('&'), 60000).then(function (r) {
            if (!r || r.code !== 0) {
                var e = new Error((r && r.msg) || '没拿到播放地址');
                // 把各源的失败原因挂上去，界面可以显示"哪个源挂了"
                e.tried = (r && r.tried) || [];
                e.lookupFailed=true;
                throw e;
            }
            return r.data;
        });
    }

    // 统一入口：在线播放某一集
    //   opts.onStatus(msg)  进度/失败提示
    //   opts.onReady()      真正开始播放
    //   opts.video          video 元素（默认 #bgmV）
    function play(opts) {
        opts = opts || {};
        var v = opts.video || $('bgmV');
        var status = opts.onStatus || function () {};
        var name = opts.seriesName || '';
        var ep = opts.ep || 1;
        if (!v) return Promise.reject(new Error('没有 video 元素'));

        var key = (opts.seriesId||'') + ':' + name + ':' + ep;
        // 同一集正在请求就复用，避免重复打源站
        if (!opts.restart && pendingReq && currentKey === key) return pendingReq;
        stop();
        currentKey = key;
        var token=generation, excluded=[], position=0, lastSource='';
        function valid(){return generation===token;}
        v.dataset.online='1';
        v.dataset.ep=String(ep);
        status('正在匹配在线片源…');

        function playOnce(att) {
        if(!valid())return Promise.reject(cancelled());
        var lookup=att===1&&opts.ensure ? opts.ensure() : Promise.resolve();
        return lookup.then(function(){
            if(!valid())throw cancelled();
            return fetchPlayUrl(name,ep,opts.seriesId,excluded);
        }).then(function (d) {
            if(!valid())throw cancelled();
            if(d.sourceId)excluded.push(d.sourceId);
            if(d.url===lastSource)throw Error('未找到其他可用线路');
            lastSource=d.url;
            // 合并集提示：这一条流里含多集，播的是起点那集
            var note = d.isMerged
                ? ('（合并集，含第 ' + d.episode + '–' + d.episodeTo + ' 集）')
                : '';
            // switched > 0 表示前面的源失效、已自动换源，明确告诉用户
            var sw = (d.switched && d.switched > 0) ? ('  · 已自动跳过 ' + d.switched + ' 个失效源') : '';
            status('片源：' + d.source + note + sw);
            var url = API + d.url;
            return ensureHls().then(function (Hls) {
                if(!valid())throw cancelled();
                if(!Hls.isSupported())throw Error('当前播放器不支持流媒体，请使用本地视频');
                return new Promise(function (resolve, reject) {
                    var started=false, ended=false, mediaRetry=false, stall, boot, player;
                    function resetStall(){clearTimeout(stall);}
                    function fail(reason){
                        if(ended||!valid())return;
                        ended=true;
                        var error=Error(reason);error.retryable=true;
                        if(!started){reject(error);return;}
                        position=v.currentTime||0;
                        // 已经开始播放后出错，原 Promise 已结束，需要单独恢复。
                        retry(error,att).catch(function(e){if(valid()&&opts.onError)opts.onError(e);});
                    }
                    function waiting(){
                        resetStall();
                        if(started&&!v.paused&&!v.ended)stall=setTimeout(function(){
                            if(!v.paused&&!v.ended)fail('缓冲超时');
                        },12000);
                    }
                    function playing(){
                        resetStall();
                        if(ended||started||!valid()||!v.videoWidth)return;
                        started=true;clearTimeout(boot);resolve(d);
                    }
                    function mediaError(){fail('视频无法解码');}
                    var events={playing:playing,waiting:waiting,stalled:waiting,pause:resetStall,error:mediaError,
                        timeupdate:function(){if(!v.paused&&v.readyState>=2)playing();}};
                    Object.keys(events).forEach(function(k){v.addEventListener(k,events[k]);});
                    release=function(){
                        ended=true;clearTimeout(boot);resetStall();
                        Object.keys(events).forEach(function(k){v.removeEventListener(k,events[k]);});
                        if(!started)reject(cancelled());
                    };
                    boot=setTimeout(function(){fail('等待首帧超时');},20000);

                    v.dataset.online = '1';
                    v.dataset.ep = String(ep);
                    // 不用原生 HLS（CEP Chromium 不带），统一走 hls.js
                    player = hlsInst = new Hls({
                        startPosition: position&&!d.isMerged ? position : -1,
                        enableWorker: false,          // CEP 里 worker 路径容易出问题
                        lowLatencyMode: false,
                        manifestLoadingTimeOut: 20000,
                        manifestLoadingMaxRetry: 2,
                        fragLoadingTimeOut: 30000,
                        fragLoadingMaxRetry: 3,
                        xhrSetup: function (xhr, u) {
                            // 走本机代理，同源，无需自定义头
                            try { xhr.withCredentials = false; } catch (e) {}
                        }
                    });
                    player.on(Hls.Events.MANIFEST_PARSED, function () {
                        if(!valid()||ended)return;
                        function blocked(e){
                            if(!valid()||ended)return;
                            if(e&&e.name==='NotAllowedError'){
                                clearTimeout(boot);
                                if(opts.onBlocked)opts.onBlocked();
                            }else fail('浏览器未能播放此视频');
                        }
                        try{var p=v.play();if(p&&p.catch)p.catch(blocked);}catch(e){blocked(e);}
                    });
                    player.on(Hls.Events.ERROR, function (evt, data) {
                        if(!valid()||ended||!data||!data.fatal)return;
                        if(data.type===Hls.ErrorTypes.MEDIA_ERROR&&!mediaRetry){
                            mediaRetry=true;
                            try{player.recoverMediaError();waiting();return;}catch(e){}
                        }
                        fail('播放失败 · '+(data.details||data.type||'未知'));
                    });
                    player.attachMedia(v);
                    player.loadSource(url);
                });
            });
        }).then(function (d) {
            if(!valid())throw cancelled();
            if(opts.onReady)opts.onReady(d);
            return d;
        }).catch(function(e){return retry(e,att);});
        }
        function retry(e,att){
            if(!valid()||e.cancelled)return Promise.reject(cancelled());
            destroyHls();
            if(e.lookupFailed&&att===1){
                status('首批线路不可用，正在等待其他片源…');
                return new Promise(function(resolve){setTimeout(resolve,1500);}).then(function(){return playOnce(2);});
            }
            if(att>=3||!e.retryable)return Promise.reject(e);
            status('线路异常，正在切换 · '+(att+1)+'/3');
            return playOnce(att+1);
        }
        pendingReq=playOnce(1).then(function(d){
            if(valid())pendingReq=null;
            return d;
        },function(e){
            if(valid()){pendingReq=null;destroyHls();}
            throw e;
        });
        return pendingReq;
    }

    function refresh(name,ep){
        return fetchJson(API+'/reset-episode?name='+encodeURIComponent(name)+'&ep='+ep,5000);
    }
    function stop() {
        generation++;currentKey='';pendingReq=null;
        if(request){try{request.abort();}catch(e){}request=null;}
        destroyHls();
        var v = $('bgmV');
        if (v) {
            try { v.pause(); } catch (e) {}
            if (v.dataset.online === '1') {
                v.removeAttribute('src');
                try { v.load(); } catch (e) {}
                v.dataset.online = '';
            }
        }
    }

    // 当前 video 是不是在线播放模式（bgm.js 切到本地文件前要清掉 hls）
    function isOnline() {
        var v = $('bgmV');
        return !!(v && v.dataset.online === '1');
    }

    window.vhBgmOnline = {
        play: play, refresh:refresh,
        stop: stop,
        isOnline: isOnline,
        fetchPlayUrl: fetchPlayUrl,
        API: API
    };
})();
