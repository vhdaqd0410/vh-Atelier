# -*- coding: utf-8 -*-
"""
剧本阅读器（vh-Atelier 剧本页）
输入 docx，输出段落 JSON 到 stdout，供前端渲染「原剧本」阅读视图。
结构: { ok, lines: [ {text, episode} ] }  episode 为该段所属集数（第X集），无则 null
用法: python docx_read.py --docx <path> [--out <json>]
"""
import sys, io, struct, re, json, zipfile, html as htmlmod
# PyMuPDF(fitz) 会打 deprecation warning 到 stdout，污染 JSON 输出；提前静音
import warnings
warnings.filterwarnings('ignore', category=DeprecationWarning)
warnings.filterwarnings('ignore', message='.*fitz.*deprecated.*')
warnings.filterwarnings('ignore', message='.*import pymupdf.*')

if sys.version_info[0] >= 3:
    try:
        sys.stdout = __import__('io').TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
    except Exception:
        pass

CN_NUM = {'零':0,'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10,
          '百':100,'千':1000}


def cn_to_int(s):
    s = s.strip()
    if s.isdigit():
        return int(s)
    total = 0
    section = 0
    for ch in s:
        if ch == '十':
            if section == 0:
                section = 1
            total += section * 10
            section = 0
        elif ch == '百':
            total += (section or 1) * 100
            section = 0
        elif ch == '千':
            total += (section or 1) * 1000
            section = 0
        else:
            section = CN_NUM.get(ch, 0)
    total += section
    return total


_LAST_NOTE = ['']

def _open_docx_zip(path):
    """打开 docx；对「ZIP 目录不在文件末尾」的文件做容错。

    常见坏法：复制/同步没完成，或文件尾部被追加了一段无效数据。ZIP 结构本身完整，
    但 zipfile 只在文件末尾找 EOCD，找不到就报 File is not a zip file。
    这里按文件内最后一个 EOCD 的位置截断后再打开。返回 (ZipFile, 提示文本)。
    """
    try:
        return zipfile.ZipFile(path), ''
    except zipfile.BadZipFile:
        pass
    raw = open(path, 'rb').read()
    if raw[:4] == b'\xd0\xcf\x11\xe0':
        raise ValueError('这是 Word 97-2003 的 .doc（或加密文档），不是 docx；请用 Word 另存为 .docx 再解析')
    e = raw.rfind(b'PK\x05\x06')
    if e < 0:
        raise ValueError('文件不是完整的 docx（找不到 ZIP 目录）。多半是复制/同步没完成，请重新复制一份')
    clen = struct.unpack_from('<H', raw, e + 20)[0]
    end = e + 22 + clen
    if end > len(raw):
        raise ValueError('文件不是完整的 docx（ZIP 目录被截断），请重新复制一份')
    try:
        z = zipfile.ZipFile(io.BytesIO(raw[:end]))
    except Exception:
        raise ValueError('文件不是完整的 docx（ZIP 结构损坏），请重新复制或用 Word 另存一份')
    extra = len(raw) - end
    return z, ('文件尾部多出 %d 字节无效数据，已按 ZIP 结构自动截断解析；建议用 Word 另存一份干净的 .docx' % extra)

def docx_to_lines(path):
    z, note = _open_docx_zip(path)
    _LAST_NOTE[0] = note
    try:
        xml = z.read('word/document.xml').decode('utf-8', errors='replace')
    except KeyError:
        raise ValueError('这个文件里没有 word/document.xml，可能不是 Word 文档')
    # 段落 + 段内行（w:br 分出的可视行也拆开，接近原排版）
    paras = re.findall(r'<w:p[ >].*?</w:p>', xml, re.S)
    lines = []
    for para in paras:
        # 段内按 <w:br/> 拆成多行（用分两组的 findall，文本组可能无内容）
        parts = []
        buf = ''
        # 按 br 或 t 顺序扫描
        for m in re.finditer(r'<w:br[ \t\r\n]*/>|<w:t(?=[ >])[^>]*>(.*?)</w:t>', para, re.S):
            if m.group(0).startswith('<w:br'):
                parts.append(buf)
                buf = ''
            else:
                buf += m.group(1) or ''
        parts.append(buf)
        for seg in parts:
            seg = htmlmod.unescape(seg).strip()
            # 过滤域代码/XML 残留（目录页的 <w:tab> 等）和纯控制内容
            if not seg or '<' in seg and '>' in seg:
                continue
            if seg.startswith('<') or seg.endswith('>'):
                continue
            lines.append(seg)
    return lines


def pdf_to_lines(path):
    """文字版 PDF 抽文本为行。用 PyMuPDF；每页 get_text 后按换行切，
    合并折行：若某行不以标点/引号结尾且下一行不是结构行（集/场景/人物/台词冒号），
    视为同段折行拼回。返回逐行 list。"""
    # 优先 import pymupdf（新版无 deprecation warning）；旧名 fitz 兜底
    try:
        import pymupdf as fitz
    except Exception:
        import fitz
    doc = fitz.open(path)
    raw_lines = []
    for i in range(doc.page_count):
        t = doc[i].get_text()
        for ln in t.split('\n'):
            s = ln.strip()
            if s:
                raw_lines.append(s)
    doc.close()

    # 折行合并（保守）：上一行不以结尾标点/闭合引号收尾，且不以「角色名：」结构开头，
    # 且当前行不以结构关键词开头时，拼到上一行。避免把独立台词行误并。
    out = []
    for s in raw_lines:
        if not out:
            out.append(s)
            continue
        prev = out[-1]
        # 判断上一行是否“未完”：不以 。！？；："”』」）】… 结束，且不短（>4字）
        prev_unfinished = prev and not re.search(r'[。！？；：\u201d\u2019\u300d\u300f\uff09\u3011]\s*$', prev)
        # 当前行是否新结构（集/场景/人物/纯标点动作）
        cur_struct = re.match(r'^第\s*[0-9一二两三四五六七八九十百千]+\s*集', s) or \
                     re.match(r'^\d+[-_]\d+', s) or s.startswith('人物') or \
                     s.startswith(('△', '▲', '【', '（旁白）')) or \
                     re.match(r'^[\u4e00-\u9fffA-Za-z ]{1,20}?[：（:]', s)
        # 上一行若本身是完整台词（角色名开头+结尾标点）则不并
        prev_dialogue = re.match(r'^[\u4e00-\u9fffA-Za-z .\'\"]{1,24}?[：（:]', prev)
        if prev_unfinished and not cur_struct and len(s) > 1 and not prev_dialogue:
            out[-1] = prev + s
        else:
            out.append(s)
    return out


