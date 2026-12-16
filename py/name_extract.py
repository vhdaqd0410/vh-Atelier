# -*- coding: utf-8 -*-
"""从剧本 docx 提取「人名条」清单，输出放到桌面「短剧剧本交付/<剧名>/」下。

只生成一个 CSV，列固定为：序号, 中文名, 英文名（和 01_石英岭金泪 那批交付一致）。
用法：
  python name_extract.py --file "<剧本.docx>" [--out "<输出目录>"]
输出一行 JSON：{ok, outDir, files, count, chars}
"""
import argparse
import csv
import json
import os
import re
import sys

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
try:
    from docx_read import docx_to_lines
except Exception:
    docx_to_lines = None

DELIVERY_ROOT = r"C:\Users\Admin\Desktop\短剧剧本交付"

GENERIC = set("""
机长 副机长 士兵 业主 亲戚 宾客 路人 众人 大家 群演 保安 警察 医生 护士 店员 服务员 司机
工作人员 助理 秘书 记者 主持人 面试官 客户 员工 邻居 房东 老板 同事 同学 村民 保镖 管家
佣人 女佣 侍者 前台 收银员 快递员 外卖员 军官 船长 空姐 空少 裁判 教练 旁白 画外音 内心
声音 女声 男声 人群 群众 名媛 主持 播报 电视 广播 系统 电话 手机 音响 喇叭
""".split())

STRUCT_WORDS = ("人物", "角色", "场景", "时间", "地点", "剧名", "片名", "字幕", "备注", "集数",
                "剧情", "简介", "大纲", "正文", "台词", "画面", "镜头", "画外", "分镜")
DESC_SUFFIX = ("母亲", "父亲", "爷爷", "奶奶", "外婆", "外公", "儿子", "女儿", "老婆", "老公",
               "主播", "记者", "医生", "护士", "保安", "司机", "管家", "助理", "秘书", "店长",
               "老板", "邻居", "亲戚", "宾客", "路人", "同学", "同事", "客户", "员工", "村民",
               "女士", "先生")
GROUP_SUFFIX = ("甲", "乙", "丙", "丁", "们", "VO", "OS", "声")
ACTION_WORDS = ("点头", "摇头", "生气", "大喊", "小声", "冷笑", "皱眉", "沉默", "叹气", "转身",
                "抬头", "低头", "开口", "说道", "说着", "笑道", "怒道", "哭", "笑", "看", "走",
                "站", "坐", "问", "答", "应", "拿", "推", "拉", "抱", "打", "跑", "喊", "叫")
ROLE_WORDS = ("女主", "男主", "反派", "闺蜜", "未婚妻", "未婚夫", "总裁", "CEO", "董事长", "总经理",
              "管家", "助理", "秘书", "医生", "律师", "老师", "警官", "刑警", "母亲", "父亲", "爷爷",
              "奶奶", "外婆", "外公", "儿子", "女儿", "继母", "继父", "继弟", "继妹", "叔叔", "阿姨",
              "舅舅", "经纪人", "设计师", "画家", "明星", "演员", "网红", "公主", "王子", "千金", "少爷",
              "夫人", "太太", "老板", "合伙人", "保镖", "司机", "村长", "署长", "局长", "队长", "院长",
              "校长", "店长", "主播", "歌手", "作家", "法官", "前妻", "前夫", "初恋", "情人", "养母",
              "养父", "女佣", "厨师", "学生", "战友", "军官", "舰长", "教师", "护士", "侍从")

EN_STOP = {"A", "I", "THE", "MR", "MRS", "MS", "MISS", "DR", "OK", "YES", "NO", "AND", "BUT", "SO",
           "WELL", "OH", "AH", "HELLO", "HI", "WHAT", "WHY", "HOW", "WHO", "WHEN", "WHERE", "THIS",
           "THAT", "IT", "YOU", "HE", "SHE", "THEY", "WE", "ALL", "SIR", "MADAM", "GOD"}

