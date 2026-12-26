"""隔离的 Chrome 渲染测试，只加载本机导航、时间线、进度与授权页，所有请求均由内存样例接管。"""
import html
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
ROOT = Path(__file__).resolve().parent.parent
# 模拟宿主和工作台。所有操作只记入内存，不启动服务。
MOCK = r'''
<script>
const calls = window.mockCalls = [], errors = window.mockErrors = [];
window.addEventListener('error', e => errors.push(e.message));
window.CSInterface = function () {
    this.registerKeyEventsInterest = keys => window.keys = JSON.parse(keys);
    this.evalScript = (code, cb) => {
        calls.push(code);
        cb('OK:' + JSON.stringify({seq:'第 1 集', selCount:2, fmt:{width:1080,height:1920,fps:25}, list:['剪辑','音频']}));
    };
};
window.require = name => ({
    fs: {existsSync:()=>true, readFileSync:()=>'api_secret: demo'},
    path: {join:(...s)=>s.join('/')}, os: {homedir:()=>'',tmpdir:()=>''}
})[name];
window.XMLHttpRequest = class {
    open(method, url) { this.url = url; }
    setRequestHeader() {}
    send() {
        calls.push(this.url);
        const projects = [
            {name:'第 01 部 雨', custom_status:'审核中', current_episodes:1, total_episodes:2},
            {name:'第 02 部 晴', custom_status:'剪辑中', current_episodes:0, total_episodes:2}
        ];
        this.status = 200;
        this.readyState = 4;
        this.responseText = JSON.stringify({ok:true, editor:'示例', mine:{'第 01 部 雨':{eps:1,total:2}},
            sections:[{key:'group_active',projects}],results:{}});
        this.onreadystatechange();
    }
};
</script>
<script src="main.js"></script><script src="workbench.js"></script>
<script src="timeline-bar.js"></script><script src="progress.js"></script><script src="customer-manager.js"></script>
'''
PROBE = r'''
<!doctype html><meta charset="utf-8">
<pre id="report"></pre>
<iframe id="stage" height="610" src="panel.html"></iframe>
<script>
const stage = document.getElementById('stage');
stage.onload = async () => {
    const win = stage.contentWindow, doc = win.document;
    const $ = s => doc.querySelector(s), all = s => [...doc.querySelectorAll(s)];
    const click = s => $(s).click();
    const key = (s,k,opts={}) => $(s).dispatchEvent(new win.KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true,...opts}));
    const query = t => { $('#atQuery').value=t; $('#atQuery').dispatchEvent(new win.Event('input')); };
    let passed = 0;
    const fails = [];
    function check(ok, label) { if (ok) passed++; else fails.push(label); }
    try {
        check(new Set(all('[id]').map(e=>e.id)).size===all('[id]').length, 'DOM id 唯一');
        check($('#tlStatusText').textContent.includes('第 1 集'), '序列状态');
        check(all('.prg-item').length===2 && $('.prg-item').dataset.proj.includes('02'), '项目渲染与排序');
        check(win.mockCalls.some(c=>c.includes('episodes_status_batch')), '列表就绪后自动扫描');
        for(const width of [300,320,375,400,540,820,1080]) {
            stage.width=width;
            win.__atSwitchTab('admin');
            const switchHeight=$('#cmSwitch').offsetHeight;
            check(switchHeight>0 && switchHeight<=40, width+' 管理入口仅占一行');
            check($('#cmRoot').offsetHeight >= $('.cm-layout').clientHeight-42, width+' 客户管理填满剩余高度');
            check($('#cmRoot').scrollWidth <= $('#cmRoot').clientWidth+1 && $('#cmPassword').type==='password',width+' 授权登录不横溢');
            check(!!$('#atHealth'),'主版提供使用体检入口');
            click('.ws-group[data-group="progress"]');
            check(doc.documentElement.scrollWidth <= win.innerWidth, width+' 进度页不横溢');
            check(!$('.ws-subtabs[data-group="progress"]').offsetHeight, '隐藏重复的单功能栏');
            check($('.sub').getBoundingClientRect().top >= $('.top-head').getBoundingClientRect().bottom, '序列栏不被遮盖');
            click('.ws-group[data-group="audio"]');
            for (const task of ['split','score','fx','voice']) {
                click('[data-sound="'+task+'"]');
                const controls=all('.top-head > button,.tl-btn,.ws-group,#soundTasks button,.sound-options:not([hidden]) .tab');
                const bad=controls.filter(b=>b.scrollWidth > b.clientWidth+1 || b.scrollHeight > b.clientHeight+1 || !b.offsetHeight);
                check(!bad.length, width+' 控件溢出 '+bad.map(b=>b.textContent.trim()).join(','));
                check(all('.sound-options:not([hidden])').length===1 && $('.sound-options:not([hidden])').dataset.tools===task, '只显示当前任务');
                check(doc.documentElement.scrollWidth <= win.innerWidth, width+' '+task+' 不横溢');
            }
            click('#atFocus');
            check(!$('.ws-groups').offsetHeight && $('#soundTasks').offsetHeight && $('#atHeading').textContent===$('.sound-options .tab.active').textContent,'专注模式保留可见的声音任务');
            click('#atFocus');
            check(!!$('.ws-groups').offsetHeight,'专注模式可恢复');
            check(doc.documentElement.scrollWidth <= win.innerWidth, width+' 声音页不横溢');
            for (const id of ['colorxml','clone','breeze','subtitle','voiceconv','musiclib','sfx']) {
                win.__atSwitchTab(id);
                check(doc.documentElement.scrollWidth <= win.innerWidth, width+' '+id+' 面板不横溢');
            }
            win.__atSwitchTab('separate');
        }
        click('#tlDelKeyAll');
        const deletions=()=>win.mockCalls.filter(s=>s==='tlDeleteKeyframes()').length;
        check(!deletions(),'首次点击不删除');
        key('#tlDelKeyAll','Escape');
        click('#tlDelKeyAll');
        check(!deletions(),'Esc 取消确认');
        click('#tlDelKeyAll');
        check(deletions()===1,'两次确认只执行一次');
        click('#atTimelineToggle');
        check(!$('#tlBar').offsetHeight && !!$('#tlStatusText').offsetHeight, '工具折叠保留序列状态');
        click('#atMoreBtn');
        check($('#btnAbout').offsetWidth>0,'更多菜单可用');
        key('#atMoreBtn','Escape');
        check($('#atMore').hidden,'Esc 关闭菜单');
        key('body','/',{altKey:true,code:'Slash'});
        const expectedTools=all('.ws-group').flatMap(group=>{
            const tabs=all('.ws-subtabs[data-group="'+group.dataset.group+'"] .tab');
            return tabs.length?tabs.map(btn=>btn.dataset.tab):[group.dataset.group];
        }).concat('modelManager','episode','health');
        const actualTools=all('#atResults [role="option"]').map(el=>el.id.replace(/^atResult-/,''));
        check(doc.activeElement===$('#atQuery') && expectedTools.length===31 &&
              JSON.stringify(actualTools.sort())===JSON.stringify(expectedTools.sort()),'快捷键和全部入口');
        query('不存在的词');
        key('#atQuery','Enter');
        check(!$('#atFinder').hidden && !$('#atResults [role="option"]'),'无结果不误跳');
        query('字幕');
        const before=$('#atQuery').getAttribute('aria-activedescendant');
        key('#atQuery','ArrowDown');
        check(before!==$('#atQuery').getAttribute('aria-activedescendant'),'方向键选项');
        query('SFX');
        key('#atQuery','Enter',{isComposing:true});
        check(!$('#atFinder').hidden,'输入法不误跳');
        key('#atQuery','Enter');
        check($('#atFinder').hidden && $('#panel-sfx').offsetHeight>0 && win.keys.length===4,'音效快捷键');
        click('.ws-group[data-group="progress"]');
        check(win.keys.length===1, '切出音效库释放宿主快捷键');
        click('.ws-group[data-group="audio"]');
        check($('.tab.active').dataset.tab==='sfx','记住子面板');
        click('#atFindBtn');
        query('项目进度');
        click('#atResults [role="option"]');
        check($('.ws-group.active').dataset.group==='progress', '查找结果点击打开');
        $('#prgSearch').value='01 雨';
        key('#prgSearch','Enter');
        click('#prgFilterMine');
        check(all('.prg-item').length===1 && !$('#prgReset').hidden, '联合筛选');
        $('#prgFilterState').value='剪辑中';
        $('#prgFilterState').dispatchEvent(new win.Event('change'));
        check(!!$('.prg-empty') && $('#prgActiveCount').textContent.includes('0 / 2'), '筛选为空');
        click('#prgReset');
        check(all('.prg-item').length===2 && $('#prgReset').hidden && !$('#prgSearch').value, '清空筛选');
        stage.width=1132;
        stage.height=1101;
        win.__atSwitchTab('admin');
        win.dispatchEvent(new win.Event('resize'));
        check($('#cmRoot').getBoundingClientRect().top-$('.cm-layout').getBoundingClientRect().top<=40, '高面板客户管理紧邻顶部');
        check($('#cmRoot').offsetHeight>=800, '高面板完整利用可用空间');
        const previous=win.require,actions=[];
        const record=(id,left,status,trial=false)=>({
            id,email:id+'@example.invalid',nickname:id,status,revision:'example',devices:[],tickets:[],
            license:{plan:'年度',state:'active',trial,plugins:['pr'],note:'剪辑 '+id,maxDevices:2,
                expiresAt:left?Date.now()+left*86400000:0}
        });
        const users=[record('试用',2,'active',true),record('已到期',-2,'active'),record('长期',0,'active'),record('停用',3,'disabled')];
        users[0].tickets.push({id:'feedback',title:'示例',body:'如何使用',created:Date.now(),kind:'咨询',status:'待回复'});
        win.process={env:{}};
        win.require=name=>name.endsWith('client.cjs')?{request:async(route,payload,token)=>{
            actions.push(route);
            if(route==='/manage/login')return {token:'sandbox'};
            if(token!=='sandbox')throw Error('测试登录失效');
            return {users,products:[{id:'pr',label:'Premiere Pro'}],canPublish:false,canEditNote:false};
        }}:previous(name);
        $('#cmPassword').value='sample';
        $('#cmRoot form').requestSubmit();
        for(let i=0;i<12&&$('#cmRoot').hasAttribute('aria-busy');i++)await Promise.resolve();
        check(all('.cm-user').length===4&&all('.cm-metric').length===4,'客户总览与筛选');
        click('.cm-metric[data-filter=soon]');
        check(all('.cm-user').length===1 && $('.cm-user .cm-name').textContent==='试用','近期到期排除停用、长期与过期');
        click('.cm-metric[data-filter=todo]');
        check(all('.cm-user').length===1,'只列待回复客户');
        for(const w of [300,365,510,740,1100]){
            stage.width=w;
            check($('#cmRoot').scrollWidth<=$('#cmRoot').clientWidth+1 && $('.cm-user').offsetWidth>0,w+' 客户列表适配');
        }
        click('.cm-user');
        check(!!$('.cm-license')&&!!$('.cm-devices')&&!!$('.cm-tickets textarea'),'授权、设备与回复');
        check($('.cm-license input[placeholder^=填写客户来源]').readOnly,'只读网关禁止编辑备注');
        win.confirm=()=>false;
        click('.cm-access-control .cm-warn');
        click('.cm-back');
        check($('.cm-metric[data-filter=todo]').getAttribute('aria-pressed')==='true','返回名单延续筛选');
        click('.cm-nav button');
        check($('.cm-publish .cm-primary').disabled,'公告预览权限');
        check(actions.join(',')==='/manage/login,/manage/overview','取消和预览均不发出写请求');
        click('.cm-nav button:last-child');
        check(!!$('#cmPassword')&&!$('.cm-user'),'退出清空客户视图');
        win.require=previous;
        for (const tab of all('.ws-subtabs .tab').map(el=>el.dataset.tab).concat('admin','shenpian')) {
            win.__atSwitchTab(tab);
            const panel=$('#panel-'+(tab==='separate'?'sep':tab.startsWith('ac-')?'audiocpp':tab));
            check(panel && win.getComputedStyle(panel).display!=='none' && !panel.classList.contains('at-pane-hidden'),tab+' 面板可见');
        }
        fails.push(...win.mockErrors);
    } catch(e) { fails.push(e.stack); }
    document.getElementById('report').textContent=JSON.stringify({passed,fails});
};
</script>'''


