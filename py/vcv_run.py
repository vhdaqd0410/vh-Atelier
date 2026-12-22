# -*- coding: utf-8 -*-
"""换音色运行器：把面板参数统一转给 v1 / v2 两个引擎。

v1 = seed-uvit-whisper-small-wavenet（22.05k，离线通用，走包里的 pipeline.py，
     支持多条候选并自动挑最像的一条）
v2 = hubert-bsqvae-small（22.05k，抑制源说话人特征最强，走 inference_v2.py，
     支持相似度/可懂度/口音情绪等参数，单次出结果）

用法：
  python vcv_run.py --pkg "<便携包>" --engine v1|v2 --source X --ref Y --out DIR [参数...]

输出：逐行透传引擎日志；结束时打印一行
  RESULT:{"ok": true, "wav": "...", "engine": "v1", "seconds": 12.3}
或
  RESULT:{"ok": false, "error": "..."}
"""
import argparse
import json
import os
import subprocess
import sys
import time

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass


def fail(msg):
    print("RESULT:" + json.dumps({"ok": False, "error": str(msg)}, ensure_ascii=False), flush=True)
    return 1


def find_newest_wav(out_dir, since):
    best, best_t = "", 0
    try:
        for n in os.listdir(out_dir):
            if not n.lower().endswith(".wav"):
                continue
            p = os.path.join(out_dir, n)
            t = os.path.getmtime(p)
            if t >= since - 1 and t > best_t:
                best_t, best = t, p
    except Exception:
        pass
    return best


def missing_v2(pkg):
    """按官方文件大小判断 v2 权重是否完整（下载中断会留下半截文件，光看存在会误判）"""
    app = os.path.join(pkg, "app")
    need = [
        ("Plachta__Seed-VC/v2/cfm_small.pth", "CFM", 353349694),
        ("Plachta__Seed-VC/v2/ar_base.pth", "AR", 358846893),
        ("Plachta__ASTRAL-quantization/bsq32/bsq32_light.pth", "BSQ32", 78156693),
        ("Plachta__ASTRAL-quantization/bsq2048/bsq2048_light.pth", "BSQ2048", 78181599),
    ]
    miss = []
    for rel, label, expect in need:
        p = os.path.join(app, "local_models", rel.replace("/", os.sep))
        size = os.path.getsize(p) if os.path.exists(p) else 0
        if size < int(expect * 0.98):
            miss.append("%s（%d/%d MB）" % (label, size // 1048576, expect // 1048576))
    return miss


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pkg", required=True, help="音色转换便携包目录")
    ap.add_argument("--engine", choices=["v1", "v2"], default="v1")
    ap.add_argument("--source", required=True)
    ap.add_argument("--ref", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--steps", type=int, default=30)
    ap.add_argument("--length-adjust", type=float, default=1.0)
    ap.add_argument("--cfg", type=float, default=0.7)
    ap.add_argument("--candidates", type=int, default=1)
    ap.add_argument("--similarity", type=float, default=0.7)
    ap.add_argument("--intelligibility", type=float, default=0.7)
    ap.add_argument("--top-p", dest="top_p", type=float, default=0.9)
    ap.add_argument("--temperature", type=float, default=1.0)
    ap.add_argument("--repetition-penalty", dest="rep_pen", type=float, default=1.0)
    ap.add_argument("--convert-style", dest="convert_style", default="false")
    a = ap.parse_args()

    # 一律用绝对路径：引擎子进程会切到 app 目录，相对路径会失效
    a.pkg = os.path.abspath(a.pkg)
    a.source = os.path.abspath(a.source)
    a.ref = os.path.abspath(a.ref)
    a.out = os.path.abspath(a.out)

    py = os.path.join(a.pkg, "runtime", "python", "python.exe")
    app = os.path.join(a.pkg, "app")
    if not os.path.exists(py):
        return fail("找不到便携包 python: " + py)
    if not os.path.exists(a.source):
        return fail("源音频不存在: " + a.source)
    if not os.path.exists(a.ref):
        return fail("参考音频不存在: " + a.ref)
    os.makedirs(a.out, exist_ok=True)

    steps = max(4, min(100, int(a.steps)))
    tag = "vc_" + time.strftime("%Y%m%d_%H%M%S")

    if a.engine == "v2":
        miss = missing_v2(a.pkg)
        if miss:
            return fail("缺少 v2 权重（%s）。可运行 app/fetch_models.py 或手动放到 app/local_models 下" % "、".join(miss))
        cmd = [py, os.path.join(app, "inference_v2.py"),
               "--source", a.source,
               "--target", a.ref,
               "--output", a.out,
               "--diffusion-steps", str(steps),
               "--length-adjust", str(a.length_adjust),
               "--similarity-cfg-rate", str(a.similarity),
               "--intelligibility-cfg-rate", str(a.intelligibility),
               "--top-p", str(a.top_p),
               "--temperature", str(a.temperature),
               "--repetition-penalty", str(a.rep_pen),
               "--convert-style", str(a.convert_style).lower()]
    else:
        cands = max(1, min(6, int(a.candidates)))
        cmd = [py, os.path.join(app, "pipeline.py"), a.source,
               "--target", a.ref,
               "--out", a.out,
               "--tag", tag,
               "--steps", str(steps),
               "--cfg", str(a.cfg),
               "--candidates", str(cands)]

    env = dict(os.environ)
    env.update({
        "HF_HOME": os.path.join(app, "cache"),
        "TRANSFORMERS_OFFLINE": "1",
        "HF_HUB_OFFLINE": "1",
        "PYTHONIOENCODING": "utf-8",
        "PYTHONUTF8": "1",
    })

    print("[runner] engine=%s steps=%d" % (a.engine, steps), flush=True)
    print("[runner] " + " ".join('"%s"' % c if " " in c else c for c in cmd[1:]), flush=True)
    t0 = time.time()
    try:
        import tempfile
        work = None
        if a.engine == 'v2':
            from vcv_offline import prepare_config
            work = tempfile.TemporaryDirectory(prefix="vh_v2_")
            prepare_config(app, work.name)
        proc = subprocess.Popen(cmd, cwd=work.name if work else app, env=env, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                                errors="replace", bufsize=1)
        for line in proc.stdout:
            line = line.rstrip("\r\n")
            if line:
                print(line, flush=True)
        code = proc.wait()
    except Exception as e:
        return fail("启动引擎失败: %s" % e)

    finally:
        if work:
            work.cleanup()
    dt = round(time.time() - t0, 1)
    if code != 0:
        return fail("引擎退出码 %d（用时 %.1fs）" % (code, dt))

    wav = find_newest_wav(a.out, t0)
    if not wav:
        return fail("引擎结束但没找到输出 wav")
    print("RESULT:" + json.dumps({"ok": True, "wav": wav, "engine": a.engine,
                                  "seconds": dt, "steps": steps}, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
