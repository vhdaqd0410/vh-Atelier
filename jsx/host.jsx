// vh-Atelier 整合插件 - ExtendScript 宿主脚本
// 板块一：字幕识别（ws 前缀）+ 板块二：语音克隆（vc 前缀）

// ==================== 板块一：字幕识别 ====================
// ---------- 序列定位 ----------
function wsFindSequence(seqId) {
    try {
        if (!seqId) return app.project.activeSequence;
        for (var i = 0; i < app.project.sequences.numSequences; i++) {
            var s = app.project.sequences[i];
            if (s.sequenceID === seqId) return s;
        }
        return null;
    } catch (e) { return null; }
}

// ---------- 获取项目所有序列 ----------
function wsGetAllSequences() {
    try {
        var arr = [];
        var num = app.project.sequences.numSequences;
        var activeId = '';
        try { if (app.project.activeSequence) activeId = app.project.activeSequence.sequenceID; } catch (e) {}
        for (var i = 0; i < num; i++) {
            var s = app.project.sequences[i];
            arr.push({
                name: s.name,
                sequenceID: s.sequenceID,
                end: s.end.seconds,
                active: s.sequenceID === activeId
            });
        }
        return JSON.stringify({ sequences: arr });
    } catch (e) {
        return JSON.stringify({ error: '读取序列列表失败: ' + e.toString() });
    }
}

// ---------- 读取某个序列的音频片段信息 ----------
function wsGetSequenceClips(seqId) {
    try {
        var seq = wsFindSequence(seqId);
        if (!seq) return JSON.stringify({ error: '找不到序列' });

        var clips = [];
        var i, j;
        var audioClips = [];
        var videoClips = [];

        for (i = 0; i < seq.audioTracks.numTracks; i++) {
            var atr = seq.audioTracks[i];
            for (j = 0; j < atr.clips.numItems; j++) {
                var aclip = atr.clips[j];
                var aMediaPath = getClipMediaPath(aclip);
                if (aMediaPath) {
                    audioClips.push({
                        mediaPath: aMediaPath,
                        seqStart: aclip.start.seconds,
                        inPoint: aclip.inPoint.seconds,
                        outPoint: aclip.outPoint.seconds,
                        duration: aclip.outPoint.seconds - aclip.inPoint.seconds,
                        trackType: 'audio',
                        clipName: aclip.name
                    });
                }
            }
        }

        for (i = 0; i < seq.videoTracks.numTracks; i++) {
            var vtr = seq.videoTracks[i];
            for (j = 0; j < vtr.clips.numItems; j++) {
                var vclip = vtr.clips[j];
                var vMediaPath = getClipMediaPath(vclip);
                if (vMediaPath) {
                    videoClips.push({
                        mediaPath: vMediaPath,
                        seqStart: vclip.start.seconds,
                        inPoint: vclip.inPoint.seconds,
                        outPoint: vclip.outPoint.seconds,
                        duration: vclip.outPoint.seconds - vclip.inPoint.seconds,
                        trackType: 'video',
                        clipName: vclip.name
                    });
                }
            }
        }

        if (audioClips.length > 0) clips = audioClips;
        else clips = videoClips;

        if (clips.length === 0) return JSON.stringify({ error: '序列里没有可识别的音视频片段' });

        return JSON.stringify({
            clips: clips,
            seqName: seq.name,
            projectPath: String(app.project.path || ''),
            seqEnd: seq.end.seconds,
            sourceTrack: audioClips.length > 0 ? 'audio' : 'video'
        });
    } catch (e) {
        return JSON.stringify({ error: '读取序列失败: ' + e.toString() });
    }
}

// 获取 clip 的媒体路径，拿不到返回空
function getClipMediaPath(clip) {
    try {
        var pi = clip.projectItem;
        if (pi) {
            if (pi.getMediaPath) return pi.getMediaPath();
            if (pi.mediaItem && pi.mediaItem.file) return pi.mediaItem.file.fsName;
        }
    } catch (e) {}
    return '';
}

// ---------- 回写字幕轨 ----------
// 关键：importFiles 返回的是 Boolean（成功与否），不是 ProjectItem 数组！
// 必须用 findItemsMatchingMediaPath 按文件路径找回刚导入的 ProjectItem，
// 否则 createCaptionTrack 收到布尔值会报 "illegal parameter type"。
function wsWriteBack(seqId) {
    try {
        var payload = wsWriteBackPayload;
        if (!payload) return JSON.stringify({ error: '无回写数据' });
        if (payload.projectPath && String(app.project.path || '') !== payload.projectPath)
            return JSON.stringify({error:'已经切换工程，保留识别结果，未写入字幕'});

        var seq = wsFindSequence(seqId);
        if (!seq) return JSON.stringify({ error: '找不到序列' });

        var srtContent = payload.srt;
        var seqName = payload.seqName || seq.name || 'subtitle';

        // 1. 写 srt 到成品目录，文件名用「序列名 + 时间戳」，导入后一眼能认出是哪个序列的
        // 用 split/join 逐个替换非法字符，避免正则字面量在 ExtendScript(ES3) 里解析失败
        var safeName = seqName;
        var illegalChars = ['\\', '/', ':', '*', '?', '"', '<', '>', '|'];
        for (var ci = 0; ci < illegalChars.length; ci++) {
            var ch = illegalChars[ci];
            while (safeName.indexOf(ch) >= 0) {
                safeName = safeName.split(ch).join('_');
            }
        }
        var ts = new Date();
        function pad2(n) { n = '' + n; return n.length < 2 ? '0' + n : n; }
        var stamp = ts.getFullYear() + pad2(ts.getMonth() + 1) + pad2(ts.getDate()) + '_' + pad2(ts.getHours()) + pad2(ts.getMinutes()) + pad2(ts.getSeconds());
        // 可选后缀（字幕校对回写时带「修正」，方便在项目面板区分校对过的 srt）
        var suffix = payload.nameSuffix || '';
        if (suffix) {
            for (var si = 0; si < illegalChars.length; si++) {
                var sch = illegalChars[si];
                while (suffix.indexOf(sch) >= 0) {
                    suffix = suffix.split(sch).join('_');
                }
            }
        }
        var fileName = safeName + (suffix ? '_' + suffix : '') + '_' + stamp + '.srt';
        var dest = new Folder(payload.outputDir || (Folder.myDocuments.fsName + '/vh-Atelier/主版模型产物/字幕'));
        var missing = [], parentDir = dest;
        while (parentDir && !parentDir.exists && missing.length < 32) {
            missing.push(parentDir); parentDir = parentDir.parent;
        }
        while (missing.length) {
            var part = missing.pop();
            if (!part.exists && !part.create()) return JSON.stringify({error:'无法创建字幕目录 ' + part.fsName});
        }
        var tmpFile = new File(dest.fsName + '/' + fileName);
        var counter = 1, originalName = fileName;
        while(tmpFile.exists && counter < 1000) {
            fileName = originalName.slice(0,-4) + '_' + counter++ + '.srt';
            tmpFile = new File(dest.fsName + '/' + fileName);
        }
        tmpFile.encoding = 'UTF-8';
        if (tmpFile.exists || !tmpFile.open('w')) return JSON.stringify({error:'无法创建字幕 ' + tmpFile.fsName});
        var wrote = tmpFile.write(srtContent);
        if(!tmpFile.close() || !wrote) return JSON.stringify({error:'字幕文件保存失败，请检查磁盘空间'});

        // 2. 导入到项目（返回 boolean）
        var ok = app.project.importFiles([tmpFile.fsName], true, app.project.rootItem, false);
        if (!ok) {
            return JSON.stringify({ error: '导入 srt 失败（importFiles 返回 false）' });
        }

        // 3. 按路径找回刚导入的 ProjectItem
        var projectItem = null;
        try {
            var found = app.project.rootItem.findItemsMatchingMediaPath(tmpFile.fsName, 1);
            if (found && found.length !== undefined && found.length > 0) {
                projectItem = found[0];
            } else if (found && found.length === undefined) {
                projectItem = found;
            }
        } catch (e) {}
        if (!projectItem) {
            return JSON.stringify({ error: '导入成功但未找到 ProjectItem（findItemsMatchingMediaPath 无结果）' });
        }

        // 4. 创建字幕轨（整序列混音后时间已对齐，startAtTime 恒为 0.0）
        // 若目标序列非当前激活，先打开它（caption track 创建依赖序列处于激活状态）
        try {
            if (app.project.activeSequence && app.project.activeSequence.sequenceID !== seq.sequenceID) {
                app.project.openSequence(seq.sequenceID);
            }
        } catch (e) {}
        var result = seq.createCaptionTrack(projectItem, 0.0);
        return JSON.stringify({ ok: true, result: String(result), fileName: fileName });
    } catch (e) {
        return JSON.stringify({ error: '回写失败: ' + e.toString() });
    }
}

// 仅字幕按入出点识别时需要时间轴终点与速度。其它调用者仍使用原片段信息。
function wsClipTiming(item) {
    var timing = { end: item.end.seconds, speed: null, reversed: null };
    try { timing.speed = item.getSpeed(); } catch (e) {}
    try { timing.reversed = item.isSpeedReversed(); } catch (e2) {}
    return timing;
}

// ---------- 读取序列片段（三种识别基准）----------
// mode: 'all' 整轴 | 'inout' 出入点区间 | 'selection' 选中块
function wsGetSequenceClipsRange(seqId, mode, includeTiming) {
    try {
        var seq = wsFindSequence(seqId);
        if (!seq) return JSON.stringify({ error: '找不到序列' });

        var clips = [];
        var i, j;

        if (mode === 'selection') {
            var sel = seq.getSelection();
            if (!sel || sel.length === 0) {
                return JSON.stringify({ error: '当前序列没有选中的片段，请先在时间轴选中音频/视频块' });
            }
            for (i = 0; i < sel.length; i++) {
                var sc = sel[i];
                var sp = getClipMediaPath(sc);
                if (!sp) continue;
                var sip = sc.inPoint ? sc.inPoint.seconds : 0;
                var sop = sc.outPoint ? sc.outPoint.seconds : 0;
                clips.push({
                    mediaPath: sp,
                    seqStart: sc.start ? sc.start.seconds : 0,
                    inPoint: sip,
                    outPoint: sop,
                    duration: sop - sip,
                    trackType: 'audio',
                    clipName: sc.name || ''
                });
            }
            if (clips.length === 0) return JSON.stringify({ error: '选中的片段没有可用的媒体路径' });
            return JSON.stringify({
                clips: clips,
                seqName: seq.name,
                projectPath: String(app.project.path || ''),
                seqEnd: seq.end.seconds,
                sourceTrack: 'audio',
                mode: 'selection'
            });
        }

        // all / inout
        var precise = (mode === 'inout' && includeTiming === true);
        var inSec = -1, outSec = -1;
        if (mode === 'inout') {
            // getInPoint()/getOutPoint() 正常返回 Real（秒），但个别版本可能返回 Time 对象或 -1，做双重兜底
            try { inSec = seq.getInPoint(); } catch (e) { inSec = -1; }
            if (typeof inSec !== 'number' || inSec < 0) {
                try { var ipt = seq.getInPointAsTime(); if (ipt && ipt.seconds !== undefined) inSec = ipt.seconds; } catch (e2) {}
            }
            try { outSec = seq.getOutPoint(); } catch (e) { outSec = -1; }
            if (typeof outSec !== 'number' || outSec < 0) {
                try { var opt = seq.getOutPointAsTime(); if (opt && opt.seconds !== undefined) outSec = opt.seconds; } catch (e2) {}
            }
            if (inSec < 0 || outSec <= inSec) {
                return JSON.stringify({ error: '无法读取序列出入点（in=' + inSec + ', out=' + outSec + '），请先在时间轴设置入点(I)和出点(O)' });
            }
        }

        var audioClips = [], videoClips = [];
        for (i = 0; i < seq.audioTracks.numTracks; i++) {
            var atr = seq.audioTracks[i];
            for (j = 0; j < atr.clips.numItems; j++) {
                var aclip = atr.clips[j];
                var aMediaPath = getClipMediaPath(aclip);
                if (!aMediaPath) continue;
                var ast = aclip.start.seconds;
                var adur = aclip.outPoint.seconds - aclip.inPoint.seconds;
                if (mode === 'inout' && ((precise ? aclip.end.seconds : ast + adur) <= inSec || ast >= outSec)) continue;
                audioClips.push({
                    mediaPath: aMediaPath,
                    seqStart: ast,
                    inPoint: aclip.inPoint.seconds,
                    outPoint: aclip.outPoint.seconds,
                    duration: adur,
                    trackType: 'audio',
                    clipName: aclip.name
                });
                if (precise) audioClips[audioClips.length - 1].timing = wsClipTiming(aclip);
            }
        }
        for (i = 0; i < seq.videoTracks.numTracks; i++) {
            var vtr = seq.videoTracks[i];
            for (j = 0; j < vtr.clips.numItems; j++) {
                var vclip = vtr.clips[j];
                var vMediaPath = getClipMediaPath(vclip);
                if (!vMediaPath) continue;
                var vst = vclip.start.seconds;
                var vdur = vclip.outPoint.seconds - vclip.inPoint.seconds;
                if (mode === 'inout' && ((precise ? vclip.end.seconds : vst + vdur) <= inSec || vst >= outSec)) continue;
                videoClips.push({
                    mediaPath: vMediaPath,
                    seqStart: vst,
                    inPoint: vclip.inPoint.seconds,
                    outPoint: vclip.outPoint.seconds,
                    duration: vdur,
                    trackType: 'video',
                    clipName: vclip.name
                });
                if (precise) videoClips[videoClips.length - 1].timing = wsClipTiming(vclip);
            }
        }

        if (audioClips.length > 0) clips = audioClips;
        else clips = videoClips;

        if (clips.length === 0) {
            if (mode === 'inout') return JSON.stringify({ error: '出入点区间内没有可识别的音视频片段' });
            return JSON.stringify({ error: '序列里没有可识别的音视频片段' });
        }

        var rangeResult = {
            projectPath: String(app.project.path || ''),
            clips: clips,
            seqName: seq.name,
            seqEnd: seq.end.seconds,
            sourceTrack: audioClips.length > 0 ? 'audio' : 'video',
            mode: mode
        };
        if (precise) {
            rangeResult.inSec = inSec;
            rangeResult.outSec = outSec;
        }
        return JSON.stringify(rangeResult);
    } catch (e) {
        return JSON.stringify({ error: '读取序列失败: ' + e.toString() });
    }
}

// ---------- 导入文件到指定素材箱（从全局变量读文件列表，避开 evalScript 转义地狱）----------
function wsImportToBinStr(binName) {
    try {
        var files = wsImportToBinPayload;
        if (!files || files.length === 0) return JSON.stringify({ error: '没有要导入的文件' });
        var root = app.project.rootItem;
        var bin = null;
        for (var i = 0; i < root.children.numItems; i++) {
            var c = root.children[i];
            try {
                if (c.name === binName) { bin = c; break; }
            } catch (e) {}
        }
        if (!bin) {
            try { bin = root.createBin(binName); } catch (e) {
                return JSON.stringify({ error: '创建素材箱失败: ' + e.toString() });
            }
        }
        var imported = [];
        for (var j = 0; j < files.length; j++) {
            var f = new File(files[j]);
            if (!f.exists) { imported.push(f.name + '(不存在)'); continue; }
            var ok = app.project.importFiles([f.fsName], true, bin, false);
            if (ok) imported.push(f.name);
            else imported.push(f.name + '(失败)');
        }
        return JSON.stringify({ ok: true, bin: binName, imported: imported });
    } catch (e) {
        return JSON.stringify({ error: '导入素材箱失败: ' + e.toString() });
    }
}

function wsGetAllSequencesStr() { return wsGetAllSequences(); }
function wsGetSequenceClipsStr(seqId) { return wsGetSequenceClips(seqId); }
function wsGetSequenceClipsRangeStr(seqId, mode, includeTiming) { return wsGetSequenceClipsRange(seqId, mode, includeTiming); }
function wsWriteBackStr(seqId) { return wsWriteBack(seqId); }

// ==================== 板块二：语音克隆 ====================
// ---------- 序列定位 ----------
function vcFindSequence(seqId) {
    try {
        if (!seqId) return app.project.activeSequence;
        for (var i = 0; i < app.project.sequences.numSequences; i++) {
            var s = app.project.sequences[i];
            if (s.sequenceID === seqId) return s;
        }
        return null;
    } catch (e) { return null; }
}

// ---------- 获取项目所有序列 ----------
function vcGetAllSequences() {
    try {
        var arr = [];
        var num = app.project.sequences.numSequences;
        var activeId = '';
        try { if (app.project.activeSequence) activeId = app.project.activeSequence.sequenceID; } catch (e) {}
        for (var i = 0; i < num; i++) {
            var s = app.project.sequences[i];
            arr.push({
                name: s.name,
                sequenceID: s.sequenceID,
                end: s.end.seconds,
                active: s.sequenceID === activeId
            });
        }
        return JSON.stringify({ sequences: arr });
    } catch (e) {
        return JSON.stringify({ error: '读取序列列表失败: ' + e.toString() });
    }
}

// ---------- 获取当前序列选中的音频片段信息（用于抠参考音频）----------
function vcGetSelectedClip() {
    try {
        var seq = app.project.activeSequence;
        if (!seq) return JSON.stringify({ error: '没有激活的序列' });

        var sel = seq.getSelection();
        if (!sel || sel.length === 0) {
            return JSON.stringify({ error: '当前序列没有选中的片段，请先在时间轴选中一个音频/视频块作为参考音色' });
        }

        // 优先取选中项里的音频块；没有音频块则取视频块
        var target = null;
        for (var i = 0; i < sel.length; i++) {
            var it = sel[i];
            var t = '';
            try { t = it.type; } catch (e) {}
            if (t === 'audio') { target = it; break; }
        }
        if (!target) target = sel[0];

        var mediaPath = getVcClipMediaPath(target);
        if (!mediaPath) {
            return JSON.stringify({ error: '选中片段的媒体路径拿不到（可能未链接源文件）' });
        }

        var clip = {
            mediaPath: mediaPath,
            clipName: target.name || '',
            seqStart: target.start ? target.start.seconds : 0,
            inPoint: target.inPoint ? target.inPoint.seconds : 0,
            outPoint: target.outPoint ? target.outPoint.seconds : 0,
            seqName: seq.name,
            seqEnd: seq.end.seconds
        };
        return JSON.stringify({ clip: clip });
    } catch (e) {
        return JSON.stringify({ error: '读取选中片段失败: ' + e.toString() });
    }
}