CN_NUM = {"一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10}
EP_CN = re.compile(r"^\s*第\s*([0-9一二两三四五六七八九十百零]+)\s*集")
EP_EN = re.compile(r"^\s*(?:EP|Episode)\s*\.?\s*(\d+)\b", re.I)
DLG_CN = re.compile(r"^\s*([\u4e00-\u9fff·]{2,8})\s*(?:[（(][^）)]{0,40}[）)])?\s*[：:]\s*(.+)$")
DLG_EN = re.compile(r"^\s*([A-Z][A-Z0-9 .'\-]{1,24})\s*(?:\([^)]{0,60}\))?\s*:\s*(.+)$")
EN_TOKEN = re.compile(r"[A-Za-z][A-Za-z'\-]{1,}(?:\s+[A-Z][A-Za-z'\-]+)*")
CN_EN_PAREN = re.compile(r"^([\u4e00-\u9fff·]{2,8})\s*[（(]\s*([A-Za-z][A-Za-z .'\-]{1,25})\s*[）)]")
CJK = re.compile(r"[\u4e00-\u9fff]")


def norm(s):
    return re.sub(r"\s+", " ", str(s or "").replace("\u3000", " ")).strip()


def cn_to_int(s):
    s = str(s or "").strip()
    if s.isdigit():
        return int(s)
    if s == "十":
        return 10
    if s.startswith("十"):
        return 10 + CN_NUM.get(s[1:], 0)
    if "十" in s:
        a, b = s.split("十", 1)
        return CN_NUM.get(a, 0) * 10 + (CN_NUM.get(b, 0) if b else 0)
    return CN_NUM.get(s, 0)


def is_generic(name):
    n = (name or "").strip()
    if not n:
        return True
    if n in GENERIC or n in STRUCT_WORDS:
        return True
    if any(w in n for w in STRUCT_WORDS):
        return True
    if n.endswith(GROUP_SUFFIX) and len(n) <= 6:
        return True
    if n.startswith(("△", "【")):
        return True
    if len(n) >= 4 and n.endswith(DESC_SUFFIX):
        return True
    if n.startswith(("穿", "戴", "拿", "坐", "站")) and len(n) >= 3:
        return True
    if n.endswith(("女生", "男生", "女人", "男人", "孩子", "小孩", "老人", "女孩", "男孩")):
        return True
    return False


def clean_title(t):
    t = norm(t)
    t = re.sub(r"[（(][^）)]{0,30}[）)]", " ", t)
    t = re.sub(r"^[\s,，、;；:：\-—]+|[\s,，、;；:：\-—]+$", "", t)
    return norm(t)[:60]


def title_from_desc(desc):
    t = re.sub(r"[（(][^）)]{0,30}[）)]", " ", norm(desc))
    for part in re.split(r"[，,、；;。|｜/]+", t):
        p = norm(part)
        if p and len(p) <= 22 and any(w in p for w in ROLE_WORDS):
            return p
    return ""


def guess_lang(lines):
    cjk = sum(1 for x in lines if CJK.search(x))
    return "cn" if cjk > len(lines) * 0.25 else "en"


def parse(path):
    if docx_to_lines is None:
        raise RuntimeError("缺少 docx_read.py，无法解析剧本")
    lines = [norm(x) for x in docx_to_lines(path)]
    lines = [x for x in lines if x]
    if not lines:
        raise RuntimeError("剧本是空的")
    lang = guess_lang(lines)

    roles = {}
    order = []
    cards = []
    cur_ep = None
    bio_done = False

    def touch(cn="", en="", ep=None):
        key = (en.upper() if en else cn)
        if not key:
            return None
        if key not in roles:
            roles[key] = {"cn": cn, "en": en, "title": "", "count": 0, "firstEp": ep}
            order.append(key)
        r = roles[key]
        if cn and not r["cn"]:
            r["cn"] = cn
        if en and not r["en"]:
            r["en"] = en
        if ep and (r["firstEp"] is None or ep < r["firstEp"]):
            r["firstEp"] = ep
        return r

    def bump(r, ep):
        r["count"] += 1
        if ep and (r["firstEp"] is None or ep < r["firstEp"]):
            r["firstEp"] = ep

    def find_any(name):
        n_up = (name or "").upper()
        for k in order:
            r = roles[k]
            if r["cn"] == name or (r["en"] and r["en"].upper() == n_up):
                return r
        return None

    for ln in lines:
        m = EP_CN.match(ln) or EP_EN.match(ln)
        if m:
            cur_ep = cn_to_int(m.group(1))
            bio_done = True
            continue

        # 字幕：人名条 / 时间条
        if "字幕" in ln:
            sm = re.search(r"字幕\s*[:：]\s*([^】\]]+)", ln)
            if sm:
                text = norm(sm.group(1))
                lead = norm(re.sub(r"字幕.*$", "", ln)).strip("△ []【】").strip()
                m1 = re.match(r"^([A-Za-z][A-Za-z .'\-]{1,40})\s*[,，|｜]\s*(.+)$", text)
                if m1:
                    cards.append((norm(m1.group(1)), clean_title(m1.group(2))))
                    continue
                m2 = re.match(r"^([\u4e00-\u9fff·]{2,8})\s*[,，|｜]\s*(.+)$", text)
                if m2:
                    cards.append((norm(m2.group(1)), clean_title(m2.group(2))))
                    continue
                # 中文「称号 名字」或「名字 称号」（如 陆家嫡女 陆清棠 / 陆清棠 顾氏少夫人）
                m2b = re.match(r"^([\u4e00-\u9fff·]{2,10})\s+([\u4e00-\u9fff·]{2,4})$", text)
                if m2b:
                    a, b = m2b.group(1), m2b.group(2)
                    idf = ("王", "妃", "爷", "总", "小姐", "少爷", "千金", "夫人", "太太", "少爷", "公子", "娘", "女", "妹", "兄", "夫君", "主子", "大人", "将军", "先生")
                    if len(a) <= 3 and b.endswith(idf) and not a.endswith(idf):
                        cards.append((a, clean_title(b)))
                    else:
                        cards.append((b, clean_title(a)))
                    continue
                m3 = re.match(r"^(.+?)\s+([A-Z][A-Z'\-]{1,20})$", text)
                if m3 and re.search(r"ASSISTANT|HUSBAND|WIFE|FRIEND|MOTHER|FATHER|CEO|BOSS|LAWYER|"
                                    r"DOCTOR|NURSE|SISTER|BROTHER|DAUGHTER|SON|MANAGER|SECRETARY|"
                                    r"FIANC|EX-|NEIGHBOR|TEACHER|DRIVER|GUARD|MAID|HEIRESS|CHAIRMAN|"
                                    r"EDITOR|REPORTER|GRAND|UNCLE|AUNT", m3.group(1), re.I):
                    cards.append((norm(m3.group(2)), clean_title(m3.group(1))))
                    continue
                if lead and len(lead) <= 12:
                    if re.match(r"^[A-Za-z][A-Za-z .'\-]{1,20}$", lead):
                        cards.append((lead.upper(), clean_title(text)))
                        continue
                    if re.match(r"^[\u4e00-\u9fff·]{2,8}$", lead):
                        cards.append((lead, clean_title(text)))
                        continue
                cards.append((text, ""))
                continue

        if not bio_done:
            mm = re.match(r"^\s*\d+\s*[.、]?\s*(.{2,40}?)\s*[：:]\s*(.+)$", ln)
            if mm:
                head, desc = norm(mm.group(1)), norm(mm.group(2))
                en = ""
                em = EN_TOKEN.search(head)
                if em:
                    en = em.group(0)
                cn = norm(head.replace(en, "")) if en else head
                cn = re.sub(r"[（(].*?[）)]", "", cn).strip()
                if cn and not is_generic(cn):
                    r = touch(cn, en.upper() if en else "", None)
                    if r:
                        r["title"] = r["title"] or title_from_desc(desc)
                    continue
            me = CN_EN_PAREN.match(ln)
            if me:
                cn, en = me.group(1), norm(me.group(2))
                if not is_generic(cn):
                    r = touch(cn, en.upper(), None)
                    if r:
                        r["title"] = r["title"] or title_from_desc(re.sub(CN_EN_PAREN, "", ln))
                    continue
            continue

        if lang == "en":
            mn = DLG_EN.match(ln)
            if mn:
                nm = norm(mn.group(1)).upper()
                if len(nm) >= 2 and nm not in EN_STOP and not is_generic(nm):
                    r = find_any(nm) or touch("", nm, cur_ep)
                    if r:
                        bump(r, cur_ep)
            continue

        mc = DLG_CN.match(ln)
        if mc:
            nm = norm(mc.group(1))
            act = any(w in nm[2:] for w in ACTION_WORDS) if len(nm) >= 3 else False
            if 2 <= len(nm) <= 4 and not act and not is_generic(nm):
                r = find_any(nm) or touch(nm, "", cur_ep)
                if r:
                    bump(r, cur_ep)
                continue
        mn = DLG_EN.match(ln)
        if mn:
            nm = norm(mn.group(1))
            if nm.upper() not in EN_STOP and not is_generic(nm):
                r = find_any(nm) or touch("", nm.upper(), cur_ep)
                if r:
                    bump(r, cur_ep)

    # 合并字幕卡称号 / 卡片独有角色
    for nm, ti in cards:
        ti = ti or ""
        if ti and re.match(r"^[A-Za-z]", nm):
            if ti.upper().endswith(" " + nm.upper()):
                ti = ti[:-len(nm)].strip(" ,，-—")
        hit = find_any(nm)
        if hit:
            if ti:
                hit["title"] = ti or hit["title"]
            if not hit["en"] and re.match(r"^[A-Za-z]", nm):
                hit["en"] = nm
        else:
            if is_generic(nm) or len(nm) > 12:
                continue
            if re.match(r"^[A-Za-z]", nm):
                r = touch("", nm.upper(), None)
            else:
                r = touch(nm, "", None)
            if r:
                r["title"] = ti

    keep = [roles[k] for k in order if roles[k]["count"] >= 2 or roles[k]["title"]]
    keep.sort(key=lambda r: (-r["count"], r["firstEp"] or 999))
    return keep[:40]


def name_from_path(file_path):
    parts = re.split(r"[\\/]", os.path.abspath(file_path))
    for seg in reversed(parts[:-1]):
        m = re.search(r"《([^》]+)》", seg or "")
        if m and m.group(1).strip():
            return m.group(1).strip()
    for seg in reversed(parts[:-1]):
        s = re.sub(r"^\d+[-_]?", "", seg or "").replace("《", "").replace("》", "").strip()
        if s and not s.isdigit() and re.search(r"[\u4e00-\u9fffA-Za-z]", s):
            return s
    return ""


def show_name_of(path):
    base = os.path.splitext(os.path.basename(path))[0]
    base = re.sub(r"^\s*【[^】]*】", "", base)
    base = re.sub(r"^\s*\d+\s*[-_.、]\s*", "", base)
    base = base.replace("《", "").replace("》", "").strip()
    # 只剥结尾的标记词，别把名字里的「英」当英文后缀剥掉
    base = re.sub(r"[\s_\-]*(最终版|剧本原文|剧本|原文|中英双语|中英|双语|中文|英文|修订|修复|定稿)$", "", base)
    base = re.sub(r"[\s_\-]*英$", "", base)
    base = base.strip(" _-")
    if not base or base.isdigit() or len(base) < 2:
        base = name_from_path(path) or base
    return base or "未命名剧本"


def delivery_dir(showname):
    root = DELIVERY_ROOT
    try:
        if os.path.isdir(root):
            for d in os.listdir(root):
                p = os.path.join(root, d)
                if not os.path.isdir(p):
                    continue
                if d == showname or re.sub(r"^\d+[_\-.]", "", d) == showname:
                    return p
    except Exception:
        pass
    return os.path.join(root, showname)


def write_csv(chars, showname, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, showname + "_人名条.csv")
    txt_path = os.path.join(out_dir, showname + "_人名条.txt")
    names = [r.get("cn") or "" for r in chars if r.get("cn")]
    for r in chars:
        ti = r.get("title") or ""
        for n in names:
            if ti.startswith(n) and len(ti) > len(n):
                ti = ti[len(n):]
                break
        r["title"] = ti
    rows = []
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["序号", "中文名", "称号", "英文名"])
        for i, r in enumerate(chars, 1):
            cn = r.get("cn") or ""
            en = r.get("en") or ""
            ti = r.get("title") or ""
            if not cn and en:
                cn = ""
            if not en and cn and not CJK.search(cn):
                en, cn = cn, ""
            w.writerow([i, cn, ti, en])
            rows.append("%s %s" % (cn or en, ti) if ti else (cn or en))
    with open(txt_path, "w", encoding="utf-8-sig", newline="") as f:
        f.write("\r\n".join(rows))
    return [path, txt_path]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", required=True)
    ap.add_argument("--out", default="")
    a = ap.parse_args()
    src = os.path.abspath(a.file)
    if not os.path.exists(src):
        print("RESULT:" + json.dumps({"ok": False, "error": "文件不存在: " + src}, ensure_ascii=False))
        return 1
    showname = show_name_of(src)
    out_dir = os.path.abspath(a.out) if a.out else delivery_dir(showname)
    try:
        chars = parse(src)
        if not chars:
            print("RESULT:" + json.dumps({"ok": False, "error": "没提取到角色：剧本里既没有人物小传，角色行也不是「名字：台词」格式"}, ensure_ascii=False))
            return 1
        files = write_csv(chars, showname, out_dir)
        print("RESULT:" + json.dumps({
            "ok": True, "outDir": out_dir, "files": files, "count": len(chars), "show": showname,
            "chars": [{"cn": c["cn"], "en": c["en"], "title": c["title"], "ep": c["firstEp"], "n": c["count"]} for c in chars[:30]],
        }, ensure_ascii=False))
        return 0
    except Exception as e:
        print("RESULT:" + json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(main())
