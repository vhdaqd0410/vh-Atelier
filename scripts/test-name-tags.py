# -*- coding: utf-8 -*-
"""剧本阅读器「提取人名条」自检。

A 静态：按钮接线、弹窗、打开目录
B 真实解析：现造一份 docx（小传 + 对白 + 字幕卡 + 动作句 + 群像），验证角色/称号/过滤
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
passed = failed = skipped = 0


def chk(name, cond, extra=""):
    global passed, failed
    if cond:
        passed += 1
        print("  [OK] " + name)
    else:
        failed += 1
        print("  [FAIL] " + name + ((" -> " + str(extra)) if extra else ""))


def read(p):
    with open(p, "rb") as f:
        return f.read().decode("utf-8-sig", errors="replace")


def make_docx(path, paras):
    ct = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>'''
    body = "".join(
        '<w:p><w:r><w:t xml:space="preserve">%s</w:t></w:r></w:p>' % p.replace("&", "&amp;").replace("<", "&lt;")
        for p in paras)
    doc = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
           '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
           '<w:body>' + body + '</w:body></w:document>')
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", ct)
        z.writestr("word/document.xml", doc)


def main():
    print("=== A. 接线 ===")
    js = os.path.join(ROOT, "js", "script.js")
    py = os.path.join(ROOT, "py", "name_extract.py")
    chk("py/name_extract.py 存在", os.path.exists(py))
    code = read(js)
    chk("读者器有「提取人名条」按钮", "提取人名条" in code and "nameBtn" in code)
    chk("调用 py/name_extract.py", "name_extract.py" in code)
    chk("结果弹窗带「打开文件位置」", "打开文件位置" in code and "explorer.exe" in code)
    chk("用当前剧本路径 docxPath", "name_extract.py', '--file', docxPath" in code or "'--file', docxPath" in code)
    chk("默认交付到桌面「短剧剧本交付」", "短剧剧本交付" in read(py))

    print("\n=== B. 真实解析 ===")
    tmp = tempfile.mkdtemp(prefix="nt-test-")
    try:
        src = os.path.join(tmp, "测试剧本.docx")
        make_docx(src, [
            "1. 何飞 HE FEI：男主，集团继承人",
            "2. 李木子：女主，首席设计师",
            "第一集",
            "何飞：你来了。",
            "李木子（笑）：嗯。",
            "【字幕：李木子，首席设计师】",
            "路人：快跑！",
            "何飞踩着李父的手：别出声。",
            "何飞：走吧。",
            "李木子：好。",
            "第二集",
            "何飞：又见面了。",
            "李木子：是啊。",
        ])
        out = os.path.join(tmp, "out")
        r = subprocess.run([sys.executable, py, "--file", src, "--out", out],
                           capture_output=True, text=True, encoding="utf-8", errors="replace")
        line = (r.stdout or "").strip().splitlines()[-1] if r.stdout else ""
        d = json.loads(line.replace("RESULT:", "")) if line.startswith("RESULT:") else {}
        chk("解析成功", bool(d.get("ok")), (r.stdout or "")[-300:] + (r.stderr or "")[-200:])
        chars = d.get("chars") or []
        names = [(c.get("cn") or c.get("en") or "") for c in chars]
        chk("抓到主角 何飞", "何飞" in names, names)
        chk("抓到女主 李木子", "李木子" in names, names)
        chk("过滤群像「路人」", "路人" not in names, names)
        chk("过滤动作句「何飞踩着李父的手」", all("踩着" not in n for n in names), names)
        lmz = next((c for c in chars if (c.get("cn") or c.get("en")) == "李木子"), None)
        chk("字幕卡给了称号", bool(lmz and lmz.get("title") == "首席设计师"), lmz)
        chk("首见集正确", bool(lmz and lmz.get("ep") == 1), lmz)
        files = d.get("files") or []
        chk("产出 CSV + TXT 两份", len(files) == 2 and files[1].endswith(".txt"), files)
        if files:
            csv_text = read(files[0])
            header = csv_text.splitlines()[0] if csv_text else ""
            chk("表头是 序号/中文名/称号/英文名", header == "序号,中文名,称号,英文名", header)
            chk("CSV 里有何飞与李木子", "何飞" in csv_text and "李木子" in csv_text)
            chk("CSV 里带称号", "首席设计师" in csv_text, csv_text.splitlines()[:3])
            txt_text = read(files[1]) if len(files) > 1 else ""
            chk("TXT 是「名字 称号」", ("李木子 首席设计师" in txt_text), txt_text.splitlines()[:3])
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    print("\n通过 %d / 失败 %d / 跳过 %d" % (passed, failed, skipped))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
