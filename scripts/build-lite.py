"""仅从主插件和指定的只读资源构建精简 ZIP，输出目录由调用者提供。"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
NAME = 'com.vh.atelier'
CPU_HASH = '4dde346d0000d354b86f774dc6220f06f2fde572dea4e55e254dfb47c61e5b1f'
OMIT = re.compile(r'(^|/)(collect|__pycache__|\.git|logs|output|refs|\.env|\.ncm_cookie|\.video_cookies?\.txt|hongguo_device\.json|license-admin\.json|vsr(?:-ui)?\.js|vsr_client\.py)(/|$)|\.bak|\.pyc$|\.log$|\.vh-part$',re.I)


def build(resources, cpu, node, output):
    if ROOT.name != NAME or resources.name != NAME:
        raise ValueError('只允许主插件目录')
    if hashlib.sha256(cpu.read_bytes()).hexdigest() != CPU_HASH:
        raise ValueError('请提供官方 audio.cpp v0.9.8 Windows x64 cpu-portable ZIP')
    version = json.loads((ROOT/'version.json').read_text('utf8'))['version']
    result = output / ('vh-Atelier-' + version + '-Lite.zip')
    files = {}

    def include(base, key):
        file = base/key
        if not file.is_file() or file.is_symlink() or file.resolve() != file.absolute():
            raise ValueError(str(file))
        if not OMIT.search(key):
            files[key] = file

    def add_tree(base, folder):
        for p in (base/folder).rglob('*'):
            if p.is_file() and not p.is_symlink():
                key = p.relative_to(base).as_posix()
                if not OMIT.search(key):
                    include(base, key)

    for key in ['index.html','changelog.json','version.json','soundtrack-web.html','使用说明.md',
                'bgm/server.js','video/index.js','video/gv.js','ncm/index.js','breeze/server.js']:
        include(ROOT,key)
    for folder in ['assets','CSXS','css','js','jsx','py','bg','stubs','ncm/afp']:
        add_tree(ROOT,folder)
    for folder in ['bin','models/spleeter','breeze/engine','ncm/node_modules']:
        if folder=='bin':
            for name in ['ffmpeg-win32-x64.exe','yt-dlp.exe']:
                include(resources,'bin/'+name)
            for sub in ['sherpa','realesrgan']:
                add_tree(resources,'bin/'+sub)
        else:
            add_tree(resources,folder)
    files['runtime/node.exe']=node
    for key in ['breeze/engine/breeze-cli.exe','bin/sherpa/sherpa-onnx-offline-source-separation.exe',
                'ncm/node_modules/NeteaseCloudMusicApi/package.json','bg/StudioSearch.cs',
                'models/spleeter/sherpa-onnx-spleeter-2stems-fp16/vocals.fp16.onnx']:
        if key not in files:
            raise ValueError('缺少组件 '+key)
    for ref in re.findall(r'(?:src|href)="((?:js|css)/[^"]+)"',(ROOT/'index.html').read_text('utf8')):
        if ref.split('?')[0] not in files:
            raise ValueError('页面资源缺失 '+ref)
    output.mkdir(parents=True,exist_ok=True)
    with zipfile.ZipFile(result,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=5) as z:
        for key,file in sorted(files.items()):
            if file.suffix.lower() in ('.gguf','.pth','.pt','.safetensors'):
                raise ValueError('禁止大模型 '+key)
            z.write(file,NAME+'/'+key)
        with zipfile.ZipFile(cpu) as source:
            for item in source.infolist():
                if item.is_dir():
                    continue
                if '..' in item.filename or item.filename.startswith('/') or ':' in item.filename:
                    raise ValueError('非预期引擎路径')
                z.writestr(NAME+'/engine/audio/'+item.filename,source.read(item))
        notes = ('vh-Atelier '+version+' 精简包 · Windows x64\n\n'
                 '用于个人测试。先安装支持 CEP 的 Premiere Pro。退出 Premiere，将 com.vh.atelier 整个文件夹解压到 '
                 '%APPDATA%\\Adobe\\CEP\\extensions\\。若已有同名目录，请先备份，避免覆盖已有安装。\n'
                 '未签名扩展需要本机允许 CEP 调试。快搜依赖 Windows .NET Framework 4.x。\n'
                 '声音 → 音效库 → 选择自己的目录并扫描。Alt + / 找功能，Ctrl + F2 快搜。按 Enter 插入并保留，Shift + Enter 插入后关闭。\n'
                 '设置 → 引擎与模型，点下载获取需要的模型。语音克隆和换音色选择 audio.cpp 即可共用 CosyVoice3。\n'
                 '内含 Node、音频处理与 CPU 推理组件。可另行指定已安装的 audio.cpp CUDA 引擎。'
                 '未提供 Python 和专用字幕运行环境、独立换音色包、旧版 CosyVoice、个人素材、登录或第三方账号。'
                 '部分功能还需额外环境、模型或账号。模型和第三方工具按各自许可使用。\n')
        z.writestr('安装说明.txt',notes.encode('utf-8-sig'))
    with zipfile.ZipFile(result) as z:
        bad=z.testzip()
        if bad or any(OMIT.search(k) for k in z.namelist()):
            raise ValueError('校验未通过 '+str(bad))
        print(len(z.infolist()),'files, stored',result.stat().st_size,'unpacked',sum(i.file_size for i in z.infolist()))
    print(hashlib.sha256(result.read_bytes()).hexdigest())


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf8')
    parser=argparse.ArgumentParser()
    parser.add_argument('--resources',type=Path,default=Path(os.environ['APPDATA'])/'Adobe/CEP/extensions'/NAME)
    parser.add_argument('--cpu',type=Path,required=True)
    parser.add_argument('--node',type=Path,default=Path('C:/Program Files/nodejs/node.exe'))
    parser.add_argument('--output',type=Path,required=True)
    opts=parser.parse_args()
    build(opts.resources,opts.cpu,opts.node,opts.output)