// 获取 clip 的媒体路径
function getVcClipMediaPath(clip) {
    try {
        var pi = clip.projectItem;
        if (pi) {
            if (pi.getMediaPath) return pi.getMediaPath();
            if (pi.mediaItem && pi.mediaItem.file) return pi.mediaItem.file.fsName;
        }
    } catch (e) {}
    return '';
}

// ---------- 导入文件到素材箱（从全局变量读文件列表，避开 evalScript 转义地狱）----------
function vcImportToBinStr(binName) {
    try {
        var files = vcImportToBinPayload;
        if (!files || files.length === 0) return JSON.stringify({ error: '没有要导入的文件' });
        var root = app.project.rootItem;
        var bin = null;
        for (var i = 0; i < root.children.numItems; i++) {
            var c = root.children[i];
            try {
                if (c.name === binName) { bin = c; break; }
            } catch (e) {}
        }
        if (!bin) {
            try { bin = root.createBin(binName); } catch (e) {
                return JSON.stringify({ error: '创建素材箱失败: ' + e.toString() });
            }
        }
        var imported = [];
        for (var j = 0; j < files.length; j++) {
            var f = new File(files[j]);
            if (!f.exists) { imported.push(f.name + '(不存在)'); continue; }
            var ok = app.project.importFiles([f.fsName], true, bin, false);
            if (ok) imported.push(f.name);
            else imported.push(f.name + '(失败)');
        }
        return JSON.stringify({ ok: true, bin: binName, imported: imported });
    } catch (e) {
        return JSON.stringify({ error: '导入素材箱失败: ' + e.toString() });
    }
}

function vcGetAllSequencesStr() { return vcGetAllSequences(); }
function vcGetSelectedClipStr() { return vcGetSelectedClip(); }

// 读取序列入点出点区间内「各轨道」的片段（语音克隆用：按轨取源素材，避开序列混音）
function vcGetInOutRange() {
    try {
        var seq = app.project.activeSequence;
        if (!seq) return JSON.stringify({ error: '没有激活的序列' });

        var inSec = -1, outSec = -1;
        try { inSec = seq.getInPoint(); } catch (e) { inSec = -1; }
        if (typeof inSec !== 'number' || inSec < 0) {
            try { var ipt = seq.getInPointAsTime(); if (ipt && ipt.seconds !== undefined) inSec = ipt.seconds; } catch (e2) {}
        }
        try { outSec = seq.getOutPoint(); } catch (e3) { outSec = -1; }
        if (typeof outSec !== 'number' || outSec < 0) {
            try { var opt = seq.getOutPointAsTime(); if (opt && opt.seconds !== undefined) outSec = opt.seconds; } catch (e4) {}
        }
        if (typeof inSec !== 'number' || inSec < 0 || typeof outSec !== 'number' || outSec <= inSec) {
            return JSON.stringify({ error: '序列未设置有效入点出点（in=' + inSec + ', out=' + outSec + '），请先在时间轴按 I / O 设置' });
        }

        function collect(track, idx, type, label) {
            var out = [], k;
            var muted = false;
            try { muted = !!track.isMuted(); } catch (em) {}
            for (k = 0; k < track.clips.numItems; k++) {
                var c = track.clips[k];
                var mp = getClipMediaPath(c);
                if (!mp) continue;
                var st = c.start.seconds;
                var ci = c.inPoint.seconds, co = c.outPoint.seconds;
                var en = st + (co - ci);
                var ovS = Math.max(st, inSec), ovE = Math.min(en, outSec);
                if (!(ovE - ovS > 0.001)) continue;
                out.push({
                    mediaPath: mp,
                    clipName: c.name || '',
                    seqStart: st,
                    mediaIn: ci,
                    mediaOut: co,
                    ovStart: ovS,
                    ovEnd: ovE,
                    ovDur: ovE - ovS
                });
            }
            if (!out.length) return null;
            out.sort(function (a, b) { return a.ovStart - b.ovStart; });
            return {
                index: idx, name: track.name || label, type: type, muted: muted, clips: out
            };
        }

        var tracks = [], i, r;
        for (i = 0; i < seq.audioTracks.numTracks; i++) {
            r = collect(seq.audioTracks[i], i, 'audio', 'A' + (i + 1));
            if (r) tracks.push(r);
        }
        for (i = 0; i < seq.videoTracks.numTracks; i++) {
            r = collect(seq.videoTracks[i], i, 'video', 'V' + (i + 1));
            if (r) tracks.push(r);
        }

        return JSON.stringify({
            inSec: inSec,
            outSec: outSec,
            durationSec: outSec - inSec,
            seqName: seq.name,
            tracks: tracks
        });
    } catch (e) { return JSON.stringify({ error: '读取入点出点失败: ' + e.toString() }); }
}
function vcGetInOutRangeStr() { return vcGetInOutRange(); }

// ---------- 获取当前序列音轨列表（供导入时间线选择目标轨）----------
function vcGetAudioTracks() {
    try {
        var seq = app.project.activeSequence;
        if (!seq) return JSON.stringify({ error: '没有激活的序列' });
        var tracks = [];
        for (var i = 0; i < seq.audioTracks.numTracks; i++) {
            var t = seq.audioTracks[i];
            tracks.push({ index: i, name: t.name, clips: t.clips.numItems });
        }
        return JSON.stringify({ tracks: tracks, seqName: seq.name });
    } catch (e) {
        return JSON.stringify({ error: '读取音轨列表失败: ' + e.toString() });
    }
}

// ---------- 导入 wav 到时间轴（插入语义，不覆盖后续片段）+ 换色 ----------
// 从全局变量 vcInsertPayload 读 { wavPath, trackIndex, positionSec, colorLabel }
function vcInsertToTimelineStr() {
    try {
        var payload = vcInsertPayload;
        if (!payload) return JSON.stringify({ error: '无插入数据' });
        var wavPath = payload.wavPath;
        var trackIndex = payload.trackIndex;
        var positionSec = payload.positionSec || 0;
        var colorLabel = payload.colorLabel || 9;
        // 选区（秒）：给了且 out>in 才裁剪；省略则整段插入
        var inSec = (typeof payload.inSec === 'number') ? payload.inSec : null;
        var outSec = (typeof payload.outSec === 'number') ? payload.outSec : null;
        var hasRange = (inSec !== null && outSec !== null && outSec > inSec);

        var seq = app.project.activeSequence;
        if (!seq) return JSON.stringify({ error: '没有激活的序列' });

        // 1. 导入到项目（返回 boolean）
        var f = new File(wavPath);
        if (!f.exists) return JSON.stringify({ error: '音频不存在: ' + wavPath });
        var ok = app.project.importFiles([f.fsName], true, app.project.rootItem, false);
        if (!ok) return JSON.stringify({ error: '导入音频失败（importFiles 返回 false）' });

        // 2. 按路径找回刚导入的 ProjectItem
        var projectItem = null;
        try {
            var found = app.project.rootItem.findItemsMatchingMediaPath(f.fsName, 1);
            if (found && found.length !== undefined && found.length > 0) {
                projectItem = found[0];
            } else if (found && found.length === undefined) {
                projectItem = found;
            }
        } catch (e) {}
        if (!projectItem) return JSON.stringify({ error: '导入成功但未找到 ProjectItem' });

        var TICKS = 254016000000;

        // 3. 有选区：先在素材上设 in/out，插入时就只进这一段
        if (hasRange) {
            try {
                var inT = String(Math.round(inSec * TICKS));
                var outT = String(Math.round(outSec * TICKS));
                // mediaType: 1=视频, 2=音频, 4=全部
                var r1 = projectItem.setInPoint(inT, 2);
                var r2 = projectItem.setOutPoint(outT, 2);
                // 部分版本要求 4（全部）：任一边非 0 就补设一次
                if (r1 !== 0 || r2 !== 0) {
                    try { projectItem.setInPoint(inT, 4); } catch (e) {}
                    try { projectItem.setOutPoint(outT, 4); } catch (e) {}
                }
            } catch (e) {
                return JSON.stringify({ error: '设置选区失败: ' + e.toString() });
            }
        }

        // 4. 换色（必须在插入之前设，否则已插入的 trackItem 不更新）
        try { projectItem.setColorLabel(colorLabel); } catch (e) {}

        // 5. 插入点 ticks
        var ticks = String(Math.round(positionSec * TICKS));

        // 6. insertClip：插入语义，后续片段往后推、不覆盖已有音频
        var aTrackIndex = trackIndex;
        if (typeof aTrackIndex !== 'number' || aTrackIndex < 0 || aTrackIndex >= seq.audioTracks.numTracks) {
            aTrackIndex = 0;
        }
        seq.audioTracks[aTrackIndex].insertClip(projectItem, ticks, -1, aTrackIndex);

        return JSON.stringify({
            ok: true, trackIndex: aTrackIndex, positionSec: positionSec,
            colorLabel: colorLabel,
            ranged: hasRange,
            inSec: hasRange ? inSec : null,
            outSec: hasRange ? outSec : null,
            durationSec: hasRange ? (outSec - inSec) : null
        });
    } catch (e) {
        return JSON.stringify({ error: '导入时间线失败: ' + e.toString() });
    }
}

function vcGetPlayerPosition() {
    try {
        var seq = app.project.activeSequence;
        if (!seq) return JSON.stringify({ error: '没有激活的序列' });
        var pos = seq.getPlayerPosition();
        var sec = 0;
        if (pos) {
            try { sec = pos.seconds; } catch (e) {}
            if (typeof sec !== 'number' || isNaN(sec)) sec = 0;
        }
        return JSON.stringify({ positionSec: sec });
    } catch (e) {
        return JSON.stringify({ positionSec: 0 });
    }
}

// 取「插入基准位置」：给 Breeze/克隆的「插入位置」下拉用
// mode: playhead | inpoint | end | start
function vcGetInsertPositionStr() {
    try {
        var seq = app.project.activeSequence;
        if (!seq) return JSON.stringify({ error: '没有激活的序列' });

        var mode = String(vcInsertPosMode || 'playhead').toLowerCase();
        var sec = 0;

        if (mode === 'playhead') {
            var pos = seq.getPlayerPosition();
            if (pos) { try { sec = pos.seconds || 0; } catch (e) {} }
        } else if (mode === 'inpoint') {
            // 序列入点：PR 的 inPoint 是 Time 对象，取服务端试几种字段
            var ip = null;
            try { ip = seq.inPoint; } catch (e) {}
            if (ip) {
                try { sec = ip.seconds; } catch (e) {}
                if (typeof sec !== 'number' || isNaN(sec)) {
                    try { sec = ip.getSeconds(); } catch (e) {}
                }
            }
            if (typeof sec !== 'number' || isNaN(sec)) sec = 0;
        } else if (mode === 'end') {
            // 时间轴末尾 = 所有轨道上最靠后的出点
            var maxTicks = 0;
            try {
                var vTracks = seq.videoTracks.numTracks || 0;
                for (var vi = 0; vi < vTracks; vi++) {
                    var vt = seq.videoTracks[vi];
                    for (var vc = 0; vc < (vt.clips.numItems || 0); vc++) {
                        var c1 = vt.clips[vc];
                        var e1 = 0;
                        try { e1 = c1.end.ticks; } catch (e) {}
                        if (e1 > maxTicks) maxTicks = e1;
                    }
                }
                var aTracks = seq.audioTracks.numTracks || 0;
                for (var ai = 0; ai < aTracks; ai++) {
                    var at = seq.audioTracks[ai];
                    for (var ac = 0; ac < (at.clips.numItems || 0); ac++) {
                        var c2 = at.clips[ac];
                        var e2 = 0;
                        try { e2 = c2.end.ticks; } catch (e) {}
                        if (e2 > maxTicks) maxTicks = e2;
                    }
                }
            } catch (e) {}
            var TICKS = 254016000000;   // PR 每秒 tick 数
            sec = maxTicks > 0 ? (maxTicks / TICKS) : 0;
        } else if (mode === 'start') {
            sec = 0;
        }

        if (typeof sec !== 'number' || isNaN(sec) || sec < 0) sec = 0;

        return JSON.stringify({ positionSec: sec, mode: mode });
    } catch (e) {
        return JSON.stringify({ error: String(e.message || e) });
    }
}

// ---------- 遍历项目素材列表（供参考音频「项目选素材」）----------
// 递归遍历项目树，把带媒体的素材（音频/视频）列出来，含路径、时长、所在素材箱
function vcListProjectMedia() {
    try {
        var root = app.project.rootItem;
        var list = [];
        var visited = {};

        function getMediaPath(pi) {
            try {
                if (pi.getMediaPath) return pi.getMediaPath();
                if (pi.mediaItem && pi.mediaItem.file) return pi.mediaItem.file.fsName;
            } catch (e) {}
            return '';
        }

        function getDuration(pi) {
            // 尝试取 in/out point 的差值，否则用 media 时长
            try {
                if (pi.getInPoint && pi.getOutPoint) {
                    var d = pi.getOutPoint().seconds - pi.getInPoint().seconds;
                    if (d > 0) return d;
                }
            } catch (e) {}
            try {
                if (pi.getMediaTimecode && pi.getDuration) {
                    return pi.getDuration().seconds;
                }
            } catch (e) {}
            return 0;
        }

        function walk(item, binPath) {
            if (!item) return;
            try {
                var id = item.nodeId || item.name;
                if (visited[id]) return;
                visited[id] = true;
            } catch (e) {}

            var t = '';
            try { t = item.type; } catch (e) {}

            if (t === 'BIN' || t === 'ROOT') {
                var children = item.children;
                if (children && children.numItems !== undefined) {
                    for (var i = 0; i < children.numItems; i++) {
                        var childName = '';
                        try { childName = children[i].name; } catch (e) {}
                        var childBinPath = binPath ? binPath + '/' + childName : childName;
                        walk(children[i], childBinPath);
                    }
                }
            } else {
                // CLIP / FILE 等媒体项
                var mp = getMediaPath(item);
                if (!mp) return;
                var ext = '';
                try { ext = mp.toLowerCase().split('.').pop(); } catch (e) {}
                // 只收常见音频/视频格式
                var audioExts = ['wav','mp3','aac','m4a','aiff','flac','ogg','wma'];
                var videoExts = ['mp4','mov','avi','mkv','mxf','mts','m2ts'];
                var isMedia = audioExts.indexOf(ext) >= 0 || videoExts.indexOf(ext) >= 0;
                if (!isMedia) return;
                list.push({
                    name: item.name,
                    mediaPath: mp,
                    binPath: binPath || '',
                    duration: getDuration(item),
                    ext: ext
                });
            }
        }

        walk(root, '');
        return JSON.stringify({ ok: true, items: list, count: list.length });
    } catch (e) {
        return JSON.stringify({ error: '遍历项目素材失败: ' + e.toString() });
    }
}

// ---------- 按名称取项目素材的媒体路径（供「项目选素材」直接指定）----------
function vcGetMediaByPath(pathStr) {
    try {
        var found = app.project.rootItem.findItemsMatchingMediaPath(pathStr, 1);
        var pi = null;
        if (found && found.length !== undefined && found.length > 0) pi = found[0];
        else if (found && found.length === undefined) pi = found;
        if (!pi) return JSON.stringify({ error: '未找到该素材' });
        var dur = 0;
        try {
            if (pi.getOutPoint && pi.getInPoint) dur = pi.getOutPoint().seconds - pi.getInPoint().seconds;
        } catch (e) {}
        if (dur <= 0) {
            try { if (pi.getDuration) dur = pi.getDuration().seconds; } catch (e) {}
        }
        return JSON.stringify({ ok: true, name: pi.name, mediaPath: pathStr, duration: dur });
    } catch (e) {
        return JSON.stringify({ error: '读取素材失败: ' + e.toString() });
    }
}

// ==================== 板块三：音效库 ====================
// 获取当前序列播放头位置（秒），音效插入默认用它
function sfxGetPlayerPosition() {
    try {
        var seq = app.project.activeSequence;
        if (!seq) return JSON.stringify({ error: '没有激活的序列' });
        var pos = seq.getPlayerPosition();
        var sec = 0;
        if (pos) {
            try { sec = pos.seconds; } catch (e) {}
            if (typeof sec !== 'number' || isNaN(sec)) sec = 0;
        }
        return JSON.stringify({ positionSec: sec });
    } catch (e) {
        return JSON.stringify({ positionSec: 0 });
    }
}

// 把一个音效文件插入到激活序列（插入语义，不覆盖后续片段）
// 从全局变量 sfxInsertPayload 读 { path, positionSec }

// 通用：导入文件并插入当前序列（素材面板用）——按扩展名选轨
// payload: { path, positionSec?, seqName? }  seqName 可选（缺省用激活序列）
function meInsertMediaToTimeline() {
    try {
        var pl = meInsertPayload;
        if (!pl || !pl.path) return JSON.stringify({ error: '无插入数据' });
        var filePath = pl.path;
        var seq = app.project.activeSequence;
        if (!seq) return JSON.stringify({ error: '没有激活的序列' });
        var f = new File(filePath);
        if (!f.exists) return JSON.stringify({ error: '文件不存在: ' + filePath });

        // 1. 导入项目根
        var ok = app.project.importFiles([f.fsName], true, app.project.rootItem, false);
        if (!ok) return JSON.stringify({ error: '导入失败' });
        // 2. 找回 ProjectItem
        var projectItem = null;
        try {
            var found = app.project.rootItem.findItemsMatchingMediaPath(f.fsName, 1);
            if (found && found.length !== undefined && found.length > 0) projectItem = found[0];
            else if (found && found.length === undefined) projectItem = found;
        } catch (e) {}
        if (!projectItem) return JSON.stringify({ error: '未找到 ProjectItem' });

        var lower = filePath.toLowerCase();
        var isAudio = /\.(wav|mp3|aiff|aac|flac|ogg|m4a|wma)$/i.test(lower);
        var isVideo = /\.(mp4|mov|mxf|avi|m4v|webm|mts|m2ts)$/i.test(lower);
        var trackIndex = -1;
        var ticks = Math.round((pl.positionSec || 0) * 254016000000);
        if (isAudio) {
            if (seq.audioTracks.numTracks < 1) return JSON.stringify({ error: '序列没有音轨' });
            trackIndex = seq.audioTracks.numTracks - 1;   // 默认最末音轨
            seq.audioTracks[trackIndex].insertClip(projectItem, String(ticks), -1, trackIndex);
            return JSON.stringify({ ok: true, trackIndex: trackIndex, trackType: 'audio', positionSec: pl.positionSec || 0, name: f.name });
        }
        // 视频/图片：找第一个可用的视频轨（优先有片段的最后一条，否则第一条）
        if (isVideo || /\.(png|jpg|jpeg)$/i.test(lower)) {
            if (seq.videoTracks.numTracks < 1) return JSON.stringify({ error: '序列没有视频轨' });
            // 用最后一条视频轨（多数项目 V1 在最底，最末可能 V3/V4 空轨）——选最底非锁定视频轨：从 0 向上找有素材的，否则用 0
            trackIndex = 0;
            seq.videoTracks[trackIndex].insertClip(projectItem, String(ticks), -1, trackIndex);
            return JSON.stringify({ ok: true, trackIndex: trackIndex, trackType: 'video', positionSec: pl.positionSec || 0, name: f.name });
        }
        return JSON.stringify({ error: '不支持的文件类型（需音/视频）: ' + filePath });
    } catch (e) { return JSON.stringify({ error: '插入时间线失败: ' + e }); }
}

