"""CPU-only toolbar translation. Network only on an explicit language installation."""
import sys, json, re, tempfile, zipfile, shutil, urllib.request
from pathlib import Path
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
sys.stderr.reconfigure(encoding='utf-8', errors='replace')
ROOT = Path(__file__).resolve().parents[1] / 'models' / 'translation'
LANGS = ('zh','zt','en','ja','ko','es','fr','de','ru','ar','pt','it','th','vi')

def required(src, dst):
    if src not in LANGS or dst not in LANGS:
        raise ValueError('请选择支持的语言')
    if src == dst:
        return []
    if 'en' in (src,dst):
        return [src+'-'+dst]
    return [src+'-en','en-'+dst]

def ready(folder):
    return (folder/'model.bin').is_file() and ((folder/'sentencepiece.model').is_file() or
        ((folder/'source.spm').is_file() and (folder/'target.spm').is_file()))

def install(pair):
    src,dst = pair.split('-')
    lang = dst if src=='en' else src
    ver = {'ar':'1_0','de':'1_3','it':'1_0','ja':'1_1','ko':'1_1','es':'1_0' if src=='en' else '1_9'}.get(lang,'1_9')
    addr = 'https://argos-net.com/v1/translate-'+src+'_'+dst+'-'+ver+'.argosmodel'
    ROOT.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=ROOT) as sub:
        raw=Path(sub)/'model.zip'
        with urllib.request.urlopen(addr,timeout=90) as stream,raw.open('wb') as output:
            if not stream.geturl().startswith('https://'):
                raise ValueError('下载地址异常')
            while True:
                piece=stream.read(262144)
                if not piece: break
                output.write(piece)
                if output.tell()>400*1024*1024: raise ValueError('语言包大小异常')
        dest=Path(sub)/pair
        dest.mkdir()
        with zipfile.ZipFile(raw) as z:
            for entry in z.infolist():
                name=entry.filename.split('/')[-1]
                if name not in ('sentencepiece.model','model.bin','config.json','shared_vocabulary.json','source_vocabulary.json','target_vocabulary.json','shared_vocabulary.txt','source_vocabulary.txt','target_vocabulary.txt'): continue
                if name!='sentencepiece.model' and '/model/' not in '/'+entry.filename: continue
                if entry.file_size>512*1024*1024: raise ValueError('语言包内容异常')
                with z.open(entry) as f,(dest/name).open('xb') as out: shutil.copyfileobj(f,out)
        if not ready(dest): raise ValueError('语言包缺少翻译组件')
        load(dest)
        if not ready(ROOT/pair): dest.rename(ROOT/pair)

def load(folder):
    import ctranslate2 as ct, sentencepiece as sp
    common=folder/'sentencepiece.model'
    def tok(name):
        return sp.SentencePieceProcessor(model_proto=(common if common.exists() else folder/name).read_bytes())
    return ct.Translator(str(folder),device='cpu',intra_threads=3),tok('source.spm'),tok('target.spm'),common.exists()

def translate(pair,lines):
    model,src,dst,argos=load(ROOT/pair)
    out=[]
    for line in lines:
        pieces=src.encode(line,out_type=str)
        batches=[pieces[i:i+240]+([] if argos else ['</s>']) for i in range(0,len(pieces),240)]
        result=model.translate_batch(batches,beam_size=3,max_decoding_length=480) if batches else []
        def decode(row):
            tokens=row.hypotheses[0]
            if argos: return ''.join(tokens).replace('▁',' ').strip()
            return dst.decode(tokens)
        out.append(' '.join(decode(r) for r in result))
    return out

def run(d):
    text=d.get('text','').strip()
    src=d.get('from','auto')
    if src=='auto':
        src=next((lang for lang,pattern in [('ja','[ぁ-ヿ]'),('ko','[가-힣]'),('zh','[一-鿿]'),('ru','[А-я]'),('ar','[؀-ۿ]'),('th','[ก-๛]')] if re.search(pattern,text)), 'en')
    dst=d.get('to','auto')
    if dst=='auto': dst='en' if src in ('zh','zt') else 'zh'
    pairs=required(src,dst)
    missing=[p for p in pairs if not ready(ROOT/p)]
    if d.get('install'):
        for pair in missing: install(pair)
        return {'installed':True}
    if missing: return {'missing':missing}
    if not text or len(text)>6000: raise ValueError('请输入 1 至 6000 个字符')
    if not pairs: raise ValueError('原文和目标语言相同，请更换语言')
    lines=text.splitlines()
    for p in pairs: lines=translate(p,lines)
    return {'out':'\n'.join(lines)}

if __name__=='__main__':
    try:
        print(json.dumps(run(json.loads(sys.stdin.buffer.read().decode('utf-8-sig'))),ensure_ascii=False))
    except ImportError:
        print(json.dumps({'error':'本机缺少翻译运行组件，请安装 CTranslate2 和 SentencePiece 后重试。'}))
    except ValueError as exc:
        print(json.dumps({'error':str(exc)[:120]}))
    except Exception as exc:
        print(json.dumps({'error':'语言包读取或下载失败，请检查网络、磁盘空间后重试。'+type(exc).__name__}))
