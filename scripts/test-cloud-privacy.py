"""只用隔离目录和虚构值，不连接第三方。"""
from pathlib import Path
import json
import os
import shutil
import subprocess
import sys
import tempfile
sys.stdout.reconfigure(encoding="utf-8")
src=Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).resolve().parents[1]
runtime=sys.argv[2] if len(sys.argv)>2 else sys.executable
if sys.platform!='win32':
    print('Windows DPAPI 仅在 Windows 上运行')
    raise SystemExit(0)
with tempfile.TemporaryDirectory(prefix="vh-local-cloud-") as work:
    base=Path(work)
    (base/'collect').mkdir()
    (base/'py').mkdir()
    for file in ('enhance_client.py','cloud_privacy.py'):shutil.copyfile(src/'py'/file,base/'py'/file)
    def run(user,*cmd,data=None,fail=False):
        p=subprocess.run([runtime,'-I','-B','-X','utf8',str(base/'py/enhance_client.py'),*cmd],
                         env={**os.environ,'VH_EN_PROFILE':user,'VH_EN_NETWORK':''},cwd=work,
                         input=json.dumps(data,ensure_ascii=False) if data else '',capture_output=True,encoding='utf-8',timeout=15)
        assert (p.returncode!=0)==fail,(p.returncode,p.stderr[-140:])
        assert '测试口令' not in p.stdout+p.stderr
        return p.stdout.strip()
    a,b='1'*32,'2'*32
    secret={'user':'测试用户@demo.invalid','pwd':' 测试口令 & ^ ! : "汉字" '}
    assert '已保存' in run(a,'account','--stdin',data=secret)
    assert not any('测试口令'.encode() in f.read_bytes() for f in (base/'collect').rglob('*') if f.is_file())
    info=json.loads(run(a,'account','--json'))
    assert info['configured'] and info['user']==secret['user'] and 'pwd' not in info
    assert not json.loads(run(b,'account','--json'))['configured']
    assert '未连接' in run(a,'check',fail=True)
    assert '未连接' in run(a,'tasks','--json',fail=True)
    # 无归属的旧数据不可被客户账户接管。个人版首次读取后，原始数据以当前 Windows 用户加密。
    shared=base/'collect'/'enhance_account.json'
    shared.write_text(json.dumps(secret,ensure_ascii=False),encoding='utf-8')
    assert not json.loads(run(b,'account','--json'))['configured']
    assert json.loads(run('personal','account','--json'))['configured']
    assert '测试口令' not in shared.read_text(encoding='utf8')
    assert json.loads(run('personal','account','--json'))['configured']
    assert not json.loads(run(b,'account','--json'))['configured']
    assert '已清除' in run(a,'account','--forget')
    assert not json.loads(run(a,'account','--json'))['configured']
    assert json.loads(run('personal','account','--json'))['configured']
    print('PASS 加密、隔离、特殊字符、旧数据保留、清除、断开时不联网')
for name in ['enhance.js']:
    text=(src/'js'/name).read_text(encoding='utf8')
    assert 'account --file' not in text and 'j3.pwd' not in text and '不会外传' not in text
