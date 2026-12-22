// 短剧、独立本地视频共用识别队列和歌曲列表，本地片段不写入剧集缓存。
(function(){
    'use strict';
    var $=function(id){return document.getElementById(id);};
    var wrap=document.querySelector('#panel-bgm .bgm-wrap'), online=$('bgmV'), local=$('dramaVideo');
    var tabs=wrap.querySelectorAll('.drama-tabs button'),file=null, start=null,end=null,url='';
    var seriesTab=wrap.querySelector('.drama-tabs [data-view=series]');
    function pane(view){
        if(view==='series')seriesTab.hidden=false;
        if(view!=='local')local.pause();
        if(view!=='series'&&!$('bgmPlayerWrap').classList.contains('bgm-mini'))online.pause();
        if(view!=='browse'&&view!=='series'&&$('bgmPreviewWrap').style.display!=='none')$('btnBgmPreviewClose').click();
        if(view!=='desktop' && window.vhHongguo)window.vhHongguo.stop();
        wrap.dataset.view=view;
        tabs.forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.view===view));});
    }
    tabs.forEach(function(b){b.onclick=function(){pane(b.dataset.view);};});
    $('dramaBatch').appendChild($('btnBgmPickFile').parentElement);
    $('bgmProgress').appendChild($('btnBgmCancel'));
    wrap.insertBefore($('bgmProgress'),$('dramaLocal'));
    wrap.insertBefore($('bgmSearchWrap'),$('bgmHome'));
    wrap.insertBefore($('bgmPlayerWrap'),$('bgmSeriesWrap'));
    var batch=$('dramaOnlineBatch'), play=$('btnBgmPlayNow').parentElement;
    batch.parentElement.insertBefore(play,batch);
    $('dramaReturn').onclick=function(){
        $('bgmHome').hidden=false;$('bgmSearchWrap').style.display='none';this.hidden=true;
        $('bgmQuery').value='';$('bgmQuery').focus();
    };
    var info=document.createElement('details');
    info.className='drama-fold';info.innerHTML='<summary>简介与预览</summary>';
    var head=$('bgmSeriesHead');
    head.parentElement.insertBefore(info,head);info.appendChild(head);
    $('bgmQuery').addEventListener('input',function(){
        if(!this.value.trim()&&!$('dramaReturn').hidden)$('dramaReturn').click();
    });
    $('dramaLink').onclick=function(){
        var row=$('dramaShare');row.hidden=!row.hidden;
        this.setAttribute('aria-expanded',String(!row.hidden));
        if(!row.hidden)$('bgmShare').focus();
    };
    $('dramaIdentify').onclick=function(){$('bgmIdentifyFab').click();};
    $('btnBgmBack').addEventListener('click',function(){seriesTab.hidden=true;pane('browse');});
    window.__vhDramaSeek=function(p,t){
        if(!file||file.path!==p||t==null)return false;
        pane('local');local.currentTime=t;local.play().catch(function(){});return true;
    };
    $('dramaChoose').onclick=function(){$('dramaFile').click();};
    function clock(t){return Math.floor(t/60)+':'+('0'+Math.floor(t%60)).slice(-2)+'.'+Math.floor(t*10)%10;}
    function sync(){
        var ranged=start!=null||end!=null;
        var bad=ranged&&(start==null||end==null||end<=start);
        $('dramaRange').textContent=ranged?(start==null?'未设':clock(start))+' → '+(end==null?'未设':clock(end)):'整集';
        $('dramaRip').textContent=ranged?'识别选段配乐':'识别整集配乐';
        $('dramaRip').disabled=!file||bad||(ranged&&end-start<3);
        $('dramaIn').disabled=$('dramaOut').disabled=!file||!Number.isFinite(local.duration);
        $('dramaReset').disabled=!ranged;
        if(ranged&&!bad&&end-start<3){$('dramaNote').textContent='识曲需要至少 3 秒，请延长选段。';return;}
        $('dramaNote').textContent=bad?'请标记两个位置，终点应晚于起点。':ranged?
            '只识别选中的 '+(end-start).toFixed(1)+' 秒。':'可直接识别整集，也可在播放时标记片段。';
    }
    function clear(){start=end=null;sync();}
    $('dramaIn').onclick=function(){start=local.currentTime;sync();};
    $('dramaOut').onclick=function(){end=local.currentTime;sync();};
    $('dramaReset').onclick=clear;
    $('dramaFile').onchange=function(){
        if(!this.files.length)return;
        file=this.files[0];this.value='';
        if(url)URL.revokeObjectURL(url);
        url=URL.createObjectURL(file);
        $('dramaFilename').textContent=file.name;
        $('dramaEmpty').hidden=true;local.hidden=false;local.src=url;clear();
        local.play().catch(function(){});
    };
    local.onloadedmetadata=sync;
    local.onerror=function(){if(file)$('dramaNote').textContent='当前格式无法预览，可直接识别整集或改用 H.264 视频。';};
    local.onplay=function(){online.pause();};
    online.addEventListener('play',function(){local.pause();});
    $('dramaRip').onclick=function(){
        if(!file||!file.path){$('dramaNote').textContent='无法读取路径，请从 Premiere 面板重新选择文件。';return;}
        local.pause();
        window.__vhDramaRip(file.path,start,end);
    };
    document.addEventListener('vh:panelchange',function(e){
        if(e.detail!=='bgm'){if($('bgmPreviewWrap').style.display!=='none')$('btnBgmPreviewClose').click();local.pause();if(!$('bgmPlayerWrap').classList.contains('bgm-mini'))online.pause();}
    });
    window.addEventListener('unload',function(){if(url)URL.revokeObjectURL(url);});
    window.__vhDramaView=function(view,count){
        if(count!=null){
            $('dramaCount').textContent=count;
            $('dramaNoSongs').hidden=true;
        }
        if(view)pane(view);
    };
    sync();pane('browse');
})();
