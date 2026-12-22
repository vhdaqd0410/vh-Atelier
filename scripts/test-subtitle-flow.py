"""字幕识别回归。加载真实面板和工具函数，序列、磁盘、进程、翻译、PR 全部隔离。"""
import html
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

sys.stdout.reconfigure(encoding='utf-8', errors='replace')
ROOT = Path(__file__).resolve().parents[1]
MOCK = r'''
<script src="host.js"></script><script>
window.mock = { jobs: [], scripts: [], errors: [], files: new Map(), active: 0, calls: [], missing: false };
const m = window.mock;
window.addEventListener('error', e => m.errors.push(e.message));
window.confirm = () => false;
window.SystemPath = {EXTENSION:'extension'};
function testSequence(i) {
    const item = {
        name:'片段'+i, projectItem: {getMediaPath:()=>'mock.wav'},
        inPoint:{seconds:1}, outPoint:{seconds:i ? 3:9}, start:{seconds:1}, end:{seconds:5},
        getSpeed:()=>i ? 0.5:2, isSpeedReversed:()=>i ? 1:0
    };
    const tracks = {numTracks:1, 0:{clips:{numItems:1,0:item}}};
    return {name:'第 0'+(i+1)+' 集', sequenceID:'sequence'+i, end:{seconds:90},
        getInPoint:()=>i ? 3.5:2, getOutPoint:()=>i ? 4.5:3.5,
        audioTracks:i ? {numTracks:0} : tracks, videoTracks:i ? tracks : {numTracks:0}};
}
window.app = {project: {sequences:{0:testSequence(0),1:testSequence(1),numSequences:2}}};
window.CSInterface = function () {
    this.getSystemPath = () => 'mock';
    this.evalScript = (script, cb) => {
        m.scripts.push(script);
        if (script.includes('wsGetAllSequencesStr')) {
            const sequences = Array.from({length: 7}, (_, i) => ({
                name:'第 0'+(i+1)+' 集'+(i===1 ? ' 超长序列'.repeat(13) : ''),
                end:90, sequenceID:'sequence'+i, active:i===m.active
            }));
            cb(JSON.stringify({sequences}));
        } else if (script.includes('wsGetSequenceClips')) {
            if (script.includes('sequence2')) cb(JSON.stringify({error:'没有设置入点'}));
            else if (script.includes('"inout"')) cb(wsGetSequenceClipsRangeStr(
                ...JSON.parse('['+script.slice(script.indexOf('(')+1,-1)+']')));
            else cb(JSON.stringify({clips:[{inPoint:1,duration:4,mediaPath:'mock.wav',seqStart:1}]}));
        } else if (script.includes('wsWriteBackStr')) cb('{"ok":true,"fileName":"mock.srt"}');
        else throw Error(script);
    };
};
const fs = {
    existsSync: p=>!p.includes('whisper-cli') && !p.includes('runtime') && !(m.missing && p.includes('model.bin')),
    statSync: ()=>({size:1}), readdirSync:()=>[],
    readFileSync: p=>m.files.get(p), writeFileSync: (p,s)=>m.files.set(p,s), unlinkSync: p=>m.files.delete(p)
};
const processes = {
    spawnSync: ()=>({status:0,stdout:'OK'}),
    execFile(exe, args, opts, cb) {
        const proc={exe,args,cb,stderr:{on:(name,fn)=>proc.report=fn},
            kill(){ m.killed=true; m.jobs.shift(); cb(Error('已取消')); }};
        m.calls.push(args);
        m.jobs.push(proc);
        return proc;
    }
};
window.require = name => ({fs, path:{join:(...s)=>s.join('/'),dirname:()=>''},
    os:{homedir:()=>'',tmpdir:()=>'mock'}, child_process:processes})[name];
window.__translateBridge = {runTranslate: (src,mode,progress,done)=>{ m.translate=()=>done(null,{outSubs:src,failCount:0}); }};
localStorage.setItem('vh_sub_lang_v1','ja');
document.getElementById('panel-subtitle').style.display = 'block';
</script>
<script src="utils.js"></script><script src="subtitle.js"></script>
'''

