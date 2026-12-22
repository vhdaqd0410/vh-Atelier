// 主面板与隐藏面板共用。路径仍沿用各工具原来的存储位置。
(function () {
    'use strict';
    var actions = {
        quick: '音效快搜', sfx:'打开音效库', musiclib:'打开音乐库', media:'素材', script:'剧本',
        subtitle:'字幕识别', check:'字幕校对', export:'交付', separate:'两轨分离',
        audiocpp:'三轨分离', clone:'语音克隆', voiceconv:'换音色', 'ac-sfx':'生成音效',
        breeze:'朗读设计',bgm:'短剧扒歌','ac-voice':'多模型合成','ac-music':'生成音乐','ac-create':'声场设计',music:'网易云音乐',soundtrack:'聚合搜歌',
        progress:'项目进度', finder:'找功能', settings:'插件设置'
    };
    function defaults() { return {keys:{quick:'Ctrl+F2',finder:'Alt+/'}, sfx:-1, musiclib:-1}; }
    function filename() {
        return require('path').join(new CSInterface().getSystemPath(SystemPath.EXTENSION),'collect','studio-settings.json');
    }
    function load() {
        var fs = require('fs'), f = filename();
        if (!fs.existsSync(f)) return defaults();
        var data = JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
        if (!data || !data.keys || typeof data.keys !== 'object') throw Error('无法读取快捷键文件，未覆盖原设置');
        if(data.keys.finder===undefined&&data.finderConfigured!==true)data.keys.finder='Alt+/';
        return data;
    }
    function save(data) {
        var fs=require('fs'), f=filename(), temp=f+'.'+Date.now()+'.tmp';
        fs.mkdirSync(require('path').dirname(f),{recursive:true});
        fs.writeFileSync(temp,JSON.stringify(data,null,2),{encoding:'utf8',flag:'wx'});
        try { fs.renameSync(temp,f); } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
    }
    function binding(value) {
        var parts=String(value).split('+'), key=parts.pop();
        var mods=parts.reduce(function(m,k){return m|({Alt:1,Ctrl:2,Shift:4}[k]||0);},0);
        var vk=key==='/'?191:/^F([1-9]|1[01])$/.test(key)?111+Number(key.slice(1)):/^[A-Z0-9]$/.test(key)?key.charCodeAt(0):0;
        // 禁用无修饰键以及常用系统组合。F12 为系统保留。
        if (!vk || !(mods&3) || /^(Alt\+F4|Ctrl\+F4|Ctrl\+[ACSVOXYZWF])$/.test(value)) return null;
        return {mods:mods,vk:vk};
    }
    var pending=false;
    function insert(cs,kind,file,a,b,done) {
        if (pending) { done({error:'正在插入音频，请稍候'}); return; }
        var payload={path:file};
        try {
            var track=load()[kind];
            if (Number.isInteger(track) && track>=0) payload.trackIndex=track;
            if (a!=null || b!=null) {
                if (!Number.isFinite(a)||!Number.isFinite(b)||a<0||b-a<0.0499999) throw Error('选段至少需要 0.05 秒');
                payload.inSec=a; payload.outSec=b;
            }
            pending=true;
            cs.evalScript('sfxInsertToTimelineStr('+JSON.stringify(payload)+')',function(raw) {
                pending=false;
                var result;
                try { result=JSON.parse(raw); } catch (e) {}
                done(result || {error:'Premiere 没有返回插入结果，请检查时间线'});
            });
        } catch(e) {pending=false;done({error:e.message});}
    }
    function notify(channel,data) {
        var evt=new CSEvent('com.vh.atelier.'+channel,'APPLICATION','PPRO',new CSInterface().getExtensionID());
        evt.data=JSON.stringify(data);
        new CSInterface().dispatchEvent(evt);
    }
    function listen(channel,fn) {
        new CSInterface().addEventListener('com.vh.atelier.'+channel,function(evt) {
            var data=evt.data;
            if (typeof data==='string') {try {data=JSON.parse(data);}catch(e){return;}}
            if (data) fn(data);
        });
    }
    window.VHKeys={actions:actions,defaults:defaults,load:load,save:save,binding:binding,insert:insert,notify:notify,listen:listen};
})();
