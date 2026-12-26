"""配音工作流。真实 Chromium、HTML、四份脚本，宿主和读写仅用内存替身。"""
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
ROOT = Path(__file__).resolve().parent.parent
STUB = r'''
<script>
const errors = window.errors = [];
window.addEventListener('error', event => errors.push(event.message));
window.alert = msg => errors.push(msg);
window.SystemPath = {EXTENSION:'extension'};
window.CSInterface = function () {
    this.getSystemPath = () => '/demo';
    this.evalScript = (cmd, cb) => {
        if (cb) cb(JSON.stringify({ok:true,tracks:[],clip:{
            mediaPath:'/demo/dialog.wav',inPoint:1,outPoint:4,seqStart:7,clipName:'模拟台词'
        }}));
    };
};
window.fetch = async () => ({json:async()=>[{id:'test',saved:true,ref_text:'参考音色'}]});
window.process = {env:{},platform:'win32'};
const queue = window.queue = [], copies = window.copies = [];
const modules = {
    fs:{
        constants:{COPYFILE_EXCL:1},
        existsSync: p => !!p && !p.endsWith('audio-out.json'),
        readFileSync: p => p.endsWith('builtin_voices.json') ?
            JSON.stringify([{name:'示例云端',speaker:'cloud',engine:'volc2'},
                            {name:'示例本地',wav:'sample.wav',ref_text:'你好'}]) :
            p.endsWith('.srt') ? '1\n00:00:00,000 --> 00:00:01,000\n测试自动识别\n' : '[]',
        statSync: () => ({size:48000}),
        readdirSync: p => p.endsWith('voice_refs')?(window.savedVoice?[window.savedVoice]:[]):['test.wav','test.breeze'],
        renameSync: (src,dest) => {window.savedVoice=dest.split('/').pop();},
        copyFileSync: (...args) => copies.push(args),
        writeFileSync(p, text) {
            if (p.endsWith('clone_cfg.json')) window.config=JSON.parse(text);
        },
        mkdirSync(){}, unlinkSync(){}
    },
    os:{homedir:()=>'/home',tmpdir:()=>'/tmp'},
    path:{join:(...p)=>p.join('/'),sep:'/',resolve:p=>p,isAbsolute:p=>p.startsWith('/'),basename:p=>p.split('/').pop(),
          dirname:p=>p.slice(0,p.lastIndexOf('/'))},
    child_process:{
        execFile(bin,args,opts,cb){
            if(args.at(-1).endsWith('.wav.part'))window.grabArgs=args;
            if (bin.includes('whisper-cli')) queue.push(cb);
            else if (bin==='taskkill') window.killed=args.slice();
            else if (args[0].endsWith('cosyvoice_cli.py')) window.cloneDone=cb;
            else if (!args[0].endsWith('.py')) cb(null);
            return {pid:23, stderr:{on(){}}};
        },
        spawnSync:()=>({status:1}),
        spawn(){
            const events=window.events={};
            return {stdout:{on(_,fn){events.data=fn}},stderr:{on(){}},on(k,f){events[k]=f}};
        }
    }
};
window.require = name => modules[name];
</script>
<script src="audio-out.js"></script><script src="clone.js"></script>
<script src="voiceconv.js"></script><script src="breeze.js"></script>
'''