def run_panel(mock, probe, scripts, label):
    candidates = [Path(os.environ.get(base, '')) / rel
                  for base in ('ProgramFiles', 'ProgramFiles(x86)')
                  for rel in ('Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe')]
    chrome = next((p for p in candidates if p.is_file()), None) or shutil.which('chromium')
    if not chrome:
        print('未找到 Chrome 或 Edge，无法运行工作台测试')
        return 1
    with tempfile.TemporaryDirectory(prefix='vh_ui_', ignore_cleanup_errors=True) as tmp:
        folder = Path(tmp)
        for name in scripts:
            shutil.copy(ROOT / 'js' / (name + '.js'), folder)
        shutil.copytree(ROOT / 'css', folder / 'css')
        source = (ROOT / 'index.html').read_text(encoding='utf-8')
        markup, split, _ = source.partition('<script src="js/CSInterface.js">')
        assert split and 'js/workbench.js' in source
        (folder / 'panel.html').write_text(markup + mock + '</body></html>', encoding='utf-8')
        page = folder / 'test.html'
        page.write_text(probe, encoding='utf-8')
        output = subprocess.run([str(chrome), '--headless=new', '--disable-gpu', '--no-first-run',
                                 '--disable-background-networking', '--allow-file-access-from-files',
                                 '--user-data-dir=' + str(folder / 'profile'), '--dump-dom', page.as_uri()],
                                capture_output=True, encoding='utf-8', errors='replace', timeout=40)
    match = re.search(r'<pre id="report">(.+?)</pre>', output.stdout)
    if not match or output.returncode:
        print('无渲染结果', output.stderr[-500:])
        return 1
    result = json.loads(html.unescape(match.group(1)))
    print(label + '验证通过', result['passed'], '项')
    for fail in result['fails']:
        print('[FAIL]', fail)
    return int(bool(result['fails']))


if __name__ == '__main__':
    sys.exit(run_panel(MOCK, PROBE, ('main', 'workbench', 'timeline-bar', 'progress','customer-manager'), '工作台'))