def parse(lines):
    """给每段标注所属集数 + 行类型（供前端易读排版）
    两遍扫描：先收集角色名（cast 行），再用角色名识别台词行，中英文剧都适用。
    类型：ep_title 集标题 / scene 场次 / cast 人物表 / action 动作(△) /
          dialogue 台词 / caption 字幕标注 / plain 其他
    """
    out = []
    cur = None
    # 第一遍：集数 + 基础类型，同时收集角色名
    roles = []
    for l in lines:
        m = re.match(r'^第\s*([0-9一二两三四五六七八九十百千]+)\s*集', l)
        if m:
            cur = cn_to_int(m.group(1))
        tp = classify_basic(l)
        if tp == 'ep_title':
            cur = cn_to_int(re.match(r'^第\s*([0-9一二两三四五六七八九十百千]+)\s*集', l).group(1))
        # 从 cast 行收集角色
        if tp == 'cast':
            names = re.findall(r'[\u4e00-\u9fff]{2,6}|[A-Z][A-Za-z \'.-]{2,30}', l)
            for nm in names:
                nm = nm.strip()
                if len(nm) >= 2 and nm not in roles:
                    roles.append(nm)
        out.append({'text': l, 'episode': cur, 'type': tp})
    # 第二遍：用角色名把台词行标出来
    for item in out:
        if item['type'] != 'plain':
            continue
        if is_dialogue(item['text'], roles):
            item['type'] = 'dialogue'
    return out


def classify_basic(l):
    """基础分类（不含台词识别，台词由角色名二次判定）"""
    t = l.strip()
    if not t:
        return 'plain'
    if re.match(r'^第\s*[0-9一二两三四五六七八九十百千]+\s*集', t):
        return 'ep_title'
    if re.match(r'^\d+[-_]\d+', t):
        return 'scene'
    if t.startswith('人物') or t.startswith('人物：') or t.startswith('演员'):
        return 'cast'
    if t.startswith('△') or t.startswith('▲') or t.startswith('【') or t.startswith('（旁白）') or t.startswith('(旁白)') or t.startswith('字幕：') or t.startswith('【字幕'):
        if t.startswith('字幕') or t.startswith('【字幕'):
            return 'caption'
        return 'action'
    return 'plain'


def is_dialogue(t, roles):
    """判断一行是否台词：行首附近出现已知角色名，且其后有冒号+内容"""
    # 英文/中文剧本：角色名（可能带 (VO)/(OS)/（动作）标注）后跟冒号 + 内容
    # 角色名 = 英文大写名 或 纯中文名，后可选 半角/全角括号 动作标注
    # 括号标注可能连着好几个：亚历山大（满脸震惊）（伊莲娜声音os）：…
    paren = r'(?:(?:\([^)]*\)|（[^）]*）))*'
    if re.match(r'^[A-Z][A-Za-z \'\.]{1,40}?' + paren + r'\s*[:：]\s*.+', t):
        return True
    # 纯中文名 + 可选（多个）动作括号 + 冒号
    if re.match(r'^[\u4e00-\u9fff]{1,8}' + paren + r'\s*[:：]\s*.+', t):
        return True
    # 角色名 + 中文动作描述 + ：台词（如「何飞惊恐连忙挂断电话：你疯了？」）
    for r in roles:
        if len(r) < 2:
            continue
        head = t[:24]
        if r in head and '：' in t[:60]:
            return True
    return False


def main():
    args = {}
    argv = sys.argv[1:]
    i = 0
    while i < len(argv):
        if argv[i].startswith('--') and i + 1 < len(argv):
            args[argv[i]] = argv[i + 1]
            i += 2
        else:
            i += 1
    # 兼容旧参数名 --docx；也接受通用 --file
    docx_path = args.get('--file') or args.get('--docx')
    out_path = args.get('--out')
    if not docx_path:
        print(json.dumps({'ok': False, 'error': '缺少 --file/--docx'}, ensure_ascii=False))
        return
    try:
        ext = docx_path.rsplit('.', 1)[-1].lower() if '.' in docx_path else ''
        if ext == 'pdf':
            lines = pdf_to_lines(docx_path)
        else:
            lines = docx_to_lines(docx_path)
        parsed = parse(lines)
        # 集数清单
        eps = sorted(set(x['episode'] for x in parsed if x['episode'] is not None))
        result = {'ok': True, 'fileName': docx_path.split('\\')[-1], 'episodes': eps, 'lines': parsed}
        if _LAST_NOTE[0]:
            result['warning'] = _LAST_NOTE[0]
        txt = json.dumps(result, ensure_ascii=False)
        if out_path:
            with open(out_path, 'w', encoding='utf-8') as f:
                f.write(txt)
        else:
            print(txt)
    except Exception as e:
        print(json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
