"""在临时 Chrome 配置中验证交付、校对和超分。宿主与文件系统均为内存替身。"""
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
MOCK = r'''
<script>
const mock = window.mock = {
  errors: [], calls: [], synced: [], checks: 0, project: '甲.prproj',
  sequences: ['01','02','03','第 4 集 · 需要回查的特别长标题用于检查布局'],
  result: {seqId:'s1', seqName:'第 3 集', subtitles:[{start:1,end:2,text:'word 原始'}]}
};
window.addEventListener('error', e=>mock.errors.push(e.message));
window.addEventListener('unhandledrejection', e=>mock.errors.push(String(e.reason)));
const mem = new Map([
  ['suite/collect/delivery-templates.v1.json',JSON.stringify({activeId:'',list:[
    {id:'sample',name:'本地模板',snapshot:{versions:[]}}
  ]})],
  ['suite/collect/replace_dict.json',JSON.stringify([{from:'word',to:'TERM'}])],
  ['03.srt','1\n00:00:00,000 --> 00:00:01,000\nword 本地\n']
]);
window.require = mod=>({
  fs:{existsSync:name=>mem.has(name)||name.endsWith('subtitle_check.py'), readdirSync:()=>[],
      readFileSync:name=>mem.get(name), renameSync:(a,b)=>{mem.set(b,mem.get(a));mem.delete(a);}, writeFileSync:(k,v)=>mem.set(k,v), mkdirSync:()=>{}},
  os:{tmpdir:()=>'fake',homedir:()=>'fake'},
  path:{join:(...parts)=>parts.join('/'), basename:f=>f.split('/').pop(), dirname:()=>'', extname:()=>'.srt'},
  child_process:{spawnSync:()=>({status:0}),execFile:(_py,args,opts,done)=>{
      mock.checks++;
      const finish=()=>done(null,JSON.stringify({ok:true,episode:'第3集',dialogueCount:1,srtCount:1,
          issues:[{type:'replace',subIdx:0,subStart:'00:00:00,000',subEnd:'00:00:01,000',subText:'word',fixedText:'correct'}]}));
      if(mock.delay)mock.finish=finish;else finish();
  }}
})[mod];
window.SystemPath={EXTENSION:'extension'};
window.cep={fs:{showOpenDialogEx:()=>({err:0,data:['03.srt']})}};
window.CSInterface = function(){
    this.getSystemPath=()=>'suite';
    this.evalScript=(s,cb)=>{
        mock.calls.push(s);
        const project=JSON.stringify({path:mock.project,seq:'02',root:'fake'});
        let out='OK:';
        if(s.includes('meListSequences()')) out=JSON.stringify([project,'OK:'+JSON.stringify(mock.sequences.map(name=>({name})))]);
        else if(s.startsWith('meListAudioTracks(')) out='OK:[]';
        else if(s==='meProjectInfo()') out=project;
        else if(s==='meVersion()') out='1';
        else if(s==='meGetSequenceInOut()') out='OK:'+JSON.stringify({seqName:'02',inSec:2.5,outSec:9,durationSec:6.5});
        else if(s==='meGetSelectedClipInfo()') out='OK:'+JSON.stringify({seqName:'02',startSec:1,endSec:2,durationSec:1});
        else if(s==='meExportRangeStr()') out='ERR:模拟导出到此结束';
        else if(s.startsWith('meExport(')) out='ERR:模拟导出到此结束';
        else if(s.startsWith('wsWriteBackPayload')) out=JSON.stringify({ok:true,fileName:'demo.srt'});
        if(cb) cb(out);
    };
};
window.__subtitleBridge={getCurrent:()=>mock.result,applySubtitles:subs=>mock.synced.push(subs)};
localStorage.setItem('vh_check_memory_v1', JSON.stringify({docxName:'剧本.docx',docxPath:'剧本.docx'}));
localStorage.setItem('vh_enhance_clipsrc','inout');
mock.connected=false;mock.sendOK=false;mock.consent=[];
window.VHCloudGate={
    ensure:()=>mock.connected,connected:()=>mock.connected,options:o=>o||{},
    confirmUpload:label=>{mock.consent.push(label);return mock.sendOK;}
};
</script>
<script src="utils.js"></script>
<script>window.__vhUtils.detectPython=()=>'mock';</script>
<script src="export.js"></script>
<script src="check.js"></script>
<script src="enhance.js"></script>
'''
PROBE = r'''<!doctype html><meta charset="utf-8">
<pre id="report"></pre><iframe id="stage" height="760" src="panel.html"></iframe>
<script>
const stage=document.getElementById('stage');
stage.onload=async()=>{
    const w=stage.contentWindow, d=w.document, m=w.mock;
    const $=s=>d.querySelector(s), all=s=>[...d.querySelectorAll(s)];
    const click=s=>$(s).click(), change=(s,t='change')=>$(s).dispatchEvent(new w.Event(t,{bubbles:true}));
    const flush=async()=>{for(let i=0;i<35;i++)await Promise.resolve();};
    const fails=[], check=(ok,msg)=>ok?passed++:fails.push(msg);
    let passed=0;
    function show(tab,width) {
        stage.width=width;
        all('.tab-panel').forEach(p=>p.style.display=p.id==='panel-'+tab?(tab==='check'?'block':'flex'):'none');
        const panel=$('#panel-'+tab);
        check(panel.clientWidth>0 && panel.scrollWidth<=panel.clientWidth+1,tab+' 宽度 '+width);
        for(const row of panel.querySelectorAll('.exp-seq-tools,.ck-choices,.ck-source-row,.en-actions,.en-card-head,.btns,.dir-row,.ver-head')) {
            if(row.clientWidth)check(row.scrollWidth<=row.clientWidth+1,tab+' '+width+' '+row.className);
        }
    }
    try {
        await flush();
        for(const width of [320,400,720]) for(const tab of ['export','check','upscale']) show(tab,width);
        show('export',320);
        check($('#tpl-select').options.length===2 && $('#tpl-select').options[1].textContent==='本地模板','缓存缺失时从独立文件加载模板');
        check(JSON.parse(w.localStorage.getItem('pr_me_templates_v1')||'{}').list?.length===1,'恢复后回填面板缓存');
        const chosen=()=>all('#seq-list input:checked').map(x=>x.value).join(',');
        check(chosen()==='01,02,03','首次保留数字序列默认勾选');
        $('#expSeqSearch').value='02';change('#expSeqSearch','input');
        check($('#expFilterHint').textContent.includes('2 个') && $('#expJobCount').textContent.includes('9 项'),'显示被隐藏的已选数量');
        click('#btn-sel-all');await flush();
        check(chosen()==='02' && $('#expJobCount').textContent.includes('3 项'),'只选匹配并统计各版本');
        click('.v-enabled');
        check($('#expJobCount').textContent.includes('2 项'),'版本数量实时同步');
        m.sequences.push('05');click('#btn-refresh-seq');await flush();
        check(chosen()==='02','刷新不改用户选择');
        click('#btn-sel-none');click('#btn-refresh-seq');await flush();
        check(chosen()==='','保留主动清空');
        m.project='乙.prproj';click('#btn-refresh-seq');await flush();
        check(chosen()==='01,02,03,05' && !$('#expSeqSearch').value,'切工程重置选择和筛选');
        show('check',320);
        check($('#ckDictTools').hidden && $('#ckDictCount').textContent==='1 条','折起字典显示数量');
        click('#ckDictToggle');
        check(!$('#ckDictTools').hidden && all('.ck-dict-row').length===1,'按需管理');
        click('#ckDictToggle');
        click('#ckFromResult');
        check($('#ckSrtPath').textContent.includes('第 3 集'),'手动接收识别结果');
        m.result={seqId:'s2',seqName:'02',subtitles:[{start:1,end:2,text:'word 切换'}]};
        click('#ckDictOnly');
        check(m.calls.at(-1).includes('wsWriteBackStr("s1")') && m.calls.at(-1).includes('TERM 原始') && !m.synced.length,'不会误用或改写另一序列');
        click('#ckPickSrt');await flush();
        check($('#ckEpisode').value==='第3集','文件名推断集数');
        click('#ckDictOnly');
        check(m.calls.at(-1).includes('TERM 本地') && m.calls.at(-1).includes('wsWriteBackStr("")') && !m.synced.length,'手选 SRT 时不覆盖识别页');
        const enter=ime=>$('#ckEpisode').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',isComposing:ime,bubbles:true}));
        enter(true);check(!m.checks,'中文输入法保护');
        enter(false);await flush();check(m.checks===1 && !$('#ckResultCard').hidden && !!$('.ck-issue'),'回车启动规则校对');
        check($('#ckStatus').textContent.startsWith('第3集 · '),'使用引擎返回的集名');
        click('.ck-chk');click('.ck-chk');click('#ckSelectAll');
        check($('.ck-chk').checked && !$('#ckApply').disabled,'取消勾选后仍可全选');
        change('#ckEpisode','input');check($('#ckResultCard').hidden,'换集不遗留旧差异');
        m.delay=true;enter(false);
        check($('#ckRun').disabled && $('#ckAICheck').disabled,'运行中防止重复校对');
        click('#ckFromResult');m.finish();await flush();
        check($('#ckResultCard').hidden && !$('#ckRun').disabled,'旧校对完成不覆盖新字幕');
        show('upscale',320);
        check($('#enSeqList input:checked').value==='02','默认激活序列');
        check(!$('#enGo').hidden && $('#enGoClip').hidden,'整集模式');
        click('#enRange');
        check($('#enGo').hidden && !$('#enGoClip').hidden && !$('#enRangeFields').hidden,'区间模式');
        $('#enMode').value='erase';change('#enMode');
        check($('#enResWrap').style.display==='none' && $('#enGoClip').textContent==='区间去字幕','按模式隐藏不相关设置');
        $('#enPreset').add(new w.Option('mock','mock',true,true));
        click('#enGrabClip');await flush();
        check($('#enClipInfo').textContent.includes('0:02.5'),'读取入出点');
        click('#enGoClip');await flush();
        check(!m.calls.some(s=>s.startsWith('meRangePayload'))&&!m.consent.length,'未连接不发起导出');
        m.connected=true;
        click('#enGoClip');await flush();
        check(!m.calls.some(s=>s.startsWith('meRangePayload'))&&m.consent[0].includes('区间'),'取消后不导出区间');
        m.sendOK=true;
        click('#enGoClip');
        check($('#enWhole').disabled && $('#enMode').disabled,'提交中锁定范围与模式');
        await flush();
        const payload=()=>m.calls.filter(s=>s.startsWith('meRangePayload')).at(-1)||'';
        check(payload().includes('"startSec":2.5') && payload().includes('"endSec":9'),'入出点实际传入区间导出');
        $('#enClipSrc').value='selection';change('#enClipSrc');
        click('#enGoClip');await flush();
        check(payload().includes('"startSec":1') && payload().includes('"endSec":2'),'片段导出区间');
        $('#enClipSrc').value='inout';change('#enClipSrc');
        click('#enWhole');m.sendOK=false;
        const callsBefore=m.calls.filter(s=>s.startsWith('meExport(')).length;
        click('#enGo');await flush();
        check(m.calls.filter(s=>s.startsWith('meExport(')).length===callsBefore&&m.consent.at(-1).includes('完整序列'),'整集提交也需要确认');
        m.sendOK=true;click('#enGo');await flush();
        check(m.calls.some(s=>s.startsWith('meExport(') && s.endsWith(', 0)')),'整集模式不受入出点选项影响');
        fails.push(...m.errors);
    } catch(e) {fails.push(e.stack);}
    document.getElementById('report').textContent=JSON.stringify({passed,fails});
};
</script>'''


def main():
    candidates = [Path(os.environ.get(base, '')) / rel
                  for base in ('ProgramFiles', 'ProgramFiles(x86)')
                  for rel in ('Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe')]
    chrome = next((p for p in candidates if p.is_file()), None) or shutil.which('chromium')
    if not chrome:
        print('需要 Chrome 或 Edge 进行任务面板回归')
        return 1
    with tempfile.TemporaryDirectory(prefix='vh_tasks_', ignore_cleanup_errors=True) as tmp:
        folder = Path(tmp)
        for name in ('utils', 'export', 'check', 'enhance'):
            shutil.copy(ROOT / 'js' / (name + '.js'), folder)
        shutil.copytree(ROOT / 'css', folder / 'css')
        markup, marker, _ = (ROOT / 'index.html').read_text(encoding='utf-8').partition('<script src="js/CSInterface.js">')
        assert marker and 'css/task-flow.css' in markup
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
    print('交付、校对、超分测试通过', result['passed'], '项')
    for fail in result['fails']:
        print('[FAIL]', fail)
    return int(bool(result['fails']))


if __name__ == '__main__':
    sys.exit(main())
