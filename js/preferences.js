// 设置只在用户保存时写入变动字段，避免用首次启动的空值覆盖旧目录。
(function () {
    'use strict';
    var hot=window.VHKeys, trigger=document.getElementById('atPrefs');
    if(!trigger||!hot)return;
    var box=document.createElement('div'), active=false, initial={}, config, previous, draft={}, taps={}, gap=320, lastId='';
    var sections={keys:'快捷键',paths:'目录',models:'模型管理',tracks:'工具栏与插入'};
    var fields=[
        ['paths','sfxDir','音效库'],['paths','mllibDir','音乐库'],['paths','mediaRoot','添加素材根目录'],
        ['paths','modelOutput','模型成品总目录'],['paths','audioOut','朗读与克隆单独保存到（可选）'],
        ['paths','vh_clip_out_dir','音乐库拖放选段保存目录'],['paths','vh_music_dl_dir','网易云下载'],
        ['paths','soundtrack_dl_dir','聚合搜歌下载'],
        ['models','vh_ac_pkg_v1','音频工坊 · audio.cpp','audiocpp_cli.exe'],
        ['models','vh_cosy_root','克隆 · CosyVoice','pretrained_models'],
        ['models','vh_vc_pkg_v1','换音色 · Seed-VC','runtime/python/python.exe']
    ];
    box.id='vhSettings';box.hidden=true;
    box.innerHTML='<section role="dialog" aria-modal="true" aria-label="插件设置">'+
        '<header><strong>插件设置</strong><button data-exit title="关闭">Esc</button></header><nav></nav>'+
        '<div class="pref-pages"></div><div class="pref-msg" role="status"></div>'+
        '<footer><button data-exit>取消</button><button id="vhPrefsSave">保存设置</button></footer></section>';
    document.body.appendChild(box);
    function $(selector){return box.querySelector(selector);}
    function add(parent,tag,text,cls){
        var n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;parent.appendChild(n);return n;
    }
    function status(message,error){$('.pref-msg').textContent=message;$('.pref-msg').classList.toggle('error',!!error);}
    function page(id){
        box.querySelectorAll('nav button').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.id===id));});
        box.querySelectorAll('.pref-page').forEach(function(p){p.hidden=p.dataset.id!==id;});
        $('.pref-pages').scrollTop=0;
    }
    var pages={};
    Object.keys(sections).forEach(function(id){
        var b=add($('nav'),'button',sections[id]);b.dataset.id=id;b.onclick=function(){page(id);};
        pages[id]=add($('.pref-pages'),'div','','pref-page');pages[id].dataset.id=id;
    });
    function conflict(id,value,n){
        return Object.keys(draft).find(function(a){
            return a!==id&&draft[a]===value&&(n===1||!taps[a]||taps[a]===n);
        });
    }
    function renderKeys(){
        var p=pages.keys;p.textContent='';
        add(p,'p','先选单击、双击或三击，再点按键框录入一次。双击和三击可用单键，推荐 Ctrl 或 Shift。仅 Premiere 前台生效。');
        var timing=add(p,'div','','pref-row');add(timing,'span','连按最大间隔');
        var speed=add(timing,'select');speed.id='pref-tapGap';
        [220,320,450,600].forEach(function(ms){add(speed,'option',ms+' 毫秒').value=ms;});
        speed.value=gap;speed.onchange=function(){gap=Number(this.value);};
        add(p,'p','连按会保留 Premiere 原按键作用。相同按键可分别绑定双击和三击，此时双击会等待第三次按键。');
        var hero=add(p,'div','','pref-hero');
        add(hero,'b','音效快搜');
        var launch=add(hero,'button','打开快搜');launch.onclick=function(){
            if(changed()){status('有未保存的设置，请先保存或取消',true);return;}
            hot.notify('openSearch',{});
        };
        add(hero,'p','↑ ↓ 自动试听，空格播放或停止。右键可收藏或定位文件。回车插入，Shift + 回车插入并关闭。');
        Object.keys(hot.actions).forEach(function(id){
            var row=add(id==='quick'?hero:p,'div','','pref-row');
            var key=add(row,'span',id==='quick'?'唤起搜索框':hot.actions[id]);
            row.classList.add('pref-binding');
            var mode=add(row,'select','','pref-taps');
            mode.dataset.taps=id;mode.setAttribute('aria-label',key.textContent+'触发方式');
            ['单击','双击','三击'].forEach(function(text,i){add(mode,'option',text).value=i+1;});
            mode.value=taps[id]||1;
            mode.onchange=function(){
                var n=Number(mode.value),old=taps[id]||1;
                if(draft[id]&&conflict(id,draft[id],n)){mode.value=old;status('与已有快捷键冲突，请先清除或换键',true);return;}
                if(n===1)delete taps[id];else taps[id]=n;
                if(draft[id]&&!hot.binding(draft[id],n)){
                    delete draft[id];paint();status('单击需要组合键，请重新录入');
                }else status('保存设置后生效');
            };
            var input=add(row,'button',draft[id]||'未设置','pref-key');
            input.dataset.key=id;input.setAttribute('aria-label',key.textContent+'快捷键');
            function paint(){input.textContent=draft[id]||'未设置';}
            input.onfocus=function(){input.textContent=taps[id]?'按一次键':'按下组合键';hot.notify('recordKey',{active:true});};
            input.onblur=function(){delete input.dataset.modKey;paint();hot.notify('recordKey',{active:false});};
            add(row,'button','清除','pref-clear').onclick=function(){delete draft[id];paint();};
        });
        add(p,'button','恢复默认快捷键','pref-link').onclick=function(){draft=hot.defaults().keys;taps={};gap=320;renderKeys();status('保存后恢复默认快捷键');};
    }
    function pathValue(key){
        if(key==='mediaRoot')return '';
        if(key==='modelOutput')return window.__vhAudioOut.getRootChoice ? window.__vhAudioOut.getRootChoice() : '';
        if(key==='audioOut')return window.__vhAudioOut.getCustom();
        return localStorage.getItem(key)||'';
    }
    function renderPaths(){
        var fs=require('fs'),path=require('path'),ext=new CSInterface().getSystemPath(SystemPath.EXTENSION);
        pages.paths.textContent='';pages.models.textContent='';
        add(pages.paths,'p','只保存改过的路径。新素材目录会追加到常用目录，保留原有列表。');
        add(pages.models,'p','可指定已有引擎的安装目录。留空沿用自动探测，路径变更在重开插件后生效。');
        fields.forEach(function(f){
            var p=pages[f[0]],key=f[1],value=pathValue(key);
            var label=add(p,'label',f[2]);label.htmlFor='pref-'+key;
            var row=add(p,'div','','pref-row'),input=add(row,'input');
            input.id=label.htmlFor;input.value=value;initial[key]=value;
            input.placeholder=key==='vh_clip_out_dir'?'文档 / vh-Atelier / 音频选段':f[3]?'自动探测':key==='mediaRoot'?'添加目录，保留原有收藏':'使用原默认位置';
            if(key==='modelOutput') {
                input.placeholder=window.__vhAudioOut.defaultRoot||'文档 / vh-Atelier / 主版模型产物';
                var warning=add(p,'div','','pref-output');
                add(warning,'strong','已导入工程的文件请勿清理');
                add(warning,'p','字幕和声音按类型保存，修改目录只影响新任务。配音单独指定时优先使用下方目录。');
                add(warning,'button','打开当前成品目录').onclick=function () {
                    var output=window.__vhAudioOut;
                    var dir=output.outputRoot(), ready=output.probe(dir);
                    if(ready.ok) output.openDir(dir);else warning.querySelector('strong').textContent=ready.msg;
                };
            }
            if(key==='audioOut')input.placeholder='留空时跟随上方成品总目录';
            add(row,'button','浏览').onclick=function(){
                window.__vhAudioOut.browse(input.value,function(dir){if(dir&&active)input.value=dir;});
            };
            if(key==='mediaRoot'){
                var roots=JSON.parse(localStorage.getItem('vh_media_roots')||'[]');
                var info=add(p,'details');add(info,'summary','已收藏 '+roots.length+' 个目录');
                roots.forEach(function(dir){add(info,'p',dir);});
            }
        });
        var model=document.getElementById('selModel'),lang=document.getElementById('selLang');
        if(model&&lang){
            var row=add(pages.models,'div','','pref-row');
            add(row,'span','字幕 · '+lang.options[lang.selectedIndex].textContent);
            var select=model.cloneNode(true);select.id='pref-subtitleModel';select.value=initial.model=model.value;
            row.appendChild(select);
        }
        if(window.VHModels){
            var downloads=add(pages.models,'div','','pref-hero');
            pages.models.insertBefore(downloads,pages.models.firstChild);
            window.VHModels.mount(downloads);
        }
        var group=add(pages.models,'div','','pref-hero');
        if(window.__vhV2Status)add(group,'p','换音色 v2 · '+window.__vhV2Status());
        add(group,'b','本地模型');
        if(!window.VHModels)[['FunASR','models/funasr'],['Whisper medium','models/faster-whisper/medium/model.bin'],
         ['Breeze','breeze/models/breeze-tts-2-q4_k-dd2.gguf'],['两轨分离','models/spleeter/sherpa-onnx-spleeter-2stems-fp16/vocals.fp16.onnx']].forEach(function(pair){
            var r=add(group,'div','','pref-row'),file=path.join(ext,pair[1]);add(r,'span',pair[0]);
            var st;try{st=fs.statSync(file);}catch(e){}
            add(r,'small',st&&(st.isDirectory()||st.size>1024*1024)?'已找到':'未找到');
        });
        [['subtitle','选择字幕识别模型'],['ac-voice','打开工坊模型库'],['voiceconv','检查换音色环境']].forEach(function(pair){
            add(group,'button',pair[1],'pref-link').onclick=function(){
                if(changed()){status('有未保存的设置，请先保存或取消',true);return;}
                close();activate(pair[0]);
                if(pair[0]==='ac-voice'){
                    var d=document.querySelector('#panel-audiocpp details:not(.ac-engine)');
                    if(d){d.open=true;d.scrollIntoView({block:'center'});}
                }
            };
        });
    }
    var toolbarInitial='';
    function toolbarDraft(){
        if(!$('#pref-episodes'))return null;
        return {episodes:$('#pref-episodes').value.trim(),autoOpen:$('#pref-autoOpen').value==='yes',
            width:Number($('#pref-width').value),height:Number($('#pref-height').value),fps:Number($('#pref-fps').value)};
    }
    function toolbarChanged(){return toolbarInitial&&JSON.stringify(toolbarDraft())!==toolbarInitial;}
    function renderToolbar(p){
        var tl=window.__vhTimelineBar;
        if(!tl||!tl.defaults)return;
        var opts=tl.defaults();
        add(p,'b','顶部工具栏');
        function field(id,title,values){
            var row=add(p,'label','','pref-row');
            add(row,'span',title);
            var input=add(row,values?'select':'input');
            input.id='pref-'+id;
            if(values)values.forEach(function(pair){add(input,'option',pair[1]).value=pair[0];});
            else if(id!=='episodes'){input.type='number';input.step='2';input.min='16';input.max='16384';}
        }
        field('episodes','另存分集 · 默认集数');
        field('autoOpen','创建后',[['yes','自动打开'],['no','仅保存']]);
        field('width','序列宽度 · 像素');
        field('height','序列高度 · 像素');
        field('fps','序列帧率',tl.rates.map(function(n){return [n,n+' fps'];}));
        function fill(d){
            ['episodes','width','height','fps'].forEach(function(id){$('#pref-'+id).value=d[id];});
            $('#pref-autoOpen').value=d.autoOpen?'yes':'no';
        }
        fill(opts);
        toolbarInitial=JSON.stringify(toolbarDraft());
        add(p,'button','恢复工具栏默认值','pref-link').onclick=function(){fill(tl.factory);};
        add(p,'p','集数可填 1-3,5。保存只更改默认值，执行时仍需确认。也可右键工具栏按钮进入这里。');
        add(p,'b','音频插入');
    }
    function renderTracks(){
        var p=pages.tracks;p.textContent='';renderToolbar(p);
        add(p,'p','均插入到播放头位置。沿用 Premiere 的插入方式，后方片段会顺延。目标轨不存在时停止，不改投其他音轨。');
        ['sfx','musiclib'].forEach(function(id){
            var row=add(p,'div','','pref-row');
            add(row,'span',id==='sfx'?'音效库与快搜':'音乐库');
            var s=add(row,'select');s.id='pref-'+id;
            for(var n=-1;n<32;n++){var o=add(s,'option',n<0?'最末音轨（原默认）':'A'+(n+1));o.value=String(n);}
            s.value=String(config[id]==null?-1:config[id]);
        });
        add(p,'p','音效库拖名称或普通波形使用整条，Shift + 横拖选段。选段引用源文件，可插入播放头或从源监视器拖出。音乐库拖放选段仍生成 WAV。');
    }
    function changes(){return fields.filter(function(f){return $('#pref-'+f[1]).value.trim()!==initial[f[1]];});}
    function modelChanged(){var s=$('#pref-subtitleModel');return s&&s.value!==initial.model;}
    function changed(){return toolbarChanged()||gap!==(config.tapGap||320)||JSON.stringify(taps)!==JSON.stringify(config.taps||{})||modelChanged()||changes().length||JSON.stringify(draft)!==JSON.stringify(config.keys)||Number($('#pref-sfx').value)!==config.sfx||Number($('#pref-musiclib').value)!==config.musiclib;}
    function save(){
        try {
            var fs=require('fs'),path=require('path'),list=changes(), scans=[];
            list.forEach(function(f){
                var v=$('#pref-'+f[1]).value.trim();
                if(!v&&['sfxDir','mllibDir'].indexOf(f[1])!==-1)throw Error('请选择有效的'+f[2]+'目录');
                if(v&&(!path.isAbsolute(v)||!fs.existsSync(v)||!fs.statSync(v).isDirectory()||(f[3]&&!fs.existsSync(path.join(v,f[3])))))throw Error('请检查目录 · '+f[2]);
                if(f[1]==='mediaRoot'&&!Array.isArray(JSON.parse(localStorage.getItem('vh_media_roots')||'[]')))throw Error('现有素材目录记录不可读，已保留');
            });
            if(toolbarChanged())window.__vhTimelineBar.validate(toolbarDraft());
            var next=Object.assign({},config,{keys:draft,taps:taps,tapGap:gap,finderConfigured:true,sfx:Number($('#pref-sfx').value),musiclib:Number($('#pref-musiclib').value)});
            if(JSON.stringify(config)!==JSON.stringify(next))hot.save(next);
            list.forEach(function(f){
                var k=f[1],v=$('#pref-'+k).value.trim();
                if(k==='audioOut'||k==='modelOutput'){
                    var r=k==='audioOut'?window.__vhAudioOut.setDir(v):window.__vhAudioOut.setRoot(v);
                    if(!r.ok)throw Error(r.msg);
                }
                else if(k==='mediaRoot'){
                    var roots=JSON.parse(localStorage.getItem('vh_media_roots')||'[]');
                    if(v&&roots.indexOf(v)<0){roots.push(v);localStorage.setItem('vh_media_roots',JSON.stringify(roots));}
                    if(window.__vhRefreshRoots)window.__vhRefreshRoots();
                } else {
                    if(v)localStorage.setItem(k,v);else localStorage.removeItem(k);
                    if(k==='sfxDir'||k==='mllibDir'){
                        document.getElementById(k).value=v;
                        scans.push(k==='sfxDir'?'btnSfxScan':'btnMllibScan');
                    }
                }
            });
            if(modelChanged()){
                var model=document.getElementById('selModel');
                model.value=$('#pref-subtitleModel').value;
                model.dispatchEvent(new Event('change',{bubbles:true}));
            }
            if(toolbarChanged())window.__vhTimelineBar.saveDefaults(toolbarDraft());
            hot.notify('keysSaved',{});document.dispatchEvent(new Event('vh:keysChanged'));close();
            scans.forEach(function(id){document.getElementById(id).click();});
            flash(list.length?'目录已保存，重开插件后全部生效':'设置已保存');
        } catch(e){status(e.message,true);}
    }
    function flash(text){
        var line=add(document.body,'div',text,'pref-flash');
        setTimeout(function(){line.remove();},3400);
    }
    function close(){if(document.activeElement&&box.contains(document.activeElement))document.activeElement.blur();active=false;box.hidden=true;if(previous&&previous.isConnected)previous.focus({preventScroll:true});}
    function open(){
        if(active)return;
        previous=document.activeElement;active=true;box.hidden=false;
        try{
            config=hot.load();draft=Object.assign({},config.keys);taps=Object.assign({},config.taps||{});gap=config.tapGap||320;
            renderKeys();renderPaths();renderTracks();page('keys');
            $('#vhPrefsSave').disabled=false;status('快捷键服务尚未响应，首次更新后请重启 Premiere');
            hot.notify('keyProbe',{});
        }catch(e){status(e.message,true);$('#vhPrefsSave').disabled=true;}
        $('header button').focus();
    }
    window.addEventListener('unload',function(){if(active)hot.notify('recordKey',{active:false});});
    window.__vhToolbarSettings=function(field){
        open();page('tracks');
        var input=$('#pref-'+field);
        if(input){input.focus();input.select();}
    };
    window.__vhOpenModels=function(key){
        open();page('models');
        var b=box.querySelector('[data-model="'+key+'"]');
        if(b){b.scrollIntoView({block:'center'});b.focus({preventScroll:true});}
    };
    ['atModels','soundModels'].forEach(function(id){
        var link=document.getElementById(id);
        if(link)link.onclick=function(){
            document.getElementById('atMore').hidden=true;
            document.getElementById('atMoreBtn').setAttribute('aria-expanded','false');
            window.__vhOpenModels('');
        };
    });
    trigger.onclick=open;$('#vhPrefsSave').onclick=save;
    box.querySelectorAll('[data-exit]').forEach(function(b){b.onclick=close;});
    document.addEventListener('keydown',function(e){
        if(!active)return;
        e.stopImmediatePropagation();
        if(e.isComposing)return;
        if(e.key==='Escape'){e.preventDefault();close();return;}
        if(e.key==='Tab'){
            var focusable=Array.prototype.filter.call(box.querySelectorAll('input,button,select,summary'),function(el){return !el.disabled&&el.offsetWidth;});
            var first=focusable[0],last=focusable[focusable.length-1];
            if(e.target===(e.shiftKey?first:last)){e.preventDefault();(e.shiftKey?last:first).focus();}
            return;
        }
        var id=e.target.dataset && e.target.dataset.key;
        if(!id)return;
        e.preventDefault();
        if(e.repeat||e.metaKey)return;
        if(['Shift','Control','Alt','Meta'].indexOf(e.key)>=0){
            if(taps[id])e.target.dataset.modKey=e.key;
            return;
        }
        delete e.target.dataset.modKey;
        var code=e.code==='Slash'?'/':e.code.replace(/^(Key|Digit)/,'');
        var combo=(e.ctrlKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+code;
        assign(e.target,id,combo);
    },true);
    document.addEventListener('keyup',function(e){
        var el=e.target,id=el.dataset&&el.dataset.key;
        if(!active||!id||!taps[id]||!el.dataset.modKey||el.dataset.modKey!==e.key)return;
        e.preventDefault();e.stopImmediatePropagation();delete el.dataset.modKey;
        assign(el,id,e.key==='Control'?'Ctrl':e.key);
    },true);
    function assign(el,id,combo){
        if(!hot.binding(combo,taps[id])){status(taps[id]?'可用 Ctrl、Alt、Shift、空格、字母、数字、/ 或 F1 至 F11':'请使用 Ctrl 或 Alt 组合键，避开系统常用按键',true);return;}
        var other=conflict(id,combo,taps[id]||1);
        if(other){status('该组合已用于「'+hot.actions[other]+'」',true);return;}
        draft[id]=combo;el.blur();status('保存后生效。请避免与 Premiere 常用快捷键冲突');
    }
    function activate(name){
        if(name==='settings'){open();return;}
        if(active)return;
        if(name==='finder'){document.getElementById('atFindBtn').click();return;}
        var b=document.querySelector('.tab[data-tab="'+name+'"]');
        if(b)b.click();else if(window.__atSwitchTab)window.__atSwitchTab(name);
    }
    hot.listen('activateTool',function(m){
        if(lastId===m.id)return;
        if(m.action==='finderItem'&&window.__vhFinder){
            lastId=m.id;hot.notify('toolOpened',{id:m.id});if(!active)window.__vhFinder.activate(m.name);return;
        }
        if(!Object.prototype.hasOwnProperty.call(hot.actions,m.action))return;
        lastId=m.id;hot.notify('toolOpened',{id:m.id});activate(m.action);
    });
    hot.listen('keyStatus',function(m){if(active)status(m.text);else if(/占用|失败/.test(m.text))flash(m.text);});
    function shareTools(){if(window.__vhFinder)hot.notify('toolList',{items:window.__vhFinder.items()});}
    hot.listen('needTools',shareTools);
    window.addEventListener('load',function(){shareTools();hot.notify('panelReady',{});});
})();