function sfxRangeTracksStr() {
    try {
        var seq=app.project.activeSequence;
        if (!seq) return '{}';
        var tracks=[];
        for(var i=0;i<seq.audioTracks.numTracks;i++){
            var t=seq.audioTracks[i];
            tracks.push({locked:!!(t.isLocked&&t.isLocked()),name:t.name||''});
        }
        return JSON.stringify({sequenceID:String(seq.sequenceID),tracks:tracks});
    }catch(e){return '{}';}
}

// 快搜仅在打开或主动刷新时读取。播放头所在片段采用左闭右开区间。
function sfxQuickTracksStr() {
    try {
        var seq = app.project.activeSequence;
        if (!seq || seq.sequenceID == null) return JSON.stringify({error:'请先打开一个序列'});
        var audio = seq.audioTracks;
        if (!audio || !audio.numTracks) return JSON.stringify({error:'当前序列没有音轨'});
        var pos = seq.getPlayerPosition();
        if (!pos || typeof pos.seconds !== 'number' || !isFinite(pos.seconds) || pos.seconds < 0)
            return JSON.stringify({error:'无法读取当前播放头位置'});
        var seconds = pos.seconds, tc = '';
        try {
            var settings = seq.getSettings(), display = pos;
            // 片段位置相对序列起点，时间码显示另需计入序列起始时间码。
            if (Number(seq.zeroPoint)) {
                display = new Time();
                display.ticks = String(Math.round(Number(pos.ticks) + Number(seq.zeroPoint)));
            }
            var fmt = seq.videoDisplayFormat == null ? settings.videoDisplayFormat : seq.videoDisplayFormat;
            tc = display.getFormatted(settings.videoFrameRate, fmt) || '';
        } catch (formatError) {}
        if (!tc) {
            try {
                app.enableQE();
                tc = qe.project.getActiveSequence().CTI.timecode || '';
            } catch (qeError) {}
        }
        var tracks = [];
        for (var i = 0; i < audio.numTracks; i++) {
            var track = audio[i], clips = track.clips, busy = false;
            // Track.clips 按时间排序，避免长序列逐项跨宿主读取。
            var lo = 0, hi = clips ? clips.numItems - 1 : -1;
            while (lo <= hi) {
                var mid = Math.floor((lo + hi) / 2), clip = clips[mid];
                if (seconds < clip.start.seconds) hi = mid - 1;
                else if (seconds >= clip.end.seconds) lo = mid + 1;
                else { busy = true; break; }
            }
            tracks.push({name:String(track.name || ''), locked:!!(track.isLocked && track.isLocked()), busy:busy});
        }
        return JSON.stringify({sequenceID:String(seq.sequenceID), sequenceName:String(seq.name || ''),
            owner:String(app.project.documentID || app.project.path || ''), timecode:String(tc || (seconds.toFixed(3) + ' 秒')), tracks:tracks});
    } catch (e) {
        return JSON.stringify({error:'无法读取当前音轨，请刷新后重试'});
    }
}

function sfxInsertToTimelineStr(request) {
    try {
        var payload = request || sfxInsertPayload;
        if (!payload || !payload.path) return JSON.stringify({ error: '无插入数据' });
        var monitor=!!payload.monitor;
        var owner=String(app.project && (app.project.documentID || app.project.path) || '');
        if (payload.owner && payload.owner!==owner)
            return JSON.stringify({error:'工程已切换，请刷新音轨'});
        if (monitor && (!app.sourceMonitor || !app.sourceMonitor.openProjectItem))
            return JSON.stringify({error:'此版 PR 不支持源监视器打开选段，请用插入选段'});
        if(!monitor){
            var seq = app.project.activeSequence;
            if (!seq) return JSON.stringify({ error: '没有激活的序列' });
            if (payload.sequenceID != null && String(seq.sequenceID) !== String(payload.sequenceID))
                return JSON.stringify({error:'当前序列已切换，请重新选择音轨'});
            var positionSec = request ? seq.getPlayerPosition().seconds : payload.positionSec;
            if (typeof positionSec !== 'number' || !isFinite(positionSec) || positionSec < 0)
                return JSON.stringify({ error: '无法读取播放头位置，请重新选择时间线' });
            var aTrackIndex = payload.trackIndex == null ? seq.audioTracks.numTracks - 1 : payload.trackIndex;
            if (typeof aTrackIndex !== 'number' || aTrackIndex !== Math.floor(aTrackIndex) ||
                    aTrackIndex < 0 || aTrackIndex >= seq.audioTracks.numTracks)
                return JSON.stringify({error:'目标音轨不存在，请重新选择音轨'});
            var track = seq.audioTracks[aTrackIndex];
            if (!track) return JSON.stringify({ error: '目标音轨不存在，请检查插入设置' });
            if (payload.expectSec!=null && Math.abs(positionSec-payload.expectSec)>0.000001)
                return JSON.stringify({error:'播放头已移动，请在新的位置重新插入'});
        }
        var inSec = payload.inSec, outSec = payload.outSec;
        var hasRange = inSec != null || outSec != null;
        if (hasRange && (typeof inSec !== 'number' || typeof outSec !== 'number' ||
                !isFinite(inSec) || !isFinite(outSec) || inSec < 0 || outSec - inSec < 0.0499999))
            return JSON.stringify({ error: '选段无效，至少需要 0.05 秒' });

        // 快搜、库内插入和选段使用同一检查。取第一个结束位置晚于播放头的片段。
        function freeUntil(one) {
            var clips=one.clips, lo=0, hi=clips ? clips.numItems : 0;
            if (one.isLocked && one.isLocked()) return -1;
            while (lo<hi) {
                var mid=Math.floor((lo+hi)/2);
                if (Number(clips[mid].end.seconds)<=positionSec+0.000001) lo=mid+1;
                else hi=mid;
            }
            if (!clips || lo>=clips.numItems) return Infinity;
            return Number(clips[lo].start.seconds)-positionSec;
        }
        function room(audio,span,onlyHead) {
            var available=freeUntil(audio[aTrackIndex]);
            if (available===Infinity || (available>0.000001 && (onlyHead || (span>0 && available+0.000001>=span)))) return '';
            var other=[], choices=[];
            for (var j=0;j<audio.numTracks && other.length<3;j++) {
                if (j===aTrackIndex) continue;
                var gap=freeUntil(audio[j]);
                if (gap===Infinity || (span>0 && gap+0.000001>=span)) {
                    other.push('A'+(j+1)); choices.push(j);
                }
            }
            var reason=available>0.000001 && !(span>0) ? '无法确定音频时长' : 'A'+(aTrackIndex+1)+' 已占用';
            if (track.isLocked && track.isLocked()) reason='A'+(aTrackIndex+1)+' 已锁定';
            return {error:reason+(other.length?'，可选 '+other.join('、'):'，请移到空白处或选其他轨'),
                choices:choices,owner:owner,sequenceID:String(seq.sequenceID),sec:positionSec};
        }
        var span=hasRange ? outSec-inSec : 0;
        var conflict=!monitor && room(seq.audioTracks,span,!hasRange);
        if (conflict) return JSON.stringify(conflict);
        var f = new File(payload.path);
        if (!f.exists) return JSON.stringify({ error: '文件不存在: ' + payload.path });
        var root = app.project.rootItem;
        var findSource = function () {
            // 排除子剪辑，以免上次的选段成为本次的整段。
            var found = root.findItemsMatchingMediaPath(f.fsName, 1);
            return found && found.length !== undefined ? found[0] : found;
        };
        var projectItem = findSource();
        if (!projectItem) {
            if (!app.project.importFiles([f.fsName], true, root, false))
                return JSON.stringify({ error: '导入失败，请检查格式' });
            projectItem = findSource();
        }
        if (!projectItem) return JSON.stringify({ error: '未找到导入的音频素材' });
        var TICKS = 254016000000;
        if (!monitor && !hasRange) {
            try {
                var length=Number(projectItem.getOutPoint(2).seconds)-Number(projectItem.getInPoint(2).seconds);
                if (length>0 && isFinite(length)) span=length;
            } catch (unavailable) {}
        }
        if (hasRange) {
            var cutName = projectItem.name + ' [' + inSec.toFixed(3) + '-' + outSec.toFixed(3) + 's]';
            var tickIn=String(Math.round(inSec*TICKS)), tickOut=String(Math.round(outSec*TICKS));
            // 只复用上次由本面板创建、仍在本工程且入出点未变的音效子剪辑。
            var cache=sfxInsertToTimelineStr.lastRange, cut=null;
            if(payload.sourceSelection && cache && cache.project===app.project.documentID &&
               cache.source===projectItem.nodeId && cache.start===tickIn && cache.end===tickOut){
                try{
                    var matches=root.findItemsMatchingMediaPath(f.fsName,0);
                    for(var i=0;matches && i<matches.length;i++){
                        var candidate=matches[i];
                        if(candidate.nodeId===cache.id && candidate.name===cutName &&
                           candidate.getInPoint(2).ticks===cache.markIn && candidate.getOutPoint(2).ticks===cache.markOut){
                            cut=candidate;break;
                        }
                    }
                }catch(ignoreCache){}
            }
            if(!cut){
                cut=projectItem.createSubClip(cutName,tickIn,tickOut,1,0,1);
                if(payload.sourceSelection && cut && cut.nodeId && projectItem.nodeId && app.project.documentID){
                    try{
                        sfxInsertToTimelineStr.lastRange={project:app.project.documentID,source:projectItem.nodeId,id:cut.nodeId,
                            start:tickIn,end:tickOut,markIn:cut.getInPoint(2).ticks,markOut:cut.getOutPoint(2).ticks};
                    }catch(ignoreMarkers){}
                }
            }
            if (!cut || !cut.name) return JSON.stringify({ error: '无法创建音频子剪辑，已取消插入' });
            projectItem = cut;
        }
        if (monitor) {
            if (!hasRange) return JSON.stringify({error:'请先选择音效范围'});
            var result=app.sourceMonitor.openProjectItem(projectItem);
            if(result===false || (typeof result==='number' && result!==0))
                return JSON.stringify({error:'源监视器未打开，请在项目面板中检查选段'});
            return JSON.stringify({ok:true,opened:true,ranged:true,durationSec:outSec-inSec});
        }
        if (!monitor) {
            // 导入首次使用的素材可能耗时，提交前再次确认目标仍然有效。
            if (!app.project || String(app.project.documentID || app.project.path || '')!==owner)
                return JSON.stringify({error:'工程已切换，请重新选择音轨'});
            var active = app.project.activeSequence;
            if (!active || String(active.sequenceID) !== String(seq.sequenceID))
                return JSON.stringify({error:'当前序列已切换，请重新选择音轨'});
            track = aTrackIndex < active.audioTracks.numTracks ? active.audioTracks[aTrackIndex] : null;
            if (!track) return JSON.stringify({error:'目标音轨不存在，请重新选择音轨'});
            conflict=room(active.audioTracks,span,false);
            if (conflict) return JSON.stringify(conflict);
        }
        var ticks = String(Math.round(positionSec * TICKS));
        if (track.insertClip(projectItem, ticks, -1, aTrackIndex) === false)
            return JSON.stringify({ error: '插入失败，请检查目标音轨' });

        return JSON.stringify({
            ok: true, trackIndex: aTrackIndex, positionSec: positionSec, name: f.name,
            ranged: hasRange,
            inSec: hasRange ? inSec : null,
            outSec: hasRange ? outSec : null,
            durationSec: hasRange ? (outSec - inSec) : null
        });
    } catch (e) {
        return JSON.stringify({ error: '插入时间线失败: ' + e.toString() });
    }
}

function sfxImportToBinStr() {
    try {
        var files = sfxImportPayload;
        if (!files || files.length === 0) return JSON.stringify({ error: '没有要导入的文件' });
        var root = app.project.rootItem;
        var bin = null;
        for (var i = 0; i < root.children.numItems; i++) {
            var c = root.children[i];
            try {
                if (c.name === '音效库') { bin = c; break; }
            } catch (e) {}
        }
        if (!bin) {
            try { bin = root.createBin('音效库'); } catch (e) {
                return JSON.stringify({ error: '创建素材箱失败: ' + e.toString() });
            }
        }
        var imported = [];
        for (var j = 0; j < files.length; j++) {
            var f = new File(files[j]);
            if (!f.exists) { imported.push(f.name + '(不存在)'); continue; }
            var ok = app.project.importFiles([f.fsName], true, bin, false);
            if (ok) imported.push(f.name);
            else imported.push(f.name + '(失败)');
        }
        return JSON.stringify({ ok: true, bin: '音效库', imported: imported });
    } catch (e) {
        return JSON.stringify({ error: '导入音效失败: ' + e.toString() });
    }
}

// 导入音乐文件到「音乐」素材箱（从全局变量 musicImportPayload 读文件列表）
// 与 sfxImportToBinStr 同构，仅目标素材箱不同；供「音乐」板块下载后一键导入 PR 用
function musicImportToBinStr() {
    try {
        var files = musicImportPayload;
        if (!files || files.length === 0) return JSON.stringify({ error: '没有要导入的文件' });
        var root = app.project.rootItem;
        var bin = null;
        for (var i = 0; i < root.children.numItems; i++) {
            var c = root.children[i];
            try {
                if (c.name === '音乐') { bin = c; break; }
            } catch (e) {}
        }
        if (!bin) {
            try { bin = root.createBin('音乐'); } catch (e) {
                return JSON.stringify({ error: '创建素材箱失败: ' + e.toString() });
            }
        }
        var imported = [];
        for (var j = 0; j < files.length; j++) {
            var f = new File(files[j]);
            if (!f.exists) { imported.push(f.name + '(不存在)'); continue; }
            var ok = app.project.importFiles([f.fsName], true, bin, false);
            if (ok) imported.push(f.name);
            else imported.push(f.name + '(失败)');
        }
        return JSON.stringify({ ok: true, bin: '音乐', imported: imported });
    } catch (e) {
        return JSON.stringify({ error: '导入音乐失败: ' + e.toString() });
    }
}

// 导入视频文件到「视频」素材箱（从全局变量 videoImportPayload 读文件列表）
// 与 musicImportToBinStr 同构，仅目标素材箱不同；供「视频下载」板块下载后一键导入 PR 用
function videoImportToBinStr() {
    try {
        var files = videoImportPayload;
        if (!files || files.length === 0) return JSON.stringify({ error: '没有要导入的文件' });
        var root = app.project.rootItem;
        var bin = null;
        for (var i = 0; i < root.children.numItems; i++) {
            var c = root.children[i];
            try {
                if (c.name === '视频') { bin = c; break; }
            } catch (e) {}
        }
        if (!bin) {
            try { bin = root.createBin('视频'); } catch (e) {
                return JSON.stringify({ error: '创建素材箱失败: ' + e.toString() });
            }
        }
        var imported = [];
        for (var j = 0; j < files.length; j++) {
            var f = new File(files[j]);
            if (!f.exists) { imported.push(f.name + '(不存在)'); continue; }
            var ok = app.project.importFiles([f.fsName], true, bin, false);
            if (ok) imported.push(f.name);
            else imported.push(f.name + '(失败)');
        }
        return JSON.stringify({ ok: true, bin: '视频', imported: imported });
    } catch (e) {
        return JSON.stringify({ error: '导入视频失败: ' + e.toString() });
    }
}

// ==================== 板块五：字幕校对 ====================
// 列出项目里所有 .srt 字幕素材（供校对选择字幕）
// 注意：item.type 是数字（1=bin/2=clip/3=file/4=root），不能当字符串比较；
// 改用「有无 children」判断是否容器，更健壮。
function ckListProjectSrt() {
    try {
        var root = app.project.rootItem;
        var list = [];
        var visited = {};
        var debug = [];

        function getMediaPath(pi) {
            try {
                if (pi.getMediaPath) {
                    var p = pi.getMediaPath();
                    if (p) return p;
                }
            } catch (e) {}
            try {
                if (pi.mediaItem && pi.mediaItem.file) return pi.mediaItem.file.fsName;
            } catch (e) {}
            return '';
        }

        // 注意：与 vcListProjectMedia 内的同名 walk 是不同用途（本版遍历 srt + 收集诊断），勿合并
        function walk(item, binPath) {
            if (!item) return;
            try {
                var id = item.nodeId || item.name;
                if (visited[id]) return;
                visited[id] = true;
            } catch (e) {}

            // 有 children 就当容器递归（bin/root 都有 children）
            var children = null;
            try { children = item.children; } catch (e) {}
            if (children && children.numItems !== undefined && children.numItems > 0) {
                for (var i = 0; i < children.numItems; i++) {
                    var child = null;
                    try { child = children[i]; } catch (e) {}
                    var childName = '';
                    try { childName = child ? child.name : ''; } catch (e) {}
                    var childBinPath = binPath ? binPath + '/' + childName : childName;
                    walk(child, childBinPath);
                }
                return;
            }

            // 叶子：收集诊断信息（最多 200 条，防爆）
            var nm = '';
            try { nm = item.name; } catch (e) {}
            var mp = getMediaPath(item);
            var t = '';
            try { t = String(item.type); } catch (e) {}
            if (debug.length < 200) {
                var mpShort = mp;
                if (mp && mp.length > 60) mpShort = '...' + mp.substring(mp.length - 57);
                debug.push({ name: nm, type: t, ext: (mp || '').toLowerCase().split('.').pop(), hasMediaPath: mp ? 1 : 0, mediaPath: mpShort || '' });
            }

            // 只收 .srt：优先看媒体路径后缀，其次看名字后缀
            var ext = '';
            if (mp) { try { ext = mp.toLowerCase().split('.').pop(); } catch (e) {} }
            if (ext !== 'srt') {
                var nameLower = nm.toLowerCase();
                if (nameLower.substring(nameLower.length - 4) === '.srt') ext = 'srt';
            }
            if (ext !== 'srt') return;

            list.push({
                name: nm,
                mediaPath: mp,
                binPath: binPath || ''
            });
        }

        walk(root, '');
        return JSON.stringify({ ok: true, items: list, count: list.length, debug: debug });
    } catch (e) {
        return JSON.stringify({ error: '遍历项目字幕失败: ' + e.toString() });
    }
}