PROBE = r'''<!doctype html><meta charset="utf-8"><pre id="report"></pre>
<iframe id="stage" height="640" src="panel.html"></iframe>
<script>
const stage = document.getElementById('stage');
stage.onload=async()=>{
    const w=stage.contentWindow, d=w.document, $=s=>d.querySelector(s);
    const click=s=>$(s).click(), visible=s=>$(s).offsetHeight>0;
    const edit=(s,v,type='input')=>{ $(s).value=v; $(s).dispatchEvent(new w.Event(type)); };
    const show=name=>d.querySelectorAll('.tab-panel').forEach(el=>el.style.display=el.id==='panel-'+name?'':'none');
    let passed=0;
    const fails=w.errors;
    const check=(ok,name)=>{ if(ok) passed++; else fails.push(name); };
    try {
        show('breeze');
        check(!visible('#bzReference') && visible('#bzDesignWrap'), '设计无需参考音');
        check(!$('#bzModelCard').contains($('.ao-mount[data-ao="breeze"]')), '保存位置独立');
        edit('#bzText','模拟朗读');
        click('#bzModeRow [data-mode=direct]');
        click('#bzDirectWrap .vc-chip');
        const tone=$('#bzDirectText').value;
        check(visible('#bzReference') && visible('#bzDirectWrap') && !visible('#bzDesignWrap') && !!tone,'导演模式');
        click('#bzBtnRefreshVoice');
        for(let n=0;n<8;n++) await Promise.resolve();
        edit('#bzVoiceSel','test','change');
        check($('#bzVoiceSel').value==='test' && !visible('#bzTranscript'),'音色库自动载入');
        click('#bzBtnGrab');
        check(!$('#bzVoiceSel').value && visible('#bzTranscript'), '抓取优先于音色库');
        click('#bzBtnAsr');
        edit('#bzRefText','人工校对');
        w.queue.shift()(null);
        check($('#bzRefText').value==='人工校对','迟到的识别不覆盖手工文字');
        click('#bzModeRow [data-mode=design]');
        click('#bzModeRow [data-mode=direct]');
        check($('#bzText').value==='模拟朗读' && $('#bzRefText').value==='人工校对','切模式保留内容');

        show('clone');
        click('#modeRow [data-mode=instruct]');
        click('#instructChips .vc-chip');
        check($('#bzDirectText').value===tone && $('#instructText').value!==tone,'两套指令互不覆盖');
        edit('#ttsText','模拟克隆');
        edit('#voiceLibSel','0','change');
        check(!visible('#modeRow') && !visible('#vcTranscript') && !$('#btnClone').disabled,'云端隐藏本地参数');
        click('#btnGrab');
        check(visible('#modeRow') && $('#btnClone').disabled && !$('#refText').value,'重新抓取离开云端');
        w.queue.shift()(null);
        check($('#refText').value==='测试自动识别' && !$('#btnClone').disabled,'识别刷新生成按钮');
        click('#btnAutoRef');
        edit('#voiceLibSel','1','change');
        w.queue.shift()(null);
        check($('#refText').value==='你好','迟到的识别不覆盖新音色');
        click('#modeRow [data-mode=cross]');
        check(!$('#vcTranscript').open && !visible('#instructWrap') && !$('#btnClone').disabled,'跨语言无需原文');
        const out=w.__vhAudioOut;
        check(out.getDir('clone')==='/home/Documents/vh-Atelier/主版模型产物/语音克隆' && out.getDir()==='/home/Documents/vh-Atelier/主版模型产物/朗读设计','默认使用长期目录，按成品类型分开');
        check(out.saveClone('/tmp/x.wav','')==='/tmp/x.wav' && !w.copies.length,'不写未指定目录');
        check(out.saveClone('/tmp/x.wav','/custom')==='/custom/x.wav' && w.copies[0][2]===1, '显式自定义且禁止覆盖');
        click('#btnClone');
        check(w.config.mode==='cross' && !w.config.ref_text && w.config.ref_wav.endsWith('sample.wav'),'克隆生成使用本地音色');

        check(!$('#btnCloneStop').disabled && $('#btnClone').disabled,'合成期间可停止');
        click('#btnCloneStop');
        check(w.killed.join(' ')==='/PID 23 /T /F','停止只针对本次模拟进程');
        w.cloneDone(new Error('stopped'));
        check($('#btnCloneStop').disabled && !$('#btnClone').disabled,'停止回调恢复界面');

        show('voiceconv');
        check(visible('#vcvGrabClip') && !visible('#vcvPickFile') && !visible('#vcvResult'),'只显示对应源操作');
        click('#vcvSrcRow [data-src=file]');
        check(!visible('#vcvGrabClip') && visible('#vcvPickFile'),'切换文件源');
        click('#vcvSrcRow [data-src=clip]');
        click('#vcvGrabClip');
        edit('#vcvRefName','女主/音色');click('#vcvRefGrab');
        check(w.savedVoice.startsWith('女主_音色_')&&$('#vcvRefSel').value.endsWith(w.savedVoice),'保存并自动选中目标音色');
        check(w.grabArgs.includes('1')&&w.grabArgs[w.grabArgs.indexOf('-t')+1]==='3','按选中片段的入出点提取目标');
        click('#vcvAdvanced summary');
        edit('#vcvEngine','v2','change');
        check(visible('#vcvV2Box') && visible('#vcvFetchV2') && !visible('#vcvV1Box'),'高级参数与引擎联动');
        click('#vcvGen');
        w.events.data('RESULT:{"ok":true,"wav":"/tmp/out.wav"}\n');
        w.events.close(0);
        check(visible('#vcvResult') && $('#vcvOutInfo').textContent.includes('out.wav'),'生成后开放导入与插入');
        edit('#vcvInsPos','custom','change');
        for (const width of [320,360,400,580]) {
            stage.width=width;
            for (const name of ['clone','breeze','voiceconv']) {
                show(name);
                d.querySelectorAll('#panel-'+name+' details').forEach(e=>e.open=true);
                check(d.documentElement.scrollWidth<=w.innerWidth,width+' '+name+' 页面宽度');
                const panel=$('#panel-'+name);
                const overflow=[panel,...panel.querySelectorAll('button,input,select,textarea,summary')]
                    .filter(el=>el.offsetHeight && el.getBoundingClientRect().right>w.innerWidth+0.5);
                check(!overflow.length,width+' '+name+' 控件溢出 '+overflow.map(el=>el.id).join(','));
            }
        }
    } catch(e) { fails.push(e.stack); }
    document.getElementById('report').textContent=JSON.stringify({passed,fails});
};
</script>'''


