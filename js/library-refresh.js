// 两个库共用。沿用现有索引格式，后台只核对目录和文件名。
// 「扫描」始终重读音频大小与时间，供同名替换音频后手动刷新。
(function () {
    'use strict';
    if (typeof require !== 'function') return;
    const fs = require('fs'), path = require('path');
    const key = value => value.replace(/\\/g, '/').replace(/\/$/, '');
    async function verify(root, files, dirs, extensions, exclude, alive) {
        try {
            if (!alive()) return 'stale';
            if (!fs.promises || !fs.promises.readdir) return 'changed';
            const pending = [root], names = new Set(), folders = new Set();
            if (dirs) {
                for (const folder of dirs) {
                    if (folder.__excluded) continue;
                    folders.add(key(folder.abs));
                    for (const file of (folder.music || [])) names.add(key(file.fullPath));
                }
            } else {
                for (const file of files) names.add(key(file.fullPath));
            }
            // 只遍历真实根下的普通目录，绝不跟随索引中的路径进入链接。
            while (pending.length) {
                if (!alive()) return 'stale';
                const dir = pending.pop(), parent = key(dir);
                if (dirs && !folders.delete(parent)) return 'changed';
                const entries = await fs.promises.readdir(dir, {withFileTypes:true});
                if (!alive()) return 'stale';
                for (const entry of entries) {
                    if (entry.isSymbolicLink && entry.isSymbolicLink()) continue;
                    if (entry.isDirectory()) {
                        const nested = path.join(dir,entry.name);
                        if (!exclude || !exclude.isDirectly(nested)) pending.push(nested);
                    } else if (entry.isFile() && extensions.includes(path.extname(entry.name).slice(1).toLowerCase())) {
                        if (!names.delete(parent + '/' + entry.name)) return 'changed';
                    }
                }
            }
            return names.size || folders.size ? 'changed' : 'same';
        } catch (err) {
            return 'offline';
        }
    }
    function save(file, data) {
        const raw = JSON.stringify(data);
        const tmp = file + '.' + require('crypto').randomBytes(8).toString('hex') + '.tmp';
        try {
            fs.writeFileSync(tmp,raw,{encoding:'utf8',flag:'wx'});
            fs.renameSync(tmp,file);
        } finally {
            try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
        }
    }
    window.VHLibraryRefresh = {verify,save};
})();