// 按项目面板选中的 srt 素材路径取媒体路径（供校对直接指定）
function ckGetSrtByPath(pathStr) {
    try {
        var found = app.project.rootItem.findItemsMatchingMediaPath(pathStr, 1);
        var pi = null;
        if (found && found.length !== undefined && found.length > 0) pi = found[0];
        else if (found && found.length === undefined) pi = found;
        if (!pi) return JSON.stringify({ error: '未找到该字幕素材' });
        return JSON.stringify({ ok: true, name: pi.name, mediaPath: pathStr });
    } catch (e) {
        return JSON.stringify({ error: '读取字幕素材失败: ' + e.toString() });
    }
}

// 读取项目面板当前选中的素材（方案 B：用户选中哪个 srt，就读哪个）
// 返回尽可能多的诊断字段，方便确认 caption 素材是否能拿到磁盘路径
function ckGetSelectedSrt() {
    try {
        var sel = null;
        try { sel = app.getCurrentProjectViewSelection(); } catch (e) {}
        if (!sel) return JSON.stringify({ error: '没有选中的素材（请在项目面板点选一个字幕素材）' });
        var arr = sel;
        // 可能返回单个对象或数组
        var item = null;
        if (sel.length !== undefined) {
            if (sel.length === 0) return JSON.stringify({ error: '没有选中的素材' });
            item = sel[0];
        } else {
            item = sel;
        }
        if (!item) return JSON.stringify({ error: '选中项为空' });

        var name = '';
        try { name = item.name; } catch (e) {}
        var type = '';
        try { type = String(item.type); } catch (e) {}
        var mp = '';
        try { if (item.getMediaPath) mp = item.getMediaPath(); } catch (e) {}
        if (!mp) {
            try { if (item.mediaItem && item.mediaItem.file) mp = item.mediaItem.file.fsName; } catch (e) {}
        }
        var treePath = '';
        try { treePath = item.treePath || ''; } catch (e) {}

        return JSON.stringify({
            ok: true,
            name: name,
            type: type,
            mediaPath: mp,
            treePath: treePath
        });
    } catch (e) {
        return JSON.stringify({ error: '读取选中素材失败: ' + e.toString() });
    }
}

// 定位播放头：把指定序列的播放头跳到指定秒数（供字幕校对差异项点击定位）

// 按序列名取 id（截帧需要精确定位到用户勾选的那条序列）
function lsSeqIdByNameStr(seqName) {
    try {
        var name = String(seqName || '');
        if (!name) return JSON.stringify({ error: '缺序列名' });
        var proj = app.project;
        for (var i = 0; i < proj.sequences.numSequences; i++) {
            var s = proj.sequences[i];
            try { if (s.name === name) return JSON.stringify({ ok: true, id: s.sequenceID, name: s.name }); } catch (e) {}
        }
        return JSON.stringify({ error: '找不到序列: ' + name });
    } catch (e) {
        return JSON.stringify({ error: e.toString() });
    }
}

// ==================== 截帧：导出当前播放头所在帧为 PNG ====================
// 供「本地去字幕」面板做可视化框选：截一帧 → 面板里画框 → 换算成像素区域。
// 官方 API（Adobe PProPanel 示例）：先 app.enableQE()，再
//   qe.project.getActiveSequence().exportFramePNG(timecode, outputPathWithoutExt)
// 参数：
//   seqId  序列 id（为空则用当前活动序列）
//   seconds 秒数（为空则用当前播放头位置）
//   outPathNoExt 输出路径（不带扩展名，PR 会补 .png）
function lsGrabFrameStr(seqId, seconds, outPathNoExt) {
    try {
        if (!outPathNoExt) return JSON.stringify({ error: '缺输出路径' });
        var seq = null;
        if (seqId !== undefined && seqId !== null && seqId !== '') {
            seq = wsFindSequence(seqId);
        }
        if (!seq) seq = app.project.activeSequence;
        if (!seq) return JSON.stringify({ error: '没有可用序列（请先打开一个序列）' });

        // 让目标序列成为活动序列（截帧走 QE 的活动序列）
        var wasSeq = app.project.activeSequence;
        try {
            if (seq && wasSeq && seq.sequenceID !== wasSeq.sequenceID) {
                app.project.activeSequence = seq;
            }
        } catch (e0) {}

        // 定位播放头（给定秒数时）
        var sec = parseFloat(seconds);
        if (isFinite(sec) && sec >= 0) {
            try { seq.setPlayerPosition(String(Math.round(sec * 254016000000))); } catch (e1) {}
        }

        var timecode = '';
        try {
            app.enableQE();
            var qeSeq = qe.project.getActiveSequence();
            if (!qeSeq) return JSON.stringify({ error: 'QE 拿不到活动序列' });
            timecode = qeSeq.CTI.timecode;   // 当前时间指示器的时间码
            qeSeq.exportFramePNG(timecode, outPathNoExt);
        } catch (e2) {
            return JSON.stringify({ error: '截帧失败: ' + e2.toString() });
        }

        var pngPath = outPathNoExt;
        var f = new File(outPathNoExt + '.png');
        if (f.exists) pngPath = f.fsName;
        else {
            var f2 = new File(outPathNoExt);
            if (f2.exists) pngPath = f2.fsName;
        }

        var info = { ok: true, path: pngPath, timecode: timecode, seconds: (isFinite(sec) ? sec : -1) };
        // 帧尺寸（供面板把框选比例换算成像素）
        try {
            var fs2 = seq.frameSizeHorizontal;
            var fs3 = seq.frameSizeVertical;
            if (fs2 && fs3) { info.width = fs2; info.height = fs3; }
        } catch (e3) {}
        if (!info.width) {
            try { info.width = seq.videoFrameWidth; info.height = seq.videoFrameHeight; } catch (e4) {}
        }
        info.seqName = seq.name;
        return JSON.stringify(info);
    } catch (e) {
        return JSON.stringify({ error: '截帧异常: ' + e.toString() });
    }
}

// 读取序列帧尺寸（无帧可截时面板也能换算比例）
function lsSeqFrameSizeStr(seqId) {
    try {
        var seq = null;
        if (seqId !== undefined && seqId !== null && seqId !== '') seq = wsFindSequence(seqId);
        if (!seq) seq = app.project.activeSequence;
        if (!seq) return JSON.stringify({ error: '没有可用序列' });
        var w = 0, h = 0;
        try { w = seq.frameSizeHorizontal; h = seq.frameSizeVertical; } catch (e) {}
        if (!w || !h) { try { w = seq.videoFrameWidth; h = seq.videoFrameHeight; } catch (e2) {} }
        return JSON.stringify({ ok: true, width: w, height: h, seqName: seq.name });
    } catch (e) {
        return JSON.stringify({ error: e.toString() });
    }
}

// 参数：seqId（序列 ID）、seconds（秒，浮点）。PR 播放头是 ticks 字符串，254016000000 ticks = 1 秒。
function ckSeekToStr(seqId, seconds, expectedProject) {
    try {
        if (expectedProject && String(app.project.path || '') !== expectedProject)
            return JSON.stringify({error:'工程已切换，请重新选择本集字幕'});
        var seq = wsFindSequence(seqId);
        if (!seq) return JSON.stringify({ error: '找不到序列' });
        var sec = parseFloat(seconds);
        if (isNaN(sec)) return JSON.stringify({ error: '时间无效' });
        // 激活序列，让 PR 界面跟着跳
        try { app.project.activeSequence = seq; } catch (e) {}
        var ticks = Math.round(sec * 254016000000);
        try { seq.setPlayerPosition(String(ticks)); } catch (e) {
            return JSON.stringify({ error: '定位失败: ' + e.toString() });
        }
        return JSON.stringify({ ok: true, positionSec: sec });
    } catch (e) {
        return JSON.stringify({ error: '定位失败: ' + e.toString() });
    }
}

// 从独立插件 com.delivery.multiexport 整合而来（me 前缀）
// 核心 API（已验证）：
//   sequence.exportAsMediaDirect(outputPath, presetPath, exportType)
//   track.setMute(1/0)   静音 / 恢复 音频轨
function meVersion() { return "3.3.0"; }

// 列出项目里所有序列
function meListSequences() {
    try {
        var seqs = [];
        for (var i = 0; i < app.project.sequences.numSequences; i++) {
            var item = app.project.sequences[i];
            var count = -1;
            try { count = item.audioTracks.numTracks; } catch (trackError) {}
            seqs.push({ name: item.name, id: i, uid: String(item.sequenceID || ""), audioCount: count });
        }
        return "OK:" + JSON.stringify(seqs);
    } catch (e) { return "ERR:" + e; }
}

// 激活指定序列（按名字）
// 容错：去首尾空白、忽略大小写、全角空格→半角、忽略所有空格后比较
function meActivateSequence(name, expectedProject, expectedId) {
    try {
        if (expectedProject && String(app.project.path || app.project.name) !== expectedProject) return "ERR:工程已变化，请刷新";
        var target = String(name == null ? "" : name);
        function norm(s) {
            return String(s == null ? "" : s)
                .replace(/\u3000/g, " ")
                .replace(/^\s+|\s+$/g, "")
                .toLowerCase();
        }
        function compact(s) { return norm(s).replace(/\s+/g, ""); }
        var tn = norm(target), tc = compact(target);
        var exact = null, loose = null, avail = [];
        for (var i = 0; i < app.project.sequences.numSequences; i++) {
            var sq = app.project.sequences[i];
            var sn = String(sq.name == null ? "" : sq.name);
            avail.push(sn);
            if (sn === target) { exact = sq; break; }
            if (!loose && (norm(sn) === tn || compact(sn) === tc)) { loose = sq; }
        }
        var hit = exact || loose;
        if (hit) {
            if (expectedId && String(hit.sequenceID) !== expectedId) return "ERR:序列已更换，请刷新";
            app.project.activeSequence = hit;
            return "OK:" + hit.name;
        }
        return "ERR:未找到序列 [" + target + "]；当前项目可用序列（" + avail.length + "）：" + avail.join(" | ");
    } catch (e) { return "ERR:" + e; }
}

// 列出活动序列的所有音频轨（含名称）
// 读取音频轨列表。
// 可选 seqName：指定序列名时按名激活后再读 —— 关键，因为 activeSequence 未必
// 是用户勾选的那条序列；若读错序列，就会只看到它自己的音轨（例如只有 A1）。
// 返回 { seqName, numTracks, tracks:[{index,name,muted}] }
function meListAudioTracks(seqName, readOnly) {
    try {
        var s = null;
        var want = String(seqName == null ? "" : seqName);
        if (want) {
            // 按名精确/宽松匹配（与 meActivateSequence 同口径）
            function norm(x) { return String(x == null ? "" : x).replace(/\u3000/g, " ").replace(/^\s+|\s+$/g, "").toLowerCase(); }
            function compact(x) { return norm(x).replace(/\s+/g, ""); }
            var tn = norm(want), tc = compact(want), exact = null, loose = null;
            for (var k = 0; k < app.project.sequences.numSequences; k++) {
                var sq = app.project.sequences[k];
                var sn = String(sq.name == null ? "" : sq.name);
                if (!exact && norm(sn) === tn) exact = sq;
                if (!loose && compact(sn) === tc) loose = sq;
            }
            s = exact || loose || null;
            if (s && !readOnly) { try { app.project.activeSequence = s; } catch (_) {} }
        }
        if (!s) s = app.project.activeSequence;
        if (!s) return "ERR:没有活动序列";

        var tracks = [];
        var n = 0;
        try { n = s.audioTracks.numTracks; } catch (_) {}
        for (var i = 0; i < n; i++) {
            var nm = "", muted = null;
            try { nm = s.audioTracks[i].name; } catch (_) {}
            try { muted = !!s.audioTracks[i].isMuted(); } catch (_) {}
            tracks.push({ index: i, name: nm, muted: muted });
        }
        var out = { seqName: String(s.name == null ? "" : s.name), numTracks: n, tracks: tracks };
        return "OK:" + JSON.stringify(out);
    } catch (e) { return "ERR:" + e; }
}

// 静音所有「不在保留列表内」的音频轨
// keepListStr: 逗号分隔的 0-based 索引字符串，如 "0,1"
function meMuteExcept(keepListStr) {
    try {
        var s = app.project.activeSequence;
        if (!s) return "ERR:没有活动序列";
        var parts = String(keepListStr).split(',');
        var keepSet = {};
        for (var k = 0; k < parts.length; k++) {
            var idx = parseInt(parts[k], 10);
            if (!isNaN(idx)) keepSet[String(idx)] = true;
        }
        var n = s.audioTracks.numTracks;
        var muted = [];
        var kept = [];
        for (var i = 0; i < n; i++) {
            var keep = (keepSet[String(i)] === true);
            s.audioTracks[i].setMute(keep ? 0 : 1);
            if (keep) kept.push(i + 1); else muted.push(i + 1);
        }
        return "OK:" + JSON.stringify({ muted: muted, kept: kept, total: n });
    } catch (e) { return "ERR:" + e; }
}

// 取消所有音频轨静音（逐个处理，单个失败不中断整体）
// 按保存的状态还原各音频轨静音（供语音克隆「独奏该轨渲染」后还原用户自己的设置）
// statesStr: "0:0,1:1" 形式（音频轨索引:是否静音）
function meRestoreMuteStates(statesStr) {
    try {
        var s = app.project.activeSequence;
        if (!s) return "ERR:没有活动序列";
        var parts = String(statesStr == null ? "" : statesStr).split(',');
        var n = s.audioTracks.numTracks;
        var done = 0, failed = 0;
        for (var k = 0; k < parts.length; k++) {
            var seg = parts[k].split(':');
            if (seg.length !== 2) continue;
            var idx = parseInt(seg[0], 10);
            var mu = parseInt(seg[1], 10) ? 1 : 0;
            if (isNaN(idx) || idx < 0 || idx >= n) { failed++; continue; }
            try { s.audioTracks[idx].setMute(mu); done++; } catch (e) { failed++; }
        }
        return "OK:" + JSON.stringify({ restored: done, failed: failed });
    } catch (e) { return "ERR:" + e; }
}

function meUnmuteAll() {
    try {
        var s = app.project.activeSequence;
        if (!s) return "ERR:没有活动序列";
        var n = s.audioTracks.numTracks;
        var failed = 0;
        for (var i = 0; i < n; i++) {
            try { s.audioTracks[i].setMute(0); } catch (e) { failed++; }
        }
        if (failed > 0) return "ERR:" + failed + " 条轨道恢复失败";
        return "OK:";
    } catch (e) { return "ERR:" + e; }
}

// ==================== AME 队列渲染（不占用 PR） ====================
// 与 meExport 的区别：
//   meExport  → exportAsMediaDirect，PR 前台渲染，导出期间 PR 被占用；
//   下面这几个 → app.encoder，任务交给 Adobe Media Encoder 后台渲染。
//
// 关键机制：AME 在「任务入队那一刻」捕获序列状态（含音轨静音），
// 所以能「版本A入队 → 改轨道 → 版本B入队」，各版本互不影响。
// 这样可以先把一批任务全排进 ME 队列，最后统一开渲，PR 全程不参与渲染。

// 把活动序列加入 AME 队列（只入队，不立即渲染）
// 参数与 meExport 对齐：outputPath / presetPath / workAreaType
// 交付的临时混音只在一次宿主调用内生效。面板被关闭也不依赖后续回调复原。
// 交付只操作明确勾选的序列，审片时切换时间线不会改变批次目标。
function meDeliverySequence(target) {
    var project = app.project;
    if (!project || !target || !target.id || !target.project ||
            String(project.path || project.name) !== target.project) return null;
    var items = project.sequences;
    for (var i = 0; i < items.numSequences; i++) {
        var candidate = items[i];
        if (String(candidate.sequenceID) === target.id && String(candidate.name) === target.seq) return candidate;
    }
    return null;
}

// 只检查勾选版本可能输出的轨道。离线依据宿主状态，不用磁盘路径推断合成素材或嵌套序列。
function meReviewMedia(request) {
    try {
        var target = JSON.parse(request), s = meDeliverySequence(target);
        if (!s) return JSON.stringify({error:'工程或序列已变，请刷新后再检查'});
        var result = {offline:0,names:[],unknown:0,checked:0,duration:0}, seen = {}, keep = {}, i;
        try {result.duration = Number(s.end.seconds) || Number(s.end)/254016000000 || 0;} catch (e0) {}
        if (target.keep) for (i = 0; i < target.keep.length; i++) keep[target.keep[i]]=true;
        function check(tracks,prefix) {
            if (!tracks) return;
            for (var index = 0; index < tracks.numTracks; index++) {
                var track = tracks[index];
                try {
                    if (prefix==='A' && target.keep && !keep[index] && !target.original) continue;
                    if ((prefix==='V'||!keep[index]) && track.isMuted && track.isMuted()) continue;
                    var clips = track.clips;
                    if (!clips) continue;
                    var size = clips.numItems;
                    for (var k=0; k<size; k++) {
                        try {
                            var clip = clips[k];
                            if (!clip || clip.disabled) continue;
                            var item = clip.projectItem;
                            if (!item) continue;
                            var id = item.nodeId ? 'n'+item.nodeId : '';
                            if (id && seen[id]) continue;
                            if (id) seen[id] = true;
                            if (!item.isOffline) {result.unknown++; continue;}
                            if (item.isOffline()) {
                                result.offline++;
                                if (result.names.length<5) result.names.push(prefix+(index+1)+' · '+String(item.name || clip.name || '素材'));
                            }
                            result.checked++;
                        } catch (badClip) {result.unknown++;}
                    }
                } catch (badTrack) {result.unknown++;}
            }
        }
        check(s.videoTracks,'V');
        check(s.audioTracks,'A');
        return JSON.stringify(result);
    } catch (err) {return JSON.stringify({error:'无法读取交付轨道，请刷新后重试'});}
}