def main():
    candidates = [Path(os.getenv(base, '')) / rel
                  for base in ('ProgramFiles', 'ProgramFiles(x86)')
                  for rel in ('Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe')]
    chrome = next((p for p in candidates if p.is_file()), None) or shutil.which('chromium')
    if not chrome:
        print('配音测试需要 Chrome 或 Edge')
        return 1
    with tempfile.TemporaryDirectory(prefix='vh_voice_', ignore_cleanup_errors=True) as folder:
        tmp = Path(folder)
        for name in ('audio-out', 'clone', 'voiceconv', 'breeze'):
            shutil.copy(ROOT / 'js' / (name + '.js'), tmp)
        shutil.copytree(ROOT / 'css', tmp / 'css')
        source = (ROOT / 'index.html').read_text('utf-8')
        markup, split, _ = source.partition('<script src="js/CSInterface.js">')
        assert split and 'css/voice-flow.css' in markup
        (tmp / 'panel.html').write_text(markup + STUB + '</body></html>', 'utf-8')
        page = tmp / 'test.html'
        page.write_text(PROBE, 'utf-8')
        result = subprocess.run([str(chrome), '--headless=new', '--disable-gpu', '--no-first-run',
                                 '--disable-background-networking', '--allow-file-access-from-files',
                                 '--user-data-dir=' + str(tmp / 'profile'), '--dump-dom', page.as_uri()],
                                capture_output=True, encoding='utf-8', errors='replace', timeout=45)
    match = re.search(r'<pre id="report">(.+?)</pre>', result.stdout)
    if not match or result.returncode:
        print('无渲染结果', result.stderr[-500:])
        return 1
    data = json.loads(html.unescape(match.group(1)))
    print('配音验证通过', data['passed'], '项')
    for fail in data['fails']:
        print('[FAIL]', fail)
    return int(bool(data['fails']))


if __name__ == '__main__':
    sys.exit(main())
