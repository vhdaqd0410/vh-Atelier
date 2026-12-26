// 自用主面板。先补回丢失的目录和阅读设置，再让各模块初始化。
// 只存明确列出的个人偏好；不复制网页存储、会话、凭据、缓存或媒体文件。
(function () {
    'use strict';
    var product = 'com.vh.atelier';
    var keys = [
        'vh.library.tree.Sfx','vh.library.tree.Mllib',
        'sfxDir','sfxCurDir','sfxSubdir','mllibDir','mllibCurDir','mllibSubdir','mllibSort','mllibSortAsc',
        'vh_media_roots','vh_media_cur','vh_media_lastdir','vh_media_lastproj','mdCurDir',
        'vh_script_marks','vh_script_recent','vh_script_reading','vh_check_memory_v1',
        'vh_proj_roots','vh_progress_wb_yaml','vh.timeline.defaults.v1','vh_sub_lang_v1',
        'musicDir','aigeiDir','vh_music_dl_dir','vh_musicagg_dl_dir','soundtrack_dl_dir','vh_bgm_song_dl_dir',
        'vh_netdisk_dldir','vh_clip_out_dir','vh_sfx_capture_dir','vh_audio_out_v1','vh_cosy_lastdir',
        'vh_export_channel','pr_me_autofill_v1','pr_me_versions_v1','pr_me_manifest','pr_me_subtitle_cfg',
        'pr_me_delivery_root','pr_me_lastdir','vh_cx_lastdir','vh_vsr_outdir','vh_localup_hist_dir',
        'vh_cosy_root','vh_ac_pkg_v1','vh_vc_pkg_v1','vh_vc_engine_v1','vh_vc_src_v1'
    ];
    var fs, path, dir, file, storage, last, saved;
    function read() {
        if (!fs.existsSync(file)) return {};
        var stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1048576) throw Error('Invalid preferences');
        var doc = JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
        if (doc.product !== product || doc.schema !== 1 || !doc.values || typeof doc.values !== 'object' || Array.isArray(doc.values)) {
            throw Error('Unknown preferences');
        }
        var out = {};
        keys.forEach(function (key) {
            if (typeof doc.values[key] === 'string') out[key] = doc.values[key];
        });
        return out;
    }
    function snapshot() {
        var current = {};
        keys.forEach(function (key) {
            var value = storage.getItem(key);
            if (typeof value === 'string') current[key] = value;
        });
        return current;
    }
    function flush() {
        try {
            var current = snapshot();
            var changed = keys.filter(function (key) {return current[key] !== last[key];});
            if (!changed.length) return;
            // 整份浏览器存储突然失效时保留上一次有效记录。
            if (!Object.keys(current).length && Object.keys(last).length > 1) return;
            var values = read();
            changed.forEach(function (key) {
                if (current[key] === undefined) delete values[key];
                else values[key] = current[key];
            });
            var body = JSON.stringify({schema:1,product:product,values:values});
            if (body.length > 320000) return;
            fs.mkdirSync(dir,{recursive:true});
            if (fs.lstatSync(dir).isSymbolicLink()) return;
            var temp = file + '.' + require('crypto').randomBytes(6).toString('hex') + '.tmp';
            try {
                fs.writeFileSync(temp,body,{flag:'wx',encoding:'utf8'});
                fs.renameSync(temp,file);
                last = current;
            } finally {
                if (fs.existsSync(temp)) fs.unlinkSync(temp);
            }
        } catch (ignore) { /* 保留旧备份，下一次保存再试。 */ }
    }
    function memoryStorage() {
        // 只有浏览器明确拒绝访问时才为当前页面提供临时存储。
        var values = new Map();
        return {
            get length(){return values.size;},
            key:function (i) {return Array.from(values.keys())[i] || null;},
            getItem:function (k) {return values.has(String(k)) ? values.get(String(k)) : null;},
            setItem:function (k,v) {values.set(String(k),String(v));},
            removeItem:function (k) {values.delete(String(k));},
            clear:function () {values.clear();}
        };
    }
    try {
        var cs = new CSInterface();
        if (cs.getExtensionID && cs.getExtensionID() !== product + '.panel') return;
        var host = cs.getHostEnvironment ? cs.getHostEnvironment() : {};
        var major = String(host && host.appVersion || '').match(/^\d{1,3}/);
        fs = require('fs');
        path = require('path');
        dir = path.join(cs.getSystemPath(SystemPath.EXTENSION),'collect',major ? 'PPRO-' + major[0] : '');
        file = path.join(dir,'panel-preferences.v1.json');
        saved = read();
        try {
            storage = window.localStorage;
            storage.getItem('sfxDir');
        } catch (denied) {
            storage = memoryStorage();
            Object.defineProperty(window,'localStorage',{value:storage,configurable:true});
        }
        last = saved;
        var restored = 0;
        keys.forEach(function (key) {
            if (saved[key] === undefined || storage.getItem(key) !== null) return;
            // 新选的库优先，避免把旧库的子目录套到新库。
            if (/^(sfx|mllib)(CurDir|Subdir)$/.test(key)) {
                var parent = key.indexOf('sfx') === 0 ? 'sfxDir' : 'mllibDir';
                if (storage.getItem(parent) !== saved[parent]) return;
            }
            storage.setItem(key,saved[key]);
            restored++;
        });
        flush();
        if (restored && window.console) console.info('[vh-Atelier] 已从本机备份恢复设置',restored);
        window.setInterval(flush,3000);
        window.addEventListener('pagehide',flush);
        window.addEventListener('beforeunload',flush);
        window.addEventListener('blur',flush);
    } catch (ignore) { /* 即使备份或目录不可读，其他面板仍照常使用原有设置。 */ }
})();