function meGuardDelivery(outputPath, presetPath, mode, guardJson, submit) {
    var tracks = null, previous = [], touched = [], result = "", failed = [];
    try {
        var target = JSON.parse(guardJson);
        var s = meDeliverySequence(target);
        if (!s) {
            return "ERR:工程或序列已变化，请刷新序列并重新检查";
        }
        if (new File(outputPath).exists) return "ERR:输出已存在，已保护原文件";
        var sidecars = target.sidecars || [];
        for (var n = 0; n < sidecars.length; n++) {
            if (new File(sidecars[n]).exists) return "ERR:字幕已存在，已保护原文件 " + sidecars[n];
        }
        if (target.keep !== null) {
            tracks = s.audioTracks;
            var count = tracks.numTracks, keep = {}, i, k;
            if (!target.keep || !target.keep.length) return "ERR:未指定保留轨";
            for (k = 0; k < target.keep.length; k++) {
                var idx = Number(target.keep[k]);
                if (!isFinite(idx) || idx !== Math.floor(idx) || idx < 0 || idx >= count) return "ERR:保留轨不存在，请刷新音轨";
                keep[idx] = true;
            }
            for (i = 0; i < count; i++) {
                var state = tracks[i].isMuted();
                if (state === undefined || state === null) return "ERR:无法读取音轨原静音状态";
                previous.push(state ? 1 : 0);
            }
            for (i = 0; i < count; i++) {
                var next = keep[i] ? 0 : 1;
                if (previous[i] === next) continue;
                touched.push(i);
                tracks[i].setMute(next);
                if (!!tracks[i].isMuted() !== !!next) throw Error("无法切换 A" + (i + 1) + " 静音");
            }
        }
        result = submit(outputPath,presetPath,mode,null,s);
    } catch (ex) {
        result = "ERR:" + ex;
    } finally {
        for (var j = touched.length - 1; j >= 0; j--) {
            var slot = touched[j];
            try {
                tracks[slot].setMute(previous[slot]);
                if (!!tracks[slot].isMuted() !== !!previous[slot]) failed.push("A" + (slot + 1));
            } catch (e) { failed.push("A" + (slot + 1)); }
        }
    }
    if (failed.length) return "ERR:请核对 " + failed.join("/") + " 原静音状态，恢复失败。提交返回 " + result;
    return result;
}

function meEnqueueAME(outputPath, presetPath, workAreaType, guardJson, checkedSequence) {
    if (guardJson) return meGuardDelivery(outputPath,presetPath,workAreaType,guardJson,meEnqueueAME);
    try {
        if (!app.encoder) return "ERR:当前 Premiere 不支持 app.encoder";
        var s = checkedSequence || app.project.activeSequence;
        if (!s) return "ERR:没有活动序列";
        var preset = new File(presetPath);
        if (!preset.exists) return "ERR:找不到预设 " + presetPath;
        var output = new File(outputPath);
        var parent = output.parent;
        if (parent && !parent.exists) parent.create();
        var wa = (workAreaType === undefined || workAreaType === null) ? 0 : workAreaType;
        // 第 5 参 removeUponCompletion：0 = 渲染完成后保留在 ME 队列里
        //   （保留历史，便于回查/重渲；传 1 会在完成瞬间消失）
        // 第 6 参：是否立即开始渲染（false = 只入队，等 meStartBatch）
        //   注：官方文档只列 5 个参数，第 6 个在官方示例 PProPanel 中使用。
        var REMOVE_AFTER = 0;
        var jobId = app.encoder.encodeSequence(s, output.fsName, preset.fsName, wa, REMOVE_AFTER, false);
        if (jobId === 0 || jobId === "0" || jobId === null || jobId === undefined) {
            return "ERR:入队失败（返回 " + jobId + "）";
        }
        return "OK:" + jobId;
    } catch (e) { return "ERR:" + e; }
}

// 拉起 Adobe Media Encoder（首次启动较慢，建议提前调用）
function meLaunchEncoder() {
    try {
        if (!app.encoder) return "ERR:当前 Premiere 不支持 app.encoder";
        app.encoder.launchEncoder();
        return "OK:";
    } catch (e) { return "ERR:" + e; }
}

// 开始渲染 AME 队列中已入队的全部任务
function meStartBatch() {
    try {
        if (!app.encoder) return "ERR:当前 Premiere 不支持 app.encoder";
        if (app.encoder.startBatch() === false) return "ERR:编码器未启动队列";
        return "OK:";
    } catch (e) { return "ERR:" + e; }
}

// 绑定 AME 任务事件 → 转发给 CEP 面板（供面板等待渲染完成）
// CEP 侧在 window.__vhAmeHooks 里放好回调，这里把它们接到 AME 事件上。
var _ameHooksBound = false;

// ==================== AME 预检：PR 与 Media Encoder 是否配套 ====================
// 为什么需要：PR 与 AME 必须主版本一致才能通过队列通信。不配套时
// app.encoder.encodeSequence 仍可能返回一个 jobId（不报错），但任务不会真的
// 进 ME 队列，而是由 PR 本地渲染 —— 表象就是「ME 被拉起来了，但任务没送出去」。
// 所以在入队前先查清楚并明确告知，而不是静默地让 PR 本地渲。
function mePreflight() {
    var out = { ok: false, pr: {}, me: {}, pairs: [], warnings: [] };
    try {
        try { out.pr.version = String(app.version || ''); } catch (e) {}
        try { out.pr.build = String(app.build || ''); } catch (e) {}
        var prMajor = '';
        var mv = /^(\d+)/.exec(out.pr.version);
        if (mv) prMajor = mv[1];
        out.pr.major = prMajor;

        try { out.pr.encoderObject = !!app.encoder; } catch (e) { out.pr.encoderObject = false; }
        // 新版 PR（25.6+）的 EncoderManager 有 isAMEInstalled；老旧 ExtendScript
        // 的 app.encoder 没有该属性，所以「有就读，没有不报错」。
        var hasInstalledFlag = false, installedFlag = null;
        try {
            if (app.encoder && app.encoder.isAMEInstalled !== undefined) {
                hasInstalledFlag = true;
                installedFlag = !!app.encoder.isAMEInstalled;
            }
        } catch (e) {}
        out.pr.hasAmeInstalledFlag = hasInstalledFlag;
        out.pr.ameInstalled = installedFlag;

        // 扫描本机 Adobe 安装目录，取目录名末尾年份
        var roots = ['/c/Program Files/Adobe', '/c/Program Files (x86)/Adobe'];
        var meYears = [], prYears = [];
        function scan(rootPath, list, prefix) {
            try {
                var f = new Folder(rootPath);
                if (!f.exists) return;
                var subs = f.getFiles();
                for (var i = 0; i < subs.length; i++) {
                    var nm = String(subs[i].displayName || subs[i].name || '');
                    if (nm.indexOf(prefix) !== 0) continue;
                    var ym = /(20\d\d)\s*$/.exec(nm);
                    if (ym && list.join(',').indexOf(ym[1]) < 0) list.push(ym[1]);
                }
            } catch (e) {}
        }
        for (var r = 0; r < roots.length; r++) {
            scan(roots[r], meYears, 'Adobe Media Encoder');
            scan(roots[r], prYears, 'Adobe Premiere Pro');
        }
        out.me.years = meYears;
        out.pr.years = prYears;

        if (!meYears.length) {
            out.match = false; out.ok = false; out.reason = 'NO_ME';
            out.warnings.push('本机未找到 Adobe Media Encoder 安装（PR 与 ME 需配套安装才能走队列）');
            return JSON.stringify(out);
        }
        var matched = [];
        for (var a = 0; a < prYears.length; a++) {
            for (var b = 0; b < meYears.length; b++) {
                if (prYears[a] === meYears[b]) matched.push(prYears[a]);
            }
        }
        out.pairs = matched;
        out.match = matched.length > 0;
        out.ok = out.match && out.pr.encoderObject;
        if (!out.match) {
            out.reason = 'VERSION_MISMATCH';
            out.warnings.push('PR 年份 [' + prYears.join('/') + '] 与 Media Encoder [' +
                              meYears.join('/') + '] 无交集：版本不配套，队列任务会落到 PR 本地渲染');
        }
        if (!out.pr.encoderObject) {
            out.reason = 'NO_ENCODER_API';
            out.warnings.push('app.encoder 不可用');
        }
        if (hasInstalledFlag && installedFlag === false) {
            out.ok = false; out.reason = 'AME_NOT_INSTALLED';
            out.warnings.push('PR 自报未检测到配套的 Media Encoder（isAMEInstalled=false）');
        }
        return JSON.stringify(out);
    } catch (e) {
        out.reason = 'ERROR';
        out.warnings.push('预检异常: ' + e.toString());
        return JSON.stringify(out);
    }
}

function meBindAmeCallbacks() {
    try {
        if (!app.encoder) return "ERR:app.encoder 不可用";
        if (_ameHooksBound) return "OK:";
        // ExtendScript 拿不到面板的 window，必须通过 CSXS 事件派发；
        // 面板侧用 CSInterface.addEventListener('com.vh.ameJob', fn) 接收。
        var _plugplug = null;
        try { _plugplug = new ExternalObject("lib:PlugPlugExternalObject"); } catch (e) {}
        function call(kind, a, b) {
            try {
                if (!_plugplug) return;
                var ev = new CSXSEvent();
                ev.type = "com.vh.ameJob";
                ev.data = JSON.stringify({ kind: kind, jobId: String(a == null ? "" : a), payload: b == null ? "" : String(b) });
                ev.dispatch();
            } catch (e) {}
        }
        app.encoder.bind("onEncoderJobComplete", function (jobId, outPath) { call("complete", jobId, outPath); });
        app.encoder.bind("onEncoderJobError", function (jobId, msg) { call("error", jobId, msg); });
        app.encoder.bind("onEncoderJobCanceled", function (jobId) { call("canceled", jobId); });
        app.encoder.bind("onEncoderJobProgress", function (jobId, pct) { call("progress", jobId, pct); });
        _ameHooksBound = true;
        return "OK:";
    } catch (e) { return "ERR:" + e; }
}

// 探测 app.encoder 是否可用（面板选择通道时提示用）
function meEncoderAvailable() {
    try {
        if (!app.encoder) return "OK:" + JSON.stringify({ available: false, reason: "app.encoder 不可用" });
        return "OK:" + JSON.stringify({ available: true });
    } catch (e) {
        return "OK:" + JSON.stringify({ available: false, reason: String(e) });
    }
}

// 用指定预设导出活动序列
// exportType: 0 = 整个序列, 1 = 入点到出点
function meExport(outputPath, presetPath, exportType, guardJson, checkedSequence) {
    if (guardJson) return meGuardDelivery(outputPath,presetPath,exportType,guardJson,meExport);
    try {
        var s = checkedSequence || app.project.activeSequence;
        if (!s) return "ERR:没有活动序列";

        var preset = new File(presetPath);
        if (!preset.exists) return "ERR:找不到预设 " + presetPath;

        var output = new File(outputPath);
        var parent = output.parent;
        if (parent && !parent.exists) parent.create();

        var ok = s.exportAsMediaDirect(output.fsName, preset.fsName, exportType || 0);
        if (!ok) return "ERR:exportAsMediaDirect 返回失败";
        return "OK:" + output.fsName;
    } catch (e) { return "ERR:" + e; }
}

// ==================== 选中片段：去字幕/超分 按片段导出 ====================
// 读取时间轴当前选中的片段信息（只读，用于面板显示）
// 返回 { seqName, startSec, endSec, durationSec, clipCount, onVideoTracks }
// 设计说明：区间导出（exportType=1）渲染的是序列该时间段上的画面，
// 与「选中的块是视频还是音频」无关，所以这里不做类型过滤，
// 直接把所有选中项取并集算区间；额外回报其中多少个落在视频轨上（仅作提示）。
// 读取当前序列的入点/出点（供「从时间轴采集音效」的入出点模式用）
// 返回 { inSec, outSec, durationSec }；PR 的 getInPoint/getOutPoint 正常返 Real（秒），
// 个别版本可能返回 Time 对象或 -1，做双重兼容。
function meGetSequenceInOut() {
    try {
        var seq = app.project.activeSequence;
        if (!seq) return "ERR:没有激活的序列";
        var inSec = -1, outSec = -1;
        try { inSec = seq.getInPoint(); } catch (e) { inSec = -1; }
        if (typeof inSec !== 'number' || inSec < 0) {
            try { var ipt = seq.getInPointAsTime(); if (ipt && ipt.seconds !== undefined) inSec = ipt.seconds; } catch (e2) {}
        }
        try { outSec = seq.getOutPoint(); } catch (e3) { outSec = -1; }
        if (typeof outSec !== 'number' || outSec < 0) {
            try { var opt = seq.getOutPointAsTime(); if (opt && opt.seconds !== undefined) outSec = opt.seconds; } catch (e4) {}
        }
        if (typeof inSec !== 'number' || inSec < 0 || typeof outSec !== 'number' || outSec <= inSec) {
            return "ERR:序列未设置有效入出点（in=" + inSec + ", out=" + outSec + "），请先在时间轴按 I / O 设置";
        }
        return "OK:" + JSON.stringify({
            inSec: inSec,
            outSec: outSec,
            durationSec: outSec - inSec,
            seqName: seq.name
        });
    } catch (e) { return "ERR:" + e.toString(); }
}

function meGetSelectedClipInfo() {
    try {
        var seq = app.project.activeSequence;
        if (!seq) return "ERR:没有激活的序列";
        var sel = seq.getSelection();
        if (!sel || sel.length === 0) return "ERR:当前序列没有选中的片段，请先在时间轴选中片段";

        // 视频轨片段起点 ticks 集合（仅用于统计「有几个选中块在视频轨」）
        var vidTicks = {};
        var vt, vk, vc;
        for (vt = 0; vt < seq.videoTracks.numTracks; vt++) {
            var tr = seq.videoTracks[vt];
            for (vk = 0; vk < tr.clips.numItems; vk++) {
                vc = tr.clips[vk];
                try { vidTicks[String(vc.start.ticks)] = 1; } catch (e) {}
            }
        }

        var startSec = -1, endSec = -1, n = 0, onVid = 0, seen = [];
        for (var i = 0; i < sel.length; i++) {
            var it = sel[i];
            var st = 0, du = 0;
            try { st = it.start.seconds; } catch (e4) { continue; }
            try { du = it.outPoint.seconds - it.inPoint.seconds; } catch (e5) { du = 0; }
            if (du <= 0) continue;
            var en = st + du;
            if (startSec < 0 || st < startSec) startSec = st;
            if (endSec < 0 || en > endSec) endSec = en;
            n++;
            try {
                var tk = String(it.start.ticks);
                if (vidTicks[tk] === 1) onVid++;
            } catch (e6) {}
            if (seen.length < 6) {
                var tp = '', mt = '';
                try { tp = String(it.type || ''); } catch (e7) {}
                try { mt = String(it.mediaType || ''); } catch (e8) {}
                seen.push(tp + '/' + mt);
            }
        }
        if (n === 0) {
            return "ERR:选中项读不到有效时长（实测类型值：" + (seen.join(', ') || '无') + "）";
        }
        if (endSec <= startSec) return "ERR:片段时长无效";
        return "OK:" + JSON.stringify({
            seqName: seq.name,
            startSec: Math.round(startSec * 1000) / 1000,
            endSec: Math.round(endSec * 1000) / 1000,
            durationSec: Math.round((endSec - startSec) * 1000) / 1000,
            clipCount: n,
            onVideoTracks: onVid,
            types: seen
        });
    } catch (e) { return "ERR:" + e.toString(); }
}

// 导出指定区间：把入出点设为 [startSec, endSec] → 导出 → 还原原入出点
// 从全局变量 meRangePayload 读 { seqName, startSec, endSec, outPath, presetPath }
function meExportRangeStr() {
    try {
        var pl = meRangePayload;
        if (!pl || !pl.outPath || !pl.presetPath) return "ERR:缺少导出参数";
        var seq = app.project.activeSequence;
        if (!seq) return "ERR:没有激活的序列";
        // 序列名不一致时先激活（容错去空白/大小写）
        if (pl.seqName && seq.name !== pl.seqName) {
            var act = meActivateSequence(pl.seqName);
            if (act.indexOf('OK:') !== 0) return "ERR:激活序列失败：" + act;
            seq = app.project.activeSequence;
        }
        var ticksPerSec = 254016000000;
        var inTicks = String(Math.round((pl.startSec || 0) * ticksPerSec));
        var outTicks = String(Math.round((pl.endSec || 0) * ticksPerSec));

        // 备份原入出点（-1 = 原本未设置）
        var oldIn = -1, oldOut = -1;
        try { oldIn = seq.getInPoint(); } catch (e) { oldIn = -1; }
        if (typeof oldIn !== 'number') oldIn = -1;
        try { oldOut = seq.getOutPoint(); } catch (e) { oldOut = -1; }
        if (typeof oldOut !== 'number') oldOut = -1;

        // 设入出点（PR 需要 ticks 字符串）
        var okSet = true;
        try {
            if (!seq.setInPoint) okSet = false;
            else seq.setInPoint(inTicks);
            if (!seq.setOutPoint) okSet = false;
            else seq.setOutPoint(outTicks);
        } catch (e4) { okSet = false; }
        if (!okSet) {
            return "ERR:NOSETINOUT:当前 PR 版本的 setInPoint/setOutPoint 不可用，请先在时间轴上按 I/O 手动设好入出点，再用「整集」方式导出";
        }

        var output = new File(pl.outPath);
        var preset = new File(pl.presetPath);
        if (!preset.exists) return "ERR:导出预设不存在：" + pl.presetPath;
        // exportType: 1 = 入点到出点
        var ok = seq.exportAsMediaDirect(output.fsName, preset.fsName, 1);

        // 还原入出点（不管导出成败）
        try {
            if (oldIn >= 0) seq.setInPoint(String(Math.round(oldIn * ticksPerSec)));
            else if (seq.clearInPoint) seq.clearInPoint();
        } catch (e5) {}
        try {
            if (oldOut >= 0) seq.setOutPoint(String(Math.round(oldOut * ticksPerSec)));
            else if (seq.clearOutPoint) seq.clearOutPoint();
        } catch (e6) {}

        if (!ok) return "ERR:exportAsMediaDirect 返回失败（入点 " + pl.startSec + "s / 出点 " + pl.endSec + "s）";
        return "OK:" + output.fsName;
    } catch (e) { return "ERR:" + e.toString(); }
}


// 获取活动序列的时长（秒）与帧尺寸，供交付清单使用
function meSeqInfo(guardJson) {
    try {
        var s = guardJson ? meDeliverySequence(JSON.parse(guardJson)) : app.project.activeSequence;
        if (!s) return "ERR:没有活动序列";
        var dur = 0, w = 0, h = 0;
        try { w = s.frameSizeHorizontal; } catch (_) {}
        try { h = s.frameSizeVertical; } catch (_) {}
        try {
            var ticksPerSec = 254016000000;
            var endTicks = parseFloat(s.end);
            // 序列结束位置相对起点，zeroPoint 仅决定时间码的显示。
            if (isFinite(endTicks) && endTicks>=0) dur = endTicks / ticksPerSec;
        } catch (_) {}
        return "OK:" + JSON.stringify({ durationSec: Math.round(dur * 100) / 100, width: w, height: h });
    } catch (e) { return "ERR:" + e; }
}

