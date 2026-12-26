// 两个本地库只切换目录栏的可见性，不重建波形或改动试听和选区。
(function () {
    var choice;
    function dismiss() {
        if (choice) choice.remove();
        choice=null;
    }
    // 临时选轨只重试同一份声音与选段。宿主会再次检查工程、序列、播放头和完整区间。
    window.VHTrackChoice = function (target, file, result, again) {
        dismiss();
        if (!result || !result.choices || !result.choices.length || !target) return;
        var bar=choice=document.createElement('div');
        bar.className='vh-track-choice';
        bar.setAttribute('role','group');
        bar.setAttribute('aria-label','选择本次插入的空白音轨');
        var text=document.createElement('span');
        text.textContent=file+' · '+result.sec.toFixed(3)+' 秒';
        text.title=text.textContent;bar.appendChild(text);
        function button(label,fn) {
            var btn=document.createElement('button');
            btn.type='button';btn.textContent=label;btn.onclick=fn;bar.appendChild(btn);
        }
        result.choices.forEach(function (track) {
            button('插入 A'+(track+1),function () {
                if (choice!==bar) return;
                dismiss();
                again({track:track,sequenceID:result.sequenceID,owner:result.owner,expectSec:result.sec});
            });
        });
        button('取消',dismiss);
        var foot=target.parentNode;
        foot.parentNode.insertBefore(bar,foot);
    };
    document.addEventListener('vh:panelchange',dismiss);
    ['Sfx', 'Mllib'].forEach(function (key) {
        var button = document.getElementById('btn' + key + 'Tree');
        if (!button) return;
        var tree = document.getElementById(button.getAttribute('aria-controls'));
        var pref = 'vh.library.tree.' + key;
        var list = document.getElementById(key.toLowerCase() + 'List');
        if (!list || !tree) return;
        var redrawTimer;
        // WaveSurfer 默认按首次解码时的容器宽度绘制。切页或折叠侧栏后仅重绘可见波形。
        function fitWaves() {
            if (!list.clientWidth) return;
            list.querySelectorAll('.sfx-item,.mllib-item').forEach(function (row) {
                if (!row.__wsReady || !row.__ws) return;
                var drawer = row.__ws.drawer;
                if (drawer && drawer.getWidth() && drawer.width !== drawer.getWidth()) drawer.fireEvent('redraw');
            });
        }
        function queueRedraw() {
            clearTimeout(redrawTimer);
            redrawTimer = setTimeout(fitWaves, 60);
        }
        if (window.ResizeObserver) new ResizeObserver(queueRedraw).observe(list);
        else window.addEventListener('resize', queueRedraw);
        function sync(open) {
            button.setAttribute('aria-expanded', String(open));
            button.textContent = open ? '收起目录' : '展开目录';
            tree.hidden = !open;
            queueRedraw();
        }
        var saved='';
        try { saved=localStorage.getItem(pref)||''; } catch (e) {}
        function fitTree() { if(!saved) sync(window.innerWidth>=485); }
        if(saved) sync(saved!=='closed');else fitTree();
        window.addEventListener('resize',fitTree);
        button.addEventListener('click', function () {
            sync(tree.hidden);
            saved=tree.hidden?'closed':'open';
            try { localStorage.setItem(pref,saved); } catch (e) {}
        });
    });
})();