PROBE = r'''<!doctype html><meta charset="utf-8"><pre id="report"></pre>
<iframe id="stage" width="320" height="700" src="panel.html"></iframe>
<script>
const stage=document.querySelector('#stage');
stage.onload=()=>{
    const w=stage.contentWindow, d=w.document, m=w.mock;
    const $=s=>d.querySelector(s), click=s=>$(s).click(), fire=(el,name)=>el.dispatchEvent(new w.Event(name,{bubbles:true}));
    const change=(id,v,ev='change')=>{ $(id).value=v; fire($(id),ev); };
    const query=v=>change('#wsSeqQuery',v,'input');
    const fails=[];
    let passed=0;
    function check(ok,label){if(ok) passed++; else fails.push(label);}
    function layout() {
        for(const width of [300,320,400,540,820]){
            stage.width=width;
            const panel=$('#panel-subtitle');
            check(panel.scrollWidth<=panel.clientWidth && panel.getBoundingClientRect().right<=width, width+' 面板宽度');
            const overflow=[...panel.querySelectorAll('button,.card,#seqList,#resultSummary,#subtitleList')]
               .filter(b=>b.offsetWidth && b.scrollWidth>b.clientWidth+1);
            check(!overflow.length,width+' 按钮或面板溢出 '+overflow.map(b=>b.id||b.className).join(','));
        }
    }
    function step(empty=false) {
        const j=m.jobs.shift(), a=j.args;
        const segments=empty?[]:[{text:'Hello',start:1,end:2},{text:'World',start:3,end:4}];
        if(a.includes('--out')) m.files.set(a[a.indexOf('--out')+1],JSON.stringify({ok:true,segments,device:'cpu'}));
        if(a.includes('--multi')) {
            const tasks=JSON.parse(m.files.get(a[2]));
            m.files.set(a[3],JSON.stringify(Object.fromEntries(tasks.map(t=>[t.id,segments]))));
        }
        j.cb(null,'','');
        return a;
    }
    try {
        check($('#selLang').value==='ja' && $('#selModel').value==='fw-medium','保留原语言配置');
        check($('#wsSeqCount').textContent==='1 / 7','初始化选中当前');
        query('02');
        click('#btnToggleAll');
        check($('#wsSeqCount').textContent==='2 / 7' && !$('#wsSeqNote').hidden,'匹配全选不丢其它勾选');
        click('#btnRefreshSeq'); w.__subtitleOnShow();
        check($('#wsSeqCount').textContent==='2 / 7','刷新和切换面板不丢批量选择');
        query('03');
        click('#btnToggleAll'); query('');
        change('#selLang','zh');
        check($('#selModel').value==='funasr-zh' && $('#wsAdvanced').hidden,'中文引擎与有效参数');
        change('#selModel','fw-small'); change('#selLang','en');
        check($('#selModel').value==='fw-medium' && $('#selModel [value=funasr-zh]').disabled,'非中文不误选中文引擎');
        change('#selLang','zh'); check($('#selModel').value==='fw-small','语言分别记住模型');
        change('#selLang','en'); change('#selRange','inout');
        click('#wsAdvanced summary');
        change('#inpGap','-1','input'); click('#btnBatch');
        check(!m.jobs.length && $('#wsStatus').className==='err','无效阈值拦截');
        click('[data-ws-gap="0.3"]'); layout();
        m.files.set('mock/ws_subtitle/mix_other.wav','sentinel');
        click('#btnBatch'); click('#btnBatch');
        check(m.jobs.length===1 && m.jobs[0].args[0]==='-c' && $('#btnBatch').disabled,'异步检查引擎且防连点');
        step();
        check(m.scripts.some(s=>s.includes('wsGetSequenceClipsRangeStr') && s.includes('inout')),'入出点范围');
        check($('#selLang').disabled && $('#btnToggleAll').disabled && $('#btnStop').offsetWidth,'识别中锁定配置');
        const legacy=JSON.parse(w.wsGetSequenceClipsRangeStr('sequence0','inout'));
        check(legacy.clips[0].duration===8 && !legacy.clips[0].timing && !('inSec' in legacy),'其它模块保留原区间协议');
        const mix1=step();
        check(mix1[1]==='3.000' && mix1[3]==='3.000' && mix1.join(' ').includes('atempo=2.00000000,atrim=duration=1.500000')
            && mix1.join(' ').includes('adelay=2000'),'双倍速片段按 I/O 精裁并保留时间轴偏移');
        const fw=step();
        check(fw[fw.indexOf('--gap')+1]==='0.3' && fw[fw.indexOf('--device')+1]==='cuda','气口和 GPU 真实传参');
        const mix2=step();
        check(mix2[1]==='1.250' && mix2[3]==='0.500' && mix2.join(' ').includes('areverse,atempo=0.50000000')
            && mix2.join(' ').includes('adelay=3500'),'倒放慢速视频读取源片段并使用真实时间轴终点');
        step();
        check($('#wsResultMeta').textContent.includes('2 / 3') && $('.err-why').textContent.includes('入点'),'部分失败计入汇总');
        check(m.files.size===1 && m.files.get('mock/ws_subtitle/mix_other.wav')==='sentinel','只清理本批次文件');
        check($('#wsStatus').className==='err' && $('#wsCurrentName').textContent.includes('CPU'),'显示部分失败及实际设备');
        layout();
        click('.subtitle-item .x');
        const input=$('.edit-input');
        input.value='中';
        input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',isComposing:true}));
        check($('.edit-input')===input,'输入法选字不提交');
        input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape'}));
        check($('.subtitle-item .x').textContent==='Hello','Esc 撤销编辑');
        click('.subtitle-item .x'); $('.edit-input').value='新台词'; $('.edit-input').blur();
        check(w.__subtitleBridge.getCurrent().subtitles[0].text==='新台词','校对桥读取手动改字');
        click('#btnTranslate');
        click('#resultSummary [data-index="2"]');
        m.translate();
        check(m.scripts.at(-1).includes('wsWriteBackStr("sequence0")'),'翻译中切集仍回写原序列');
        click('#btnWriteBack');
        check(m.scripts.at(-1).includes('wsWriteBackStr("sequence1")'),'回写选中序列');
        click('.subtitle-item .del');
        check($('.sel .ok-tag').textContent.includes('1 条'),'删除同步结果条数');
        m.active=1; click('#wsCurrentSeq');
        check($('#seqList input:checked').dataset.id==='sequence1','只选当前重新读取宿主');
        const track=w.app.project.sequences[1].videoTracks[0].clips[0];
        track.getSpeed=()=>1; click('#btnBatch');
        check(!m.jobs.length && $('#wsStatus').textContent.includes('变速时间'),'时长与速度矛盾时不猜测曲线');
        track.getSpeed=()=>0.5;
        click('#btnBatch'); step(); click('#btnStop');
        check(m.killed && !$('#btnBatch').disabled && $('#wsStatus').textContent.includes('已停止'),'停止只结束当前识别进程');
        click('#btnBatch'); step(); step(true);
        check(!w.__subtitleBridge.getCurrent() && $('#wsResultEditor').hidden,'停止后一次点击重跑，空结果不误报');
        change('#selLang','zh'); change('#selModel','funasr-zh');
        change('#selRange','selection'); click('#btnBatch'); step();
        m.jobs[0].report('PROGRESS 1/1');
        check($('#wsPercent').textContent==='25%' && $('#wsPhase').textContent==='语音识别' &&
              $('#wsProgressFill').parentElement.getAttribute('aria-valuenow')==='25','总体进度、无障碍读数与阶段一致');
        check($('#wsProgressFill').style.width==='25%','开始第一条中文识别时未误报完成');
        step();
        check(w.__subtitleBridge.getCurrent().seqId==='sequence1','中文批次返回');
        click('#btnDiag');click('#btnDlClose');
        check(!$('#dlBox').offsetHeight,'自检报告可关闭');
        change('#selLang','en'); m.missing=true; click('#btnBatch');
        check(!$('#btnBatch').disabled && !m.jobs.length && $('#wsStatus').textContent.includes('取消'),'取消下载后解锁');
    } catch(e){ fails.push(e.stack); }
    if(m) fails.push(...m.errors);
    document.querySelector('#report').textContent=JSON.stringify({passed,fails});
};
</script>'''


