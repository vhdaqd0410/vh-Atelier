"""在临时 Chrome/Edge 配置中测试真实剧本阅读器。仅用内存样本，不读用户剧本和缓存。"""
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
PAGE = r'''<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="connect-src 'none'">
<style>#panel-script{display:flex;flex-direction:column;width:400px;height:520px}</style>
<div id="panel-script"></div><p id="other">其他工作台</p><div id="atFinder" hidden></div>
<pre id="results"></pre>
<script>
const failures = [];
window.addEventListener('error', e => failures.push(e.message));
const sample = {ok:true, episodes:[1,2], lines:[]};
for (const episode of sample.episodes) {
    sample.lines.push({type:'ep_title', episode, text:'第' + episode + '集'});
    sample.lines.push({type:'dialogue', episode, text:'李明：回家吧。'});
    for (let i = 0; i < 30; i++) sample.lines.push({type:'action', episode, text:'他继续向前走。'});
}
const fakeModules = {
    fs: {
        existsSync: p => p.endsWith('docx_read.py') || p.endsWith('.json'),
        readFileSync: () => JSON.stringify({batch:{__2:{'李明：回家吧。':'出发'}}})
    },
    path: {join:(...args) => args.join('/'), basename:p => p},
    os: {homedir:() => ''},
    child_process: {execFile:(_exe, _args, _options, cb) => cb(null, JSON.stringify(sample), '')}
};
window.require = key => fakeModules[key];
let active = true, copied = [];
window.__atIsScriptGroupActive = () => active;
window.__copyText = value => copied.push(value);
// 显式调度鼠标抬起和滚动回调，不运行自动翻译或等待宿主定时器。
let pending = new Map(), timerId = 0;
window.setTimeout = (fn, delay) => { timerId++; if (!delay) pending.set(timerId, fn); return timerId; };
window.clearTimeout = id => pending.delete(id);
window.requestAnimationFrame = fn => setTimeout(fn, 0);
function flush() { pending.forEach(fn => fn()); pending.clear(); }
</script>
<script src="script.js"></script>
<script>
let passed = 0;
function ok(label, value) { if (value) passed++; else failures.push(label); }
const $ = selector => document.querySelector(selector);
const reader = () => $('#scriptReaderBox');
const status = () => $('#scriptReaderBox [role="status"]').textContent;
function key(node, name, opts) {
    node.dispatchEvent(new KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true,...opts}));
}
function search(value) {
    const inp = $('#scriptReaderBox input');
    inp.value = value;
    inp.dispatchEvent(new Event('input', {bubbles:true}));
    flush();
}
function select(node, end=node) {
    const range = document.createRange();
    range.setStart(node.firstChild,0);
    range.setEnd(end.firstChild,2);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    node.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
    flush();
}
(async function () {
try {
    const api = window.__vhScript;
    await api.loadScriptDocx('示例.docx', '测试');
    flush();
    const input = $('#scriptReaderBox input');
    const first = $('.scr-ept'), body = first.parentNode;
    const second = $('.scr-ept[data-ep="2"]');
    search('2');
    const y = body.scrollTop;
    ok('数字跳集并显示提示', y > 0 && Math.abs(second.getBoundingClientRect().top - body.getBoundingClientRect().top - 6) < 2 && status().includes('2'));
    search('1');
    search('第 2 集');
    ok('带单位的集号定位一致', body.scrollTop === y && api.getReadingScript().ep === 2 && status().includes('2'));
    ok('跳集不重绘全文', first === $('.scr-ept'));
    const sidebar = body.previousElementSibling;
    sidebar.firstElementChild.click();
    ok('左栏返回全部从顶部开始', body.scrollTop === 0 && first === $('.scr-ept'));
    sidebar.lastElementChild.click();
    ok('左栏选集不重绘且定位一致', body.scrollTop === y && first === $('.scr-ept'));
    input.dispatchEvent(new CompositionEvent('compositionstart'));
    search('hui');
    key(input, 'Enter');
    key(input, 'Escape', {isComposing:true});
    ok('输入法组词中不跳转或退出', input.value === 'hui' && first === $('.scr-ept'));
    input.value = '回家';
    input.dispatchEvent(new CompositionEvent('compositionend'));
    flush();
    ok('两个台词命中', status().includes('1/2'));
    key(input, 'Enter');
    ok('回车到下一处', status().includes('2/2') && document.querySelectorAll('.scr-hl-cur').length === 1);
    key(input, 'Enter');
    ok('末尾循环', status().includes('1/2'));
    key(input, 'Enter', {shiftKey:true});
    ok('反向循环', status().includes('2/2'));
    search('译');
    ok('排除隐藏翻译按钮', !$('.scr-hl') && status() === '无命中');
    search('出发');
    $('#scriptReaderBox button[title*="命中行"]').click();
    ok('只看命中保留译文结果', status().includes('1/1') && $('.scr-zh .scr-hl'));
    search('第 2 集');
    ok('过滤状态跳集重新显示全文', body.scrollTop === y && !$('.scr-hl') && $('.scr-ept'));
    search('回家');
    key(input, 'Escape');
    ok('Esc 仅清空搜索', reader() && !input.value && !$('.scr-hl'));
    active = false;
    key(document.body, 'Escape');
    ok('切到其他工作台后 Esc 不清空续读', reader() && api.getReadingScript().path === '示例.docx');
    select($('#other'));
    ok('其他面板不显示剧本复制菜单', !$('.scr-selmenu'));
    active = true;
    $('#atFinder').hidden = false;
    key(document.body, 'Escape');
    $('#atFinder').hidden = true;
    ok('工具搜索优先', reader());
    select($('.scr-sp'), $('#other'));
    ok('跨面板选区不弹菜单', !$('.scr-selmenu'));
    select($('.scr-sp'));
    ok('正文选区显示复制菜单', $('.scr-selmenu'));
    key(document.body, 'Escape');
    ok('Esc 只关闭选区菜单', reader() && !$('.scr-selmenu'));
    select($('.scr-sp'));
    $('.scr-selmenu button').click();
    ok('选区复制', copied.join('') === '回家');
    function allowThisScript(){
        $('#scriptReaderBox button[title*="翻译通道"]').click();
        $('[role="dialog"] select').value = 'ai';
        $('[data-script-save]').click();
    }
    let sendPartial, localDirection, destination='https://example.invalid · A';
    window.__vhLocalTr={translateOne:async(src,to)=>{localDirection=to;return 'Go home.';}};
    window.__vhAiName = {
        configured: () => true,
        destination: () => destination,
        freeTranslateFast: (src, target, cb) => { sendPartial = cb; return new Promise(() => {}); }
    };
    select($('.scr-sp'));
    $('.scr-selmenu button:last-child').click();
    await Promise.resolve();
    ok('已配置 AI 仍默认本机中译英', !sendPartial && localDirection==='en');
    key(document.body, 'Escape');
    allowThisScript();
    select($('.scr-sp'));
    $('.scr-selmenu button:last-child').click();
    key(document.body, 'Escape');
    sendPartial('迟到的译文');
    ok('Esc 关闭译文后迟到的回调不再弹出', reader() && !$('.tb-text').getClientRects().length);
    destination = 'https://example.invalid · B';
    $('#scriptReaderBox button[title*="翻译通道"]').click();
    ok('服务变化取消旧选择', $('[role="dialog"] select').value==='local');
    key(document.activeElement, 'Escape');
    ok('Esc 只关闭翻译通道弹窗', reader() && !$('[role="dialog"]'));
    await api.loadScriptDocx('第二份.docx', '测试');
    flush();
    $('.scr-sp').dispatchEvent(new MouseEvent('dblclick', {bubbles:true}));
    ok('换本后双击只复制一次', copied.length === 2 && copied[1] === '回家吧。');
    ok('换本后续读位置属于新剧本', api.getReadingScript().path === '第二份.docx');
    // 有一条跨集重复的台词，每集另有唯一台词。仅捕获本地请求参数，不连接翻译接口。
    sample.lines = sample.episodes.flatMap(episode => [
        {type:'ep_title', episode, text:'第' + episode + '集'},
        {type:'dialogue', episode, text:'Lee: Please wait.'},
        {type:'dialogue', episode, text:episode === 1 ? 'Lee: OnlyOne' : 'Lee: OnlyTwo'},
        ...Array.from({length:30}, () => ({type:'action', episode, text:'他继续向前走。'}))
    ]);
    fakeModules.fs.readFileSync = () => '{}';
    const sent = [];
    window.__vhAiName = {
        configured: () => true,
        translate: () => ({then(resolve) { resolve('请稍等'); return {catch(){}}; }}),
        destination: () => destination,
        translateBatch: lines => { sent.push(...lines); return new Promise(() => {}); }
    };
    await api.loadScriptDocx('英文剧本.docx', '测试');
    flush();
    ok('换剧本恢复本机翻译', $('#scriptReaderBox button[title*="翻译通道"]').textContent==='本机翻译');
    allowThisScript();
    search('1');
    $('.scr-trn').click();
    search('2');
    ok('跳集后同句译文可见', document.querySelectorAll('.scr-zh').length === 2);
    search('1');
    search('OnlyOne');
    $('#scriptReaderBox button[title*="命中行"]').click();
    const translate = Array.from(reader().querySelectorAll('button')).find(b => b.textContent.includes('翻译台词'));
    search('NoHits');
    translate.click();
    ok('搜索无结果不提交翻译', sent.length === 0);
    search('OnlyTwo');
    translate.click();
    ok('过滤后换词仅翻译新命中所属集', sent.includes('OnlyTwo') && !sent.includes('OnlyOne') && sent.length === 2);
    key(document.body, 'Escape');
    ok('Esc 正常退出并清除续读', $('#scriptHomeBox') && !reader() && !api.getReadingScript());
} catch (err) { failures.push(err.stack); }
$('#results').textContent = JSON.stringify({passed,failures});
})();
</script>'''


