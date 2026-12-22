# -*- coding: utf-8 -*-
"""下载 Seed-VC v2 所需权重（约 870MB）到便携包 local_models。

可断点续传：中断后重跑会接着下；下完按大小校验，不完整会重试。
用法：
  python vcv_fetch_v2.py --pkg "<便携包>"
输出逐行进度，结束打印 RESULT:{"ok":true,...} / RESULT:{"ok":false,"error":...}
"""
import argparse
import json
import os
import subprocess
import sys
import time
import urllib.request

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

FILES = [
    ("Plachta/Seed-VC", "v2/cfm_small.pth", 353349694),
    ("Plachta/Seed-VC", "v2/ar_base.pth", 358846893),
    ("Plachta/ASTRAL-quantization", "bsq32/bsq32_light.pth", 78156693),
    ("Plachta/ASTRAL-quantization", "bsq2048/bsq2048_light.pth", 78181599),
]

BASE = "https://hf-mirror.com/{repo}/resolve/main/{name}?download=true"
UA = {"User-Agent": "Mozilla/5.0"}


def log(*a):
    print(*a, flush=True)


def total_of(url, fallback):
    try:
        req = urllib.request.Request(url, headers=dict(UA, Range="bytes=0-0"))
        with urllib.request.urlopen(req, timeout=40) as r:
            cr = r.headers.get("Content-Range") or ""
            if "/" in cr:
                return int(cr.split("/")[-1])
    except Exception:
        pass
    return fallback


def fetch(repo, name, known_total, pkg):
    dest = os.path.join(pkg, "app", "local_models", repo.replace("/", "__"), name.replace("/", os.sep))
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    url = BASE.format(repo=repo, name=name)
    total = known_total or total_of(url, 0)
    if not total:
        log("[warn] %s 拿不到文件大小，按已知值继续" % name)
        total = 0
    have = os.path.getsize(dest) if os.path.exists(dest) else 0
    if total and have >= total:
        log("[ok] %s 已在位（%.0fMB）" % (name, have / 1048576.0))
        return True

    for attempt in range(1, 21):
        have = os.path.getsize(dest) if os.path.exists(dest) else 0
        if total and have >= total:
            break
        log("[下载] %s 第%d次，%.0f/%.0fMB" % (name, attempt, have / 1048576.0, total / 1048576.0 if total else 0))
        p = subprocess.Popen(["curl.exe", "-sS", "-L", "--retry", "5", "--retry-delay", "2",
                              "--retry-all-errors", "--max-time", "1800", "-C", "-", "-o", dest, url],
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        last = -1
        while p.poll() is None:
            time.sleep(2)
            cur = os.path.getsize(dest) if os.path.exists(dest) else 0
            if total and (cur - last) >= 8 * 1024 * 1024:
                last = cur
                log("  %s %.0f/%.0fMB（%d%%）" % (name, cur / 1048576.0, total / 1048576.0,
                                              int(cur * 100 / total)))
        time.sleep(1)

    have = os.path.getsize(dest) if os.path.exists(dest) else 0
    ok = (not total) or have >= total
    log(("[ok] " if ok else "[未完成] ") + "%s %.0fMB" % (name, have / 1048576.0))
    return ok


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pkg", required=True)
    a = ap.parse_args()
    pkg = os.path.abspath(a.pkg)
    if not os.path.exists(os.path.join(pkg, "runtime", "python", "python.exe")):
        print("RESULT:" + json.dumps({"ok": False, "error": "便携包路径不对: " + pkg}, ensure_ascii=False), flush=True)
        return 1
    ok_all = True
    for repo, name, size in FILES:
        try:
            if not fetch(repo, name, size, pkg):
                ok_all = False
        except Exception as e:
            ok_all = False
            log("[err] %s -> %s" % (name, e))
    print("RESULT:" + json.dumps({"ok": ok_all}, ensure_ascii=False), flush=True)
    return 0 if ok_all else 1


if __name__ == "__main__":
    sys.exit(main())