// 获取当前 PR 工程对应“项目根目录”（超分结果落位）
// 逻辑：工程文件通常位于 <项目根>/工程文件/xxx.prproj；
// 若工程目录的父目录含 01原素材/剧本 等项目特征目录，返回父目录（项目根），否则返回工程目录本身。
function meProjectDir() {
    try {
        var p = app.project;
        if (!p) return "ERR:无打开工程";
        var dir = "";
        try { dir = p.path; } catch (e) {}
        if (!dir) {
            try { if (p.document && p.document.path) dir = p.document.path; } catch (e) {}
        }
        if (!dir) return "OK:";
        // 防御：若 path 返回的是工程文件全路径（含 .prproj），取其所在目录
        if (/\.prproj$/i.test(dir)) {
            var psep = -1, pi;
            for (pi = dir.length - 1; pi >= 0; pi--) {
                if (dir.charAt(pi) === "/" || dir.charAt(pi) === "\\") { psep = pi; break; }
            }
            if (psep > 0) dir = dir.slice(0, psep);
        }
        // 工程文件通常在 <项目根>/工程文件 下；父目录含项目特征目录则视为项目根
        try {
            var sep = -1, i;
            for (i = dir.length - 1; i >= 0; i--) {
                if (dir.charAt(i) === "/" || dir.charAt(i) === "\\") { sep = i; break; }
            }
            if (sep > 0) {
                var up = dir.slice(0, sep);
                var fso = new Folder(up);
                if (fso.exists) {
                    var entries = fso.getFiles();
                    var hasSig = false;
                    for (i = 0; i < entries.length; i++) {
                        var nm = entries[i].name;
                        if (nm.indexOf("01原素材") >= 0 || nm.indexOf("剧本") >= 0 || nm.indexOf("工程文件") >= 0) { hasSig = true; break; }
                    }
                    if (hasSig) return "OK:" + up;
                }
            }
        } catch (e) {}
        return "OK:" + dir;
    } catch (e) { return "ERR:" + e; }
}

// 获取当前工程信息（供导入前确认目标工程，避免多工程误导入）
function meProjectInfo() {
    try {
        var p = app.project;
        if (!p) return JSON.stringify({ error: '无打开工程' });
        var name = '', dir = '', saved = false, seqName = '';
        try { name = p.name; } catch (e) {}
        try { dir = p.path; } catch (e) {}
        try { saved = p.saved; } catch (e) {}
        try { if (app.project.activeSequence) seqName = app.project.activeSequence.name; } catch (e) {}
        // path / root 供超分队列锁定「提交时的工程」：下载时据此判断要不要导入素材箱
        var root = '';
        try { var pd = meProjectDir(); if (pd && pd.indexOf("OK:") === 0) root = pd.slice(3); } catch (e) {}
        return JSON.stringify({ name: name, dir: dir, path: dir, root: root, saved: !!saved, seq: seqName });
    } catch (e) { return JSON.stringify({ error: e.toString() }); }
}

// 递归导入文件夹（保留目录层级结构到 targetBin）
// 入参：folderPath(绝对路径), binName(目标素材箱名)，通过全局 meImportPayload 传路径
function meImportFolderTreeStr() {
    try {
        var pl = meImportPayload;
        if (!pl || !pl.folderPath || !pl.binName) return JSON.stringify({ error: '缺参数' });
        var root = app.project.rootItem;
        var srcDir = new Folder(pl.folderPath);
        if (!srcDir.exists) return JSON.stringify({ error: '源目录不存在: ' + pl.folderPath });
        // 建目标 bin
        var bin = null;
        for (var bi = 0; bi < root.children.numItems; bi++) {
            var cc = root.children[bi];
            try { if (cc.name === pl.binName) { bin = cc; break; } } catch (e) {}
        }
        if (!bin) { try { bin = root.createBin(pl.binName); } catch (e) { return JSON.stringify({ error: '创建素材箱失败: ' + e }); } }

        var imported = [];
        var failed = [];
        var stats = { files: 0, ok: 0, fail: 0 };

        // 递归：目标 bin 下建同名子目录层级
        function importDir(srcF, dstBin) {
            var entries = srcF.getFiles();
            for (var i = 0; i < entries.length; i++) {
                var ent = entries[i];
                if (ent instanceof Folder) {
                    // 子文件夹：在 dstBin 下建同名 bin（若没有），递归
                    var sub = null;
                    for (var sbi = 0; sbi < dstBin.children.numItems; sbi++) {
                        var sc = dstBin.children[sbi];
                        try { if (sc.name === ent.name) { sub = sc; break; } } catch (e) {}
                    }
                    if (!sub) { try { sub = dstBin.createBin(ent.name); } catch (e) { sub = null; } }
                    if (sub) importDir(ent, sub);
                } else if (ent instanceof File) {
                    var f = new File(ent.fsName);
                    stats.files++;
                    try {
                        var ok = app.project.importFiles([f.fsName], true, dstBin, false);
                        if (ok) { stats.ok++; imported.push(ent.name); }
                        else { stats.fail++; failed.push(ent.name + '(导入失败)'); }
                    } catch (e) { stats.fail++; failed.push(ent.name + '(异常:' + e + ')'); }
                }
            }
        }
        importDir(srcDir, bin);
        return JSON.stringify({ ok: true, bin: pl.binName, imported: imported, failed: failed, stats: stats });
    } catch (e) { return JSON.stringify({ error: '导入异常: ' + e }); }
}

// 单个/多个文件导入目标 bin（带逐文件进度回报到 stderr 不可行，ExtendScript 无流；
// 改为前端分批调用：每次导入一批，进度由前端控制）

// 按前端算好的目录树 plan 导入（目录名/文件路径由 JS 端 UTF-8 提供，绕开 ExtendScript 中文目录读取编码坑）
// plan: { binName, groups: [ { relPath: [dir1, dir2...], files: [abs路径...] }, ... ] }
function meImportTreePlanStr() {
    try {
        var pl = meImportPayload;
        if (!pl || !pl.binName || !pl.groups) return JSON.stringify({ error: '缺参数' });
        var root = app.project.rootItem;
        var bin = null;
        for (var bi = 0; bi < root.children.numItems; bi++) {
            var cc = root.children[bi];
            try { if (cc.name === pl.binName) { bin = cc; break; } } catch (e) {}
        }
        if (!bin) { try { bin = root.createBin(pl.binName); } catch (e) { return JSON.stringify({ error: '创建素材箱失败: ' + e }); } }

        var stats = { files: 0, ok: 0, fail: 0 };
        var failed = [];

        function findOrCreateBin(parentBin, name) {
            var target = null;
            for (var i = 0; i < parentBin.children.numItems; i++) {
                var c = parentBin.children[i];
                try { if (c.name === name) { target = c; break; } } catch (e) {}
            }
            if (!target) { try { target = parentBin.createBin(name); } catch (e) { target = null; } }
            return target;
        }

        for (var gi = 0; gi < pl.groups.length; gi++) {
            var g = pl.groups[gi];
            var cur = bin;
            // 沿 relPath 建/找 bin 层级
            var rel = g.relPath || [];
            var okPath = true;
            for (var rj = 0; rj < rel.length; rj++) {
                var sub = findOrCreateBin(cur, rel[rj]);
                if (!sub) { okPath = false; break; }
                cur = sub;
            }
            if (!okPath) continue;
            // 导入该层文件
            var files = g.files || [];
            for (var fj = 0; fj < files.length; fj++) {
                var fp = files[fj];
                var fobj = new File(fp);
                stats.files++;
                if (!fobj.exists) { stats.fail++; failed.push(fp + '(不存在)'); continue; }
                try {
                    var ok = app.project.importFiles([fobj.fsName], true, cur, false);
                    if (ok) stats.ok++; else { stats.fail++; failed.push(fobj.name + '(失败)'); }
                } catch (e) { stats.fail++; failed.push(fobj.name + '(异常:' + e + ')'); }
            }
        }
        return JSON.stringify({ ok: true, bin: pl.binName, stats: stats, failed: failed });
    } catch (e) { return JSON.stringify({ error: '导入异常: ' + e }); }
}

// ==================== 短剧扒歌：把已下载的剧集导入 PR 素材库 ====================
// 前端先赋值 bgmImportPayload = ["路径1","路径2"]，再调 bgmImportToBinStr("剧名")
function bgmImportToBinStr(binName) {
    try {
        var files = bgmImportPayload || [];
        if (!files || !files.length) return JSON.stringify({ error: '没有要导入的文件' });
        var name = binName || '短剧';
        var root = app.project.rootItem;
        var bin = null;
        for (var i = 0; i < root.children.numItems; i++) {
            var c = root.children[i];
            try { if (c.name === name) { bin = c; break; } } catch (e) {}
        }
        if (!bin) {
            try { bin = root.createBin(name); } catch (e) { return JSON.stringify({ error: '创建素材箱失败: ' + e }); }
        }
        var count = 0, failed = [];
        for (var j = 0; j < files.length; j++) {
            var f = new File(files[j]);
            if (!f.exists) { failed.push(f.name + '(不存在)'); continue; }
            try {
                var ok = app.project.importFiles([f.fsName], true, bin, false);
                if (ok) count++; else failed.push(f.name);
            } catch (e) { failed.push(f.name + '(' + e + ')'); }
        }
        return JSON.stringify({ ok: true, count: count, failed: failed });
    } catch (e) { return JSON.stringify({ error: '导入异常: ' + e }); }
}

function meImportFilesToBinStr() {
    try {
        var pl = meImportPayload;
        if (!pl || !pl.files || !pl.binName) return JSON.stringify({ error: '缺参数' });
        var root = app.project.rootItem;
        var bin = null;
        for (var i = 0; i < root.children.numItems; i++) {
            var c = root.children[i];
            try { if (c.name === pl.binName) { bin = c; break; } } catch (e) {}
        }
        if (!bin) { try { bin = root.createBin(pl.binName); } catch (e) { return JSON.stringify({ error: '创建素材箱失败: ' + e }); } }
        var imported = [], failed = [];
        for (var j = 0; j < pl.files.length; j++) {
            var f = new File(pl.files[j]);
            if (!f.exists) { failed.push(pl.files[j] + '(不存在)'); continue; }
            try {
                var ok = app.project.importFiles([f.fsName], true, bin, false);
                if (ok) imported.push(f.name); else failed.push(f.name + '(失败)');
            } catch (e) { failed.push(f.name + '(异常:' + e + ')'); }
        }
        return JSON.stringify({ ok: true, bin: pl.binName, imported: imported, failed: failed });
    } catch (e) { return JSON.stringify({ error: '导入异常: ' + e }); }
}

// ==================== 调色 XML：导出当前序列为 FCP XML ====================
// 供「调色 XML 清理」工具调用：导出后由面板在 Node 端清理轨道。
// 实测签名：Sequence.exportAsFinalCutProXML(outputPath) → boolean

// 列出序列（带轨道概况），供面板选择要处理哪条序列
function fcListSequences() {
    try {
        var out = [];
        for (var i = 0; i < app.project.sequences.numSequences; i++) {
            var sq = app.project.sequences[i];
            var v = 0, a = 0;
            try { v = sq.videoTracks.numTracks; } catch (e) {}
            try { a = sq.audioTracks.numTracks; } catch (e) {}
            var isActive = false;
            try { isActive = (app.project.activeSequence && app.project.activeSequence.name === sq.name); } catch (e) {}
            out.push({ name: sq.name, videoTracks: v, audioTracks: a, active: isActive });
        }
        return "OK:" + JSON.stringify({ sequences: out });
    } catch (e) { return "ERR:" + e; }
}

// 导出指定序列为 FCP XML
// 参数：seqName（空=当前序列）、outPath（.xml 输出路径）
function fcExportXML(seqName, outPath) {
    try {
        var seq = app.project.activeSequence;
        if (seqName) {
            var act = meActivateSequence(seqName);
            if (act.indexOf('OK:') !== 0) return "ERR:激活序列失败：" + act;
            seq = app.project.activeSequence;
        }
        if (!seq) return "ERR:没有活动序列";
        if (!outPath) return "ERR:缺少输出路径";

        // 确保输出目录存在
        var outf = new File(outPath);
        var parent = outf.parent;
        if (parent && !parent.exists) {
            try { parent.create(); } catch (e) { return "ERR:无法创建输出目录 " + parent.fsName; }
        }
        // 已存在先删（PR 覆盖行为不一致，先删最稳）
        if (outf.exists) { try { outf.remove(); } catch (e) {} }

        var ok = false;
        try { ok = seq.exportAsFinalCutProXML(outf.fsName); } catch (e) {
            return "ERR:导出异常 " + e.toString();
        }
        if (!ok) return "ERR:exportAsFinalCutProXML 返回失败";
        if (!outf.exists) return "ERR:导出返回成功但文件未生成";
        return "OK:" + JSON.stringify({ path: outf.fsName, seqName: seq.name });
    } catch (e) { return "ERR:" + e; }
}

// 批量导出专用：导出 XML 并自动关掉 PR 的「转换报告」对话框。
// 为什么要这样：exportAsFinalCutProXML 成功后 PR 会弹一个转换报告，
// 必须点确定才继续。批量导出时会卡在每一个上，等于要人守着点。
// JSX 层没有 API 能禁用该弹窗，只能导出后立刻发一个回车把它确认掉。
function fcExportXMLQuiet(seqName, outPath, waitMs) {
    var r = fcExportXML(seqName, outPath);
    if (r.indexOf('OK:') !== 0) return r;

    // 用 SendKeys 发回车确认「转换报告」；失败不影响导出结果
    try {
        var vb = new File(Folder.temp.fsName + "/vh_enter.vbs");
        if (!vb.exists) {
            vb.open('w');
            vb.write('WScript.Sleep ' + (waitMs || 600) + '\r\n' +
                     'Set s = CreateObject("WScript.Shell")\r\n' +
                     's.SendKeys "{ENTER}"\r\n');
            vb.close();
        }
        vb.execute();
    } catch (e) {
        // 拿不到就拉倒，用户手动点也不影响文件已生成
    }
    return r;
}

// 取当前工程目录（导出 XML 的默认落点）
function fcProjectDir() {
    try {
        var d = meProjectDir();
        if (d && d.indexOf('OK:') === 0) return d;
        return "OK:";
    } catch (e) { return "ERR:" + e; }
}

// ===== 备用方案：新建目标格式序列 + 把当前序列整体嵌进去 =====
// 背景：Sequence.setSettings() 在部分 PR 版本上拒绝改帧率/帧尺寸（Illegal Parameter type）。
// 官方另一条路是 Project.createNewSequence(name, presetPath)：用序列预设直接建出
// 1080×1920 / 25fps 的序列，再把原序列作为嵌套放进去 —— 内容、效果、转场全部保留，
// 只是多一层嵌套。预设以 PR 自带的「HD 1080p 25 fps.sqpreset」为模板，只改帧尺寸。

function tlPresetTemplates() {
    var list = [];
    var base = 'C:\\Program Files\\Adobe\\';
    var vers = ['Adobe Premiere Pro 2026', 'Adobe Premiere Pro 2025', 'Adobe Premiere Pro 2024',
                'Adobe Premiere Pro 2023', 'Adobe Premiere Pro 2022', 'Adobe Premiere Pro 2021'];
    for (var i = 0; i < vers.length; i++) {
        list.push(base + vers[i] + '\\Settings\\SequencePresets\\HD 1080p\\HD 1080p 25 fps.sqpreset');
        list.push(base + vers[i] + '\\Settings\\SequencePresets\\Legacy\\ARRI\\1080p\\ARRI 1080p 25fps.sqpreset');
    }
    return list;
}

function tlPluginRoot() {
    try {
        var p = String($.fileName || '');
        var f = new File(p);
        var jsxDir = f.parent;                 // .../com.vh.atelier/jsx
        var root = jsxDir.parent;              // .../com.vh.atelier
        return root ? root.fsName : '';
    } catch (e) { return ''; }
}

// 生成或复用目标格式的序列预设，NTSC 帧率使用精确分数。
function tlExactRate(fps) {
    return fps === 23.976 || fps === 29.97 || fps === 59.94 ? Math.round(fps) * 1000 / 1001 : fps;
}
function tlMakeVertPreset() {
    try {
        var root = tlPluginRoot();
        if (!root) return '';
        var outDir = new Folder(root + '/collect/seqpresets');
        if (!outDir.exists) outDir.create();
        var fmt = tlSeqFmtPayload || {width:1080,height:1920,fps:25};
        var w=Number(fmt.width), h=Number(fmt.height), fps=Number(fmt.fps);
        if (!(w>=16 && w<=16384 && h>=16 && h<=16384 && fps>=1 && fps<=120)) return '';
        var outPath = outDir.fsName + '/vh-format-' + w + 'x' + h + '-' + fps + '.sqpreset';
        var outFile = new File(outPath);
        if (outFile.exists && outFile.length > 1000) return outPath;   // 复用

        var tpl = '';
        var cands = tlPresetTemplates();
        for (var i = 0; i < cands.length; i++) {
            var f = new File(cands[i]);
            if (f.exists) { tpl = cands[i]; break; }
        }
        if (!tpl) return '';

        var src = new File(tpl);
        src.encoding = 'UTF-8';
        if (!src.open('r')) return '';
        var text = src.read();
        src.close();

        text = text.replace(/<VideoFrameSize>[^<]*<\/VideoFrameSize>/,
                            '<VideoFrameSize>0,0,'+w+','+h+'</VideoFrameSize>');
        text = text.replace(/<PreviewVideoFrameSize>[^<]*<\/PreviewVideoFrameSize>/,
                            '<PreviewVideoFrameSize>0,0,'+w+','+h+'</PreviewVideoFrameSize>');
        if (!/<VideoFrameRate>\d+<\/VideoFrameRate>/.test(text)) return '';
        text = text.replace(/<VideoFrameRate>\d+<\/VideoFrameRate>/,
            '<VideoFrameRate>' + Math.round(254016000000 / tlExactRate(fps)) + '</VideoFrameRate>');

        var dst = new File(outPath);
        dst.encoding = 'UTF-8';
        if (!dst.open('w')) return '';
        dst.write(text);
        dst.close();
        return outPath;
    } catch (e) { return ''; }
}