def main():
    candidates = [Path(os.environ.get(base, '')) / rel
                  for base in ('ProgramFiles', 'ProgramFiles(x86)')
                  for rel in ('Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe')]
    chrome = next((p for p in candidates if p.is_file()), None) or shutil.which('chromium')
    if not chrome:
        print('缺少 Chrome/Edge，跳过剧本导航浏览器验证。')
        return 0
    with tempfile.TemporaryDirectory(prefix='vh_script_nav_', ignore_cleanup_errors=True) as tmp:
        path = Path(tmp)
        shutil.copyfile(ROOT / 'js' / 'script.js', path / 'script.js')
        page = path / 'test.html'
        page.write_text(PAGE, encoding='utf-8')
        run = subprocess.run([str(chrome), '--headless=new', '--disable-gpu', '--no-first-run',
                              '--disable-background-networking', '--allow-file-access-from-files',
                              '--user-data-dir=' + str(path / 'profile'), '--dump-dom', page.as_uri()],
                             capture_output=True, encoding='utf-8', errors='replace', timeout=35)
    match = re.search(r'<pre id="results">(.+?)</pre>', run.stdout)
    if run.returncode or not match:
        print('剧本浏览器测试没有返回结果', run.stderr[-500:])
        return 1
    result = json.loads(html.unescape(match.group(1)))
    print('剧本导航通过', result['passed'], '项')
    for failure in result['failures']:
        print('[FAIL]', failure)
    return int(bool(result['failures']))


if __name__ == '__main__':
    sys.exit(main())