def main():
    candidates = [Path(os.environ.get(base, '')) / rel
                  for base in ('ProgramFiles', 'ProgramFiles(x86)')
                  for rel in ('Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe')]
    chrome = next((p for p in candidates if p.is_file()), None) or shutil.which('chromium')
    if not chrome:
        print('未找到 Chrome 或 Edge')
        return 1
    with tempfile.TemporaryDirectory(prefix='vh_sub_', ignore_cleanup_errors=True) as tmp:
        folder = Path(tmp)
        for name in ('utils.js', 'subtitle.js'):
            shutil.copy(ROOT / 'js' / name, folder)
        shutil.copytree(ROOT / 'css', folder / 'css')
        host, split, _ = (ROOT / 'jsx' / 'host.jsx').read_text('utf-8').partition('function vcFindSequence(')
        assert split and 'function wsGetSequenceClipsRangeStr' in host
        (folder / 'host.js').write_text(host, encoding='utf-8')
        source = (ROOT / 'index.html').read_text('utf-8')
        markup, split, _ = source.partition('<script src="js/CSInterface.js">')
        assert split and 'css/subtitle-flow.css' in markup
        (folder / 'panel.html').write_text(markup + MOCK + '</body></html>', encoding='utf-8')
        page = folder / 'test.html'
        page.write_text(PROBE, encoding='utf-8')
        output = subprocess.run([str(chrome), '--headless=new', '--disable-gpu', '--no-first-run',
                                 '--disable-background-networking', '--allow-file-access-from-files',
                                 '--user-data-dir=' + str(folder / 'profile'), '--dump-dom', page.as_uri()],
                                capture_output=True, encoding='utf-8', errors='replace', timeout=40)
    match = re.search(r'<pre id="report">(.+?)</pre>', output.stdout)
    if not match or output.returncode:
        print('无渲染结果', output.stderr[-500:])
        return 1
    result = json.loads(html.unescape(match.group(1)))
    print('字幕识别验证通过', result['passed'], '项')
    for fail in result['fails']:
        print('[FAIL]', fail)
    return int(bool(result['fails']))


if __name__ == '__main__':
    sys.exit(main())