function tlFindSeqItem(node, name) {
    try {
        var kids = node.children;
        if (!kids) return null;
        for (var i = 0; i < kids.numItems; i++) {
            var it = kids[i];
            try {
                // 4 = SEQUENCE；有些版本 type 读不到，再按「名字相同且没有子项（不是素材箱）」兜底
                var isSeq = (it.type === 4);
                if (!isSeq) {
                    try { isSeq = (it.name === name) && (!it.children || it.children.numItems === 0); } catch (e2) {}
                }
                if (isSeq && String(it.name) === String(name)) return it;
            } catch (e) {}
            try {
                if (it.children && it.children.numItems) {
                    var r = tlFindSeqItem(it, name);
                    if (r) return r;
                }
            } catch (e2) {}
        }
    } catch (e3) {}
    return null;
}

function tlRebuildToFormatStr() {
    var logs = [];
    try {
        var src = app.project.activeSequence;
        if (!src) return "ERR:没有活动序列";

        var preset = tlMakeVertPreset();
        if (!preset) return "ERR:找不到 PR 自带的序列预设模板（HD 1080p 25 fps.sqpreset）";
        logs.push('预设：' + preset);

        var stamp = String(new Date().getTime()).slice(-4);
        var newName = String(src.name || 'Sequence') + '_' + (tlSeqFmtPayload ? tlSeqFmtPayload.fps : 25) + 'fps_' + stamp;

        var seq = app.project.createNewSequence(newName, preset);
        if (!seq) return "ERR:createNewSequence 失败（预设可能不被接受）";
        logs.push('已建序列：' + newName);

        // 把原序列作为嵌套放进新序列 V1 起点
        var item = tlFindSeqItem(app.project.rootItem, src.name);
        if (item && seq.videoTracks.numTracks > 0) {
            var t0 = new Time();
            t0.seconds = 0;
            try {
                seq.videoTracks[0].insertClip(item, t0);
                logs.push('已把原序列嵌套进 V1');
            } catch (eI) {
                logs.push('嵌套失败：' + eI);
            }
        } else {
            logs.push('没找到原序列的素材箱条目，未嵌套（新序列为空）');
        }

        try { app.project.openSequence(seq.sequenceID); logs.push('已切换到新序列'); } catch (eO) { logs.push('切换失败：' + eO); }

        var fmt = tlFmtOf(seq.getSettings());
        return "OK:" + JSON.stringify({
            name: newName, seqId: seq.sequenceID, fmt: fmt, logs: logs,
            srcFmt: tlFmtOf((app.project.sequences[0] && src) ? src.getSettings() : null)
        });
    } catch (e) {
        return "ERR:" + e.toString() + ' ｜ ' + logs.join('；');
    }
}

// ===== 序列格式（帧尺寸 / 帧率）=====
// 官方没有单独的「设置序列尺寸」方法，但 Sequence.getSettings() 返回的结构里有
// videoFrameWidth / videoFrameHeight / videoFrameRate，setSettings() 可回写。
// 两个坑：
//  1) getSettings() 返回的是宿主对象，直接赋值会抛 "Cannot set property videoFrameWidth"，
//     必须先拷成普通对象；
//  2) 回写是否真的生效随 PR 版本不同，所以每次都用 getSettings() 回读校验，不假装成功。
function tlFmtOf(s) {
    var out = {};
    if (!s) return out;
    try { out.width = Number(s.videoFrameWidth); } catch (e) {}
    try { out.height = Number(s.videoFrameHeight); } catch (e) {}
    try {
        var t = s.videoFrameRate;
        if (t && typeof t.seconds === 'number' && t.seconds > 0) {
            out.fps = Math.round((1 / t.seconds) * 1000) / 1000;
        }
    } catch (e) {}
    try { out.par = String(s.videoPixelAspectRatio || ''); } catch (e) {}
    try { out.field = Number(s.videoFieldType); } catch (e) {}
    return out;
}

function tlSeqFormatStr() {
    try {
        var seq = app.project.activeSequence;
        if (!seq) return "ERR:没有活动序列";
        return "OK:" + JSON.stringify({ name: String(seq.name || ''), fmt: tlFmtOf(seq.getSettings()) });
    } catch (e) { return "ERR:" + e.toString(); }
}

var tlSeqFmtPayload = null;   // { width, height, fps }

function tlSetSeqFormatStr() {
    try {
        var seq = app.project.activeSequence;
        if (!seq) return "ERR:没有活动序列";
        var p = tlSeqFmtPayload || { width: 1080, height: 1920, fps: 25 };
        var W = Number(p.width) || 1080, H = Number(p.height) || 1920, FPS = tlExactRate(Number(p.fps) || 25);
        var beforeFmt = tlFmtOf(seq.getSettings());
        var attempts = [];

        function snap() {
            try { return tlFmtOf(seq.getSettings()); } catch (e) { return {}; }
        }
        function sizeOk(f) { return Number(f.width) === W && Number(f.height) === H; }
        function rateOk(f) { return !f.fps || Math.abs(Number(f.fps) - FPS) < 0.02; }
        function done(f) { return sizeOk(f) && rateOk(f); }

        function frameTime() {
            var t = null;
            try { t = new Time(); t.seconds = 1 / FPS; } catch (e) {}
            if (!t) {
                try { t = seq.getPlayerPosition(); t.setSecondsAsFraction(FPS % 1 ? 1001 : 1, Math.round(FPS * (FPS % 1 ? 1001 : 1))); } catch (e2) {}
            }
            return t;
        }

        function copy(mode) {
            var out = {};
            var src = seq.getSettings();
            var keys = (mode === 'full')
                ? ['audioChannelCount', 'audioChannelType', 'audioDisplayFormat', 'audioSampleRate',
                   'autoToneMapEnabled', 'compositeLinearColor', 'editingMode', 'maximumBitDepth',
                   'maximumRenderQuality', 'previewCodec', 'previewFrameWidth', 'previewFrameHeight',
                   'previewFileFormat', 'videoDisplayFormat', 'videoFieldType', 'videoFrameHeight',
                   'videoFrameWidth', 'videoFrameRate', 'videoPixelAspectRatio', 'vrProjection']
                : ['videoFrameWidth', 'videoFrameHeight', 'videoFrameRate', 'videoPixelAspectRatio',
                   'videoFieldType', 'editingMode', 'audioChannelCount', 'audioChannelType',
                   'audioSampleRate', 'audioDisplayFormat', 'videoDisplayFormat'];
            if (mode === 'full') {
                for (var k0 in src) {
                    var v0 = null;
                    try { v0 = src[k0]; } catch (e0) { continue; }
                    // 只拷可转换的原始值，函数/宿主对象会被 setSettings 判成 Illegal Parameter type
                    var ty = typeof v0;
                    if (ty === 'number' || ty === 'string' || ty === 'boolean') out[k0] = v0;
                }
            }
            for (var i = 0; i < keys.length; i++) {
                var v = null;
                try { v = src[keys[i]]; } catch (e1) { continue; }
                var t2 = typeof v;
                if (t2 === 'number' || t2 === 'string' || t2 === 'boolean') out[keys[i]] = v;
            }
            return out;
        }

        // 帧率的三种写法：秒/帧（Adobe 论坛里能跑的那个）、Time 对象、fps 数值
        function setRate(obj, kind) {
            try {
                if (kind === 'sec') { obj.videoFrameRate = 1 / FPS; return ''; }
                if (kind === 'fps') { obj.videoFrameRate = FPS; return ''; }
                if (kind === 'time') {
                    var t = frameTime();
                    if (!t) return '拿不到 Time';
                    obj.videoFrameRate = t;
                    return '';
                }
            } catch (e) { return String(e); }
            return '';
        }

        var plans = [
            { name: 'A1 原对象·帧率=秒/帧', base: 'native', rate: 'sec' },
            { name: 'A2 原对象·帧率=Time', base: 'native', rate: 'time' },
            { name: 'B1 全字段副本·帧率=秒/帧', base: 'full', rate: 'sec' },
            { name: 'C1 最小字段·帧率=秒/帧', base: 'min', rate: 'sec' },
            { name: 'C2 最小字段·帧率=Time', base: 'min', rate: 'time' },
            { name: 'C3 最小字段·帧率=fps', base: 'min', rate: 'fps' },
            { name: 'D 只改尺寸', base: 'min', rate: 'none' }
        ];

        for (var pi = 0; pi < plans.length; pi++) {
            var plan = plans[pi];
            var errs = [];
            try {
                var obj = (plan.base === 'native') ? seq.getSettings() : copy(plan.base);
                try { obj.videoFrameWidth = W; } catch (eW) { errs.push('宽:' + eW); }
                try { obj.videoFrameHeight = H; } catch (eH) { errs.push('高:' + eH); }
                if (plan.rate !== 'none') {
                    var rErr = setRate(obj, plan.rate);
                    if (rErr) errs.push('帧率:' + rErr);
                }
                var setErr = '';
                if (!errs.length) {
                    try { seq.setSettings(obj); } catch (eS) { setErr = String(eS); }
                }
                var f = snap();
                attempts.push({
                    name: plan.name,
                    width: f.width, height: f.height, fps: f.fps,
                    sizeOk: sizeOk(f), rateOk: rateOk(f),
                    err: errs.join(' ') || setErr
                });
                if (done(f)) {
                    return "OK:" + JSON.stringify({
                        matched: true, before: beforeFmt, after: f,
                        want: { width: W, height: H, fps: FPS },
                        sizeOk: true, rateOk: true, attempts: attempts
                    });
                }
            } catch (ePlan) {
                attempts.push({ name: plan.name, err: '异常:' + ePlan });
            }
        }

        var fEnd = snap();
        return "OK:" + JSON.stringify({
            matched: false, before: beforeFmt, after: fEnd,
            want: { width: W, height: H, fps: FPS },
            sizeOk: sizeOk(fEnd), rateOk: rateOk(fEnd), attempts: attempts
        });
    } catch (e) { return "ERR:" + e.toString(); }
}


// ==================== 时间线工具条（QE 版） ====================
// 统一返回 "OK:{json}" / "ERR:消息"。
//
// 说明：部分能力官方 ExtendScript 不提供（删除效果、按轨道精确定位等），必须走 QE DOM。
// QE 是 Adobe 内部用于自动化测试的接口（app.enableQE() 后可用），未公开、不保证兼容性，
// PR 版本更新后有失效风险 —— 已在每个用到 QE 的地方单独 try 包裹，失败会明确报错而不是静默。
//
// 与前一版的关键差别：
//   · 删效果：改用 QE 的 getComponentAt(j) + remove()（官方 Component 没有 remove 方法）
//   · 删关键帧：改用 removeKeyRange(起, 止) 一次清空（比逐个 removeKey 可靠），
//               并 setTimeVarying(false) 关秒表；setValue(..., 1) 强制刷新 UI
//   · 位置互换：先挪到临时/空轨再换，避免两片段互相覆盖；处理长度不同与中间隔片段
//   · 解除嵌套：按子序列片段的源时间/裁剪/变速搬回，再还原效果与入出点

var TL_TICKS_PER_SEC = 254016000000;

function tlSeq() {
    try { return app.project.activeSequence; } catch (e) { return null; }
}
function tlR2(n) { return Math.round(Number(n) * 1000) / 1000; }

// 开启 QE（已开启时再调也无害）。返回 qe 对象或 null。
function tlQE() {
    try {
        app.enableQE();
        if (typeof qe !== 'undefined' && qe && qe.project) return qe;
    } catch (e) {}
    return null;
}

// 取选中片段（数组）
function tlSelClips() {
    var seq = tlSeq();
    if (!seq) return [];
    var sel = null;
    try { sel = seq.getSelection(); } catch (e) { return []; }
    if (!sel) return [];
    if (sel.length === undefined) return [sel];
    var arr = [];
    for (var i = 0; i < sel.length; i++) arr.push(sel[i]);
    return arr;
}

// 反查片段所在轨道与轨道号（必要：QE 按轨道号定位）
function tlLocate(seq, clip) {
    var i, j, t, c, key;
    try { key = String(clip.start.ticks) + '|' + String(clip.name); } catch (e) { return null; }
    function hit(c2) {
        try { return (String(c2.start.ticks) + '|' + String(c2.name)) === key; } catch (e) { return false; }
    }
    for (i = 0; i < seq.videoTracks.numTracks; i++) {
        t = seq.videoTracks[i];
        for (j = 0; j < t.clips.numItems; j++) {
            if (hit(t.clips[j])) return { track: t, type: 'video', ti: i, clip: t.clips[j] };
        }
    }
    for (i = 0; i < seq.audioTracks.numTracks; i++) {
        t = seq.audioTracks[i];
        for (j = 0; j < t.clips.numItems; j++) {
            if (hit(t.clips[j])) return { track: t, type: 'audio', ti: i, clip: t.clips[j] };
        }
    }
    return null;
}

// 用秒数构造 Time 对象（QE 的 razor / 官方 setValue 都要 Time）
function tlTime(seconds) {
    try {
        var t = new Time();
        t.seconds = Number(seconds);
        return t;
    } catch (e) { return null; }
}

// 片段的起止（秒）
function tlClipRange(clip) {
    try {
        var st = clip.start.seconds;
        var en = st + (clip.outPoint.seconds - clip.inPoint.seconds);
        return { start: st, end: en, dur: en - st };
    } catch (e) { return null; }
}

// ---- 工作区 ----
function tlWorkspaces() {
    try {
        var ws = app.getWorkspaces();
        if (!ws) return "ERR:取不到工作区列表";
        var arr = [];
        for (var i = 0; i < ws.length; i++) arr.push(String(ws[i]));
        return "OK:" + JSON.stringify({ list: arr });
    } catch (e) { return "ERR:" + e.toString(); }
}
function tlSetWorkspace(name) {
    try {
        var n = String(name == null ? "" : name);
        if (!n) return "ERR:缺工作区名";
        var ok = app.setWorkspace(n);
        if (!ok) return "ERR:切换失败，工作区「" + n + "」可能不存在";
        return "OK:" + JSON.stringify({ workspace: n });
    } catch (e) { return "ERR:" + e.toString(); }
}

// ---- 删除全部关键帧（含关秒表 + 强制刷新 UI）----
// 路线（据 timeline-tools）：removeKeyRange 一次清空片段范围内的关键帧，
// 再 setTimeVarying(false) 关掉秒表，最后 setValue(当前值, 1) 让 PR 立即刷新界面。
function tlDeleteKeyframes() {
    try {
        var seq = tlSeq();
        if (!seq) return "ERR:没有激活的序列";
        var clips = tlSelClips();
        if (!clips.length) return "ERR:请先在时间轴选中至少一个片段";

        var nClip = 0, nRange = 0, nSwitchOff = 0, nFail = 0;
        for (var ci = 0; ci < clips.length; ci++) {
            var clip = clips[ci];
            var rg = tlClipRange(clip);
            if (!rg) continue;
            var comps = null;
            try { comps = clip.components; } catch (e) { continue; }
            if (!comps) continue;
            nClip++;

            var t0 = tlTime(rg.start);
            var t1 = tlTime(rg.end);
            if (!t0 || !t1) { nFail++; continue; }

            for (var k = 0; k < comps.numItems; k++) {
                var props = null;
                try { props = comps[k].properties; } catch (e2) { continue; }
                if (!props) continue;
                for (var p = 0; p < props.numItems; p++) {
                    var pr = props[p];
                    var sup = false;
                    try { sup = pr.areKeyframesSupported(); } catch (e3) { sup = false; }
                    if (!sup) continue;

                    // ① 一次性清空该片段范围内的关键帧
                    var varying = false;
                    try { varying = pr.isTimeVarying(); } catch (e4) {}
                    if (varying) {
                        try { pr.removeKeyRange(t0, t1); nRange++; } catch (e5) {
                            // 退路：逐个删
                            try {
                                var keys = pr.getKeys();
                                if (keys && keys.length !== undefined) {
                                    for (var q = keys.length - 1; q >= 0; q--) {
                                        try { pr.removeKey(q); nRange++; } catch (e6) { nFail++; }
                                    }
                                }
                            } catch (e7) { nFail++; }
                        }
                    }

                    // ② 关掉秒表（时间变化开关）
                    try { pr.setTimeVarying(false); nSwitchOff++; } catch (e8) { nFail++; }

                    // ③ 强制 PR 刷新界面（关键：否则要重新选中才能看到）
                    try {
                        var cur = null;
                        try { cur = pr.getValue(); } catch (e9) { cur = null; }
                        if (cur !== null && cur !== undefined) pr.setValue(cur, 1);
                    } catch (e10) {}
                }
            }
        }
        return "OK:" + JSON.stringify({ clips: nClip, keyframesCleared: nRange,
                                        watchOff: nSwitchOff, failed: nFail });
    } catch (e) { return "ERR:" + e.toString(); }
}

// ---- 入点 / 出点 ----
function tlSetIn() {
    try {
        var seq = tlSeq();
        if (!seq) return "ERR:没有激活的序列";
        var pos = seq.getPlayerPosition();
        seq.setInPoint(String(pos.ticks));
        return "OK:" + JSON.stringify({ inSec: tlR2(pos.seconds) });
    } catch (e) { return "ERR:" + e.toString(); }
}
function tlSetOut() {
    try {
        var seq = tlSeq();
        if (!seq) return "ERR:没有激活的序列";
        var pos = seq.getPlayerPosition();
        seq.setOutPoint(String(pos.ticks));
        return "OK:" + JSON.stringify({ outSec: tlR2(pos.seconds) });
    } catch (e) { return "ERR:" + e.toString(); }
}
function tlInOutFromSelection() {
    try {
        var seq = tlSeq();
        if (!seq) return "ERR:没有激活的序列";
        var clips = tlSelClips();
        if (!clips.length) return "ERR:请先选中片段";
        var s = -1, en = -1;
        for (var i = 0; i < clips.length; i++) {
            var rg = tlClipRange(clips[i]);
            if (!rg) continue;
            if (s < 0 || rg.start < s) s = rg.start;
            if (en < 0 || rg.end > en) en = rg.end;
        }
        if (!(en > s)) return "ERR:片段范围无效";
        seq.setInPoint(String(Math.round(s * TL_TICKS_PER_SEC)));
        seq.setOutPoint(String(Math.round(en * TL_TICKS_PER_SEC)));
        return "OK:" + JSON.stringify({ inSec: tlR2(s), outSec: tlR2(en), count: clips.length });
    } catch (e) { return "ERR:" + e.toString(); }
}

// ---- 状态 ----

// ── 工程另存多份：能力探测（先确认 API 是否可用）──
function tlProbeProject() {
  try {
    var out = { ok: true };
    // 1) 工程路径
    try {
      out.projectPath = String(app.project.path || '');
    } catch (e) { out.projectPath = 'ERR:' + e.message; }
    // 2) 工程名
    try {
      out.projectName = String(app.project.name || '');
    } catch (e) { out.projectName = 'ERR:' + e.message; }

    // 3) 序列名列表
    var names = [];
    try {
      var n = app.project.sequences.numSequences;
      for (var i = 0; i < n; i++) {
        names.push(String(app.project.sequences[i].name || ''));
      }
    } catch (e) { names = ['ERR:' + e.message]; }
    out.sequences = names;

    // 4) File 复制能力（用工程文件自身做一次 dry-run，只判断能否构造）
    try {
      var p = String(app.project.path || '');
      if (p) {
        var f = new File(p);
        out.fileExists = f.exists;
        out.fileParent = f.parent ? String(f.parent.fsName) : '';
        out.fileName = String(f.name || '');
        // 检查写权限（不实际写）
        out.parentWritable = f.parent ? f.parent.exists : false;
      } else {
        out.fileExists = false;
      }
    } catch (e) {
      out.fileErr = String(e.message || e);
    }

    return "OK:" + JSON.stringify(out);
  } catch (e) {
    return "ERR:" + String(e.message || e);
  }
}

// ── 另存分集工程 ──
// 复制当前工程为多份，命名 <项目ID>-第N集.prproj，并依次打开。
// 项目 ID 规则：文件基名中「书名号之前」的最后一段连续数字。
//   076-H0259-12040《咫尺相思》.prproj  -> 12040
function tlExtractProjId(fullPathOrName) {
  // 入参可能是完整路径，也可能只是文件名，统一处理
  var s = String(fullPathOrName || '');

  // 1) 只取路径最后一段（兼容 / 和 \）
  var seg = s;
  var p1 = s.lastIndexOf('/');
  var p2 = s.lastIndexOf('\\');
  var cut = Math.max(p1, p2);
  if (cut >= 0) seg = s.substring(cut + 1);

  // 2) 去掉扩展名
  seg = seg.replace(/\.prproj$/i, '');

  // 3) 截到书名号/括号之前
  var stop = seg.length;
  var marks = ['《', '【', '「', '〔', '（', '('];
  for (var i = 0; i < marks.length; i++) {
    var idx = seg.indexOf(marks[i]);
    if (idx > 0 && idx < stop) stop = idx;
  }
  seg = seg.substring(0, stop);

  // 4) 优先：取最后一个连字符/下划线/空格之后那段里的数字组
  //    076-H0259-12040  -> 末段 12040
  var parts = seg.split(/[-_\s]+/);
  for (var k = parts.length - 1; k >= 0; k--) {
    var tok = parts[k];
    if (tok && /^\d+$/.test(tok)) return tok;      // 纯数字段直接命中
    var mm = String(tok).match(/(\d{3,})/);         // 含字母的段，取 3 位以上数字
    if (mm) return mm[1];
  }

  // 5) 兜底：整串里最后一段数字
  var m = String(seg).match(/(\d+)(?!.*\d)/);
  return m ? m[1] : '';
}

function tlSaveEpisodeCopies(epListJson) {
  try {
    var eps = [];
    try {
      var raw = (typeof epListJson === 'string') ? epListJson : String(epListJson);
      var arr = JSON.parse(raw);
      for (var i = 0; i < arr.length; i++) {
        var e = parseInt(arr[i], 10);
        if (isFinite(e) && e > 0) eps.push(e);
      }
    } catch (e0) {
      return "ERR:集号解析失败：" + String(e0.message || e0);
    }
    if (!eps.length) return "ERR:没有有效的集号";

    // 1) 当前工程路径
    var projPath = '';
    try { projPath = String(app.project.path || ''); } catch (e) {}
    if (!projPath) return "ERR:当前工程尚未保存到磁盘（请先 Ctrl+S 保存一次）";

    var projFile = new File(projPath);
    if (!projFile.exists) return "ERR:找不到工程文件：" + projPath;

    var dir = projFile.parent;
    if (!dir || !dir.exists) return "ERR:工程所在目录不可用";

    // 1.5) 防连环复制：当前工程本身就是分集副本时拒绝
    var curName = String(projFile.name || '');
    if (/-第\d+集\.prproj$/i.test(curName)) {
      return "ERR:当前工程已是分集副本（" + curName + "），请在原始工程上操作";
    }

    // 2) 项目 ID —— 用完整路径提取（File.name 在部分工程上返回值不可靠）
    var projId = tlExtractProjId(projPath);
    if (!projId) {
      return "ERR:无法从工程名提取编号（需形如 xxx-12345《剧名》.prproj）｜实际路径：" + projPath;
    }

    // 3) 逐个复制
    var created = [];
    var failed = [];
    for (var k = 0; k < eps.length; k++) {
      var n = eps[k];
      var newName = projId + '-第' + n + '集.prproj';
      var dst = new File(dir.fsName + '/' + newName);
      try {
        if (dst.exists) {
          // 已存在则跳过，不覆盖用户已有文件
          created.push({ ep: n, path: dst.fsName, name: newName, skipped: true });
          continue;
        }
        var ok = projFile.copy(dst.fsName);
        if (ok && dst.exists) {
          created.push({ ep: n, path: dst.fsName, name: newName, skipped: false });
        } else {
          failed.push({ ep: n, reason: 'copy() 返回 false' });
        }
      } catch (e2) {
        failed.push({ ep: n, reason: String(e2.message || e2) });
      }
    }

    if (!created.length) {
      return "ERR:全部复制失败 " + JSON.stringify(failed);
    }

    return "OK:" + JSON.stringify({
      projId: projId,
      srcName: String(projFile.name || ''),
      srcPath: projPath,
      dir: String(dir.fsName || ''),
      created: created,
      failed: failed
    });
  } catch (e) {
    return "ERR:" + String(e.message || e);
  }
}

// 打开指定工程（供前端复制完成后逐个调用）
function tlOpenProject(pathStr) {
  try {
    var f = new File(String(pathStr || ''));
    if (!f.exists) return "ERR:文件不存在";
    var ok = app.openDocument(f.fsName);
    return "OK:" + JSON.stringify({ opened: String(f.name || ''), ok: !!ok });
  } catch (e) {
    return "ERR:" + String(e.message || e);
  }
}

// 在当前已打开的工程里，切到指定名字的序列（找不到就保持默认）
function tlActivateSequenceByName(seqName) {
  try {
    var want = String(seqName || '');
    var n = app.project.sequences.numSequences;
    for (var i = 0; i < n; i++) {
      var s = app.project.sequences[i];
      if (String(s.name || '') === want) {
        try { app.project.openSequence(s.sequenceID); } catch (e1) {
          try { app.project.activeSequence = s; } catch (e2) {}
        }
        return "OK:" + JSON.stringify({ activated: want, found: true });
      }
    }
    return "OK:" + JSON.stringify({ activated: '', found: false });
  } catch (e) {
    return "ERR:" + String(e.message || e);
  }
}

// 读取当前工程和播放头，不激活其他序列。字幕与注释使用相对序列起点的秒数。
function vhEpisodeContext() {
    try {
        var project = app.project, seq = project && project.activeSequence;
        if (!seq || !seq.sequenceID) return JSON.stringify({error:"请先在 PR 打开一个序列"});
        var sec = Number(seq.getPlayerPosition().seconds), duration = 0;
        try { duration = Number(seq.end.seconds) || Number(seq.end) / 254016000000; } catch (e1) {}
        return JSON.stringify({project:String(project.path || ""),id:String(seq.sequenceID),name:String(seq.name || ""),
            sec:isFinite(sec) ? sec : null,duration:isFinite(duration) ? duration : 0});
    } catch (err) { return JSON.stringify({error:"无法读取当前序列，请重试"}); }
}
// 打开本集用声时分批读取剪辑区间。源入出点与时间线起止时间采用不同坐标。
function vhEpisodeSounds(request) {
    try {
        var wanted = JSON.parse(request), current = JSON.parse(vhEpisodeContext());
        if (current.error || wanted.project !== current.project || wanted.id !== current.id)
            return JSON.stringify({error:"工程或序列已切换，请刷新本集"});
        var tracks = app.project.activeSequence.audioTracks;
        var counts = [], items = [], skipped = 0, used = 0, total = tracks.numTracks, k;
        for (k = 0; k < total; k++) counts.push(tracks[k].clips.numItems);
        var shape = counts.join(","), cursor = wanted.cursor || {track:0,index:0,shape:shape};
        var t = cursor.track, j = cursor.index;
        if (cursor.shape !== shape || t < 0 || t !== Math.floor(t) || j < 0 || j !== Math.floor(j) ||
            t > total || (t < total && j > counts[t]))
            return JSON.stringify({error:"音轨已变化，请刷新本集"});
        for (; t < total; t++, j = 0) {
            var track = tracks[t], muted = false;
            try { muted = !!track.isMuted(); } catch (ignoreMute) {}
            for (; j < counts[t]; j++) {
                if (used++ >= 128) return JSON.stringify({items:items,skipped:skipped,next:{track:t,index:j,shape:shape}});
                try {
                    var clip = track.clips[j], media = String(getClipMediaPath(clip) || "");
                    var start = Number(clip.start.seconds), finish = Number(clip.end.seconds);
                    if (!media || !isFinite(start) || start < 0 || !isFinite(finish) || finish <= start) {
                        skipped++;
                        continue;
                    }
                    var timing = wsClipTiming(clip), speed = Math.abs(Number(timing.speed)) || 1;
                    var srcIn = null, srcOut = null;
                    try { srcIn = Number(clip.inPoint.seconds); } catch (noIn) {}
                    try { srcOut = Number(clip.outPoint.seconds); } catch (noOut) {}
                    if (srcIn === null || !isFinite(srcIn) || srcIn < 0) srcIn = null;
                    if (srcIn === null) srcOut = null;
                    else if (srcOut === null || !isFinite(srcOut) || srcOut <= srcIn) srcOut = srcIn + (finish - start) * speed;
                    items.push({file:media,track:t,index:j,trackName:String(track.name || ""),node:String(clip.nodeId || ""),
                        sourceIn:srcIn,sourceOut:srcOut,speed:speed,reversed:!!timing.reversed || Number(timing.speed) < 0,
                        start:start,end:finish,muted:muted,disabled:!!clip.disabled});
                } catch (ignored) { skipped++; }
            }
        }
        return JSON.stringify({items:items,skipped:skipped,next:null});
    } catch (err) { return JSON.stringify({error:"音轨暂不可用，请刷新本集"}); }
}

function vhEpisodeJump(request) {
    try {
        var wanted = JSON.parse(request), current = JSON.parse(vhEpisodeContext());
        if (current.error || wanted.project !== current.project || wanted.id !== current.id)
            return JSON.stringify({error:"工程或序列已切换，请刷新本集"});
        var sec = wanted.sec, seq = app.project.activeSequence;
        if (wanted.sound) {
            try {
                var ref = wanted.sound, clip = seq.audioTracks[ref.track].clips[ref.index];
                if (String(clip.nodeId || "") !== ref.node || String(getClipMediaPath(clip)) !== ref.file ||
                    Number(clip.start.seconds) !== sec || Number(clip.end.seconds) !== ref.end ||
                    (ref.sourceIn != null && Number(clip.inPoint.seconds) !== ref.sourceIn) ||
                    (ref.sourceOut != null && clip.outPoint && Number(clip.outPoint.seconds) !== ref.sourceOut))
                    return JSON.stringify({error:"声音片段已变化，请刷新后再定位"});
            } catch (gone) { return JSON.stringify({error:"声音片段已移动，请刷新后再定位"}); }
        }
        if (typeof sec !== "number" || !isFinite(sec) || sec < 0 || (current.duration > 0 && sec >= current.duration))
            return JSON.stringify({error:"该时间不在当前序列内"});
        var ticks = Math.round(sec * 254016000000), frame = Number(seq.timebase);
        if (frame > 0 && isFinite(frame)) {
            ticks = Math.round(ticks / frame) * frame;
            if (current.duration > 0 && ticks >= current.duration * 254016000000) ticks = Math.max(0,ticks-frame);
        }
        var result = seq.setPlayerPosition(String(ticks));
        if (result === false) return JSON.stringify({error:"PR 拒绝定位，请检查活动序列"});
        return JSON.stringify({ok:true,sec:ticks/254016000000});
    } catch (err) { return JSON.stringify({error:"定位失败，请尝试刷新本集"}); }
}

function tlStatus() {
    try {
        var out = { ok: true };
        var seq = tlSeq();
        if (!seq) { out.seq = ''; return "OK:" + JSON.stringify(out); }
        out.seq = String(seq.name || '');
        out.id = String(seq.sequenceID || '');
        out.project = String(app.project.path || '');
        out.selCount = tlSelClips().length;
        try {
            var i = seq.getInPoint();
            out.inSec = (typeof i === 'number' && i >= 0) ? tlR2(i) : -1;
        } catch (e) { out.inSec = -1; }
        try {
            var o = seq.getOutPoint();
            out.outSec = (typeof o === 'number' && o >= 0) ? tlR2(o) : -1;
        } catch (e2) { out.outSec = -1; }
        try { out.playerSec = tlR2(seq.getPlayerPosition().seconds); } catch (e3) {}
        try { out.qe = !!tlQE(); } catch (e4) { out.qe = false; }
        try { out.fmt = tlFmtOf(seq.getSettings()); } catch (e5) {}
        return "OK:" + JSON.stringify(out);
    } catch (e) { return "ERR:" + e.toString(); }
}

// ---- 诊断探测（只读，不改动工程）----
// 用途：把 PR 实际暴露的结构与 QE 能力打出来，排查功能异常。
// 不修改任何内容，可安全反复运行。
function tlProbe() {
    var lines = [];
    function L(s) { lines.push(String(s)); }

    var seq = tlSeq();
    if (!seq) return "OK:" + JSON.stringify({ lines: ['没有激活的序列'] });
    L('PR=' + String(app.version || '') + '  序列=' + String(seq.name || ''));
    try { L('视频轨=' + seq.videoTracks.numTracks + ' 音频轨=' + seq.audioTracks.numTracks); } catch (e) {}

    // 序列 I/O
    try {
        var ip = seq.getInPoint();
        L('序列入点=' + ((typeof ip === 'number' && ip >= 0) ? tlR2(ip) : '未设置(' + ip + ')'));
    } catch (e) { L('序列入点=读取失败'); }
    try {
        var op = seq.getOutPoint();
        L('序列出点=' + ((typeof op === 'number' && op >= 0) ? tlR2(op) : '未设置(' + op + ')'));
    } catch (e) { L('序列出点=读取失败'); }
    try { L('播放头=' + tlR2(seq.getPlayerPosition().seconds)); } catch (e) {}

    // QE 能力
    var QE = tlQE();
    L('QE可用=' + !!QE);
    if (QE) {
        var qeSeq = null;
        try { qeSeq = QE.project.getActiveSequence(); } catch (e) {}
        L('QE序列=' + !!qeSeq);
        if (qeSeq) {
            var sf = [];
            try { for (var k in qeSeq) { try { if (typeof qeSeq[k] === 'function') sf.push(k); } catch (e) {} } } catch (e) {}
            L('QE序列方法(' + sf.length + '): ' + sf.join(','));
            L('QE有clearInPoint=' + (typeof qeSeq.clearInPoint));
        }
    }

    // 选中片段
    var clips = tlSelClips();
    L('选中片段数=' + clips.length);
    for (var ci = 0; ci < clips.length && ci < 3; ci++) {
        var c = clips[ci];
        var nm = '', mt = '', ti = -1;
        try { nm = String(c.name || ''); } catch (e) {}
        try { mt = String(c.mediaType || ''); } catch (e) {}
        try { ti = c.parentTrackIndex; } catch (e) {}
        L('  片段' + ci + ' [' + nm + '] 类型=' + mt + ' 轨=' + ti);

        // 官方组件（用于确认效果是否可见、叫什么）
        try {
            var comps = c.components;
            var names = [];
            for (var i2 = 0; i2 < comps.numItems && i2 < 12; i2++) {
                var dn = '', mn = '';
                try { dn = String(comps[i2].displayName || ''); } catch (e) {}
                try { mn = String(comps[i2].matchName || ''); } catch (e) {}
                names.push(i2 + ':' + dn + '(' + mn + ')');
            }
            L('    官方组件数=' + comps.numItems + ' → ' + names.join(' | '));

            // 官方组件有没有删除方法（决定「删效果」能不能不靠 QE）
            var fns = [];
            try {
                for (var k2 in comps[0]) {
                    try { if (typeof comps[0][k2] === 'function') fns.push(k2); } catch (e) {}
                }
            } catch (e) {}
            L('    组件上的函数成员: ' + (fns.length ? fns.join(',') : '无'));
        } catch (e) { L('    官方组件读取失败'); }

        // 关键帧情况
        try {
            var comps2 = c.components;
            var totalKeys = 0, varying = 0;
            for (var a = 0; a < comps2.numItems; a++) {
                var props = null;
                try { props = comps2[a].properties; } catch (e) { continue; }
                for (var b = 0; b < props.numItems; b++) {
                    var sup = false;
                    try { sup = props[b].areKeyframesSupported(); } catch (e) { sup = false; }
                    if (!sup) continue;
                    var isV = false;
                    try { isV = props[b].isTimeVarying(); } catch (e) {}
                    if (isV) varying++;
                    var ks = null;
                    try { ks = props[b].getKeys(); } catch (e) {}
                    if (ks && ks.length !== undefined) totalKeys += ks.length;
                }
            }
            L('    关键帧: 时间变化参数 ' + varying + ' 个，关键帧共 ' + totalKeys + ' 个');
        } catch (e) { L('    关键帧读取失败'); }

        // QE 侧：片段数与片段方法（确认 QE 能做什么）
        if (QE) {
            try {
                var qeSeq2 = QE.project.getActiveSequence();
                var isAudio = (mt === 'Audio');
                var qeTrack = isAudio ? qeSeq2.getAudioTrackAt(ti) : qeSeq2.getVideoTrackAt(ti);
                if (qeTrack) {
                    L('    QE轨片段数=' + qeTrack.numItems);
                    var it = qeTrack.getItemAt(0);
                    if (it) {
                        var cf = [];
                        try {
                            for (var k3 in it) {
                                try { if (typeof it[k3] === 'function') cf.push(k3); } catch (e) {}
                            }
                        } catch (e) {}
                        L('    QE片段方法: ' + (cf.length ? cf.join(',') : '无'));
                        L('    QE片段.numComponents=' + (function () { try { return String(it.numComponents); } catch (e) { return '读不到'; } })());
                    }
                }
            } catch (e) { L('    QE 轨读取失败'); }
        }
    }
    return "OK:" + JSON.stringify({ lines: lines });
}
