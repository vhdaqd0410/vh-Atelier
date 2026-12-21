# -*- coding: utf-8 -*-
"""换音色面板（voiceconv）自检。

A 静态：面板接线、引擎/参数控件、参数说明文案、跑步器参数透传
B 引擎：便携包可用性、v2 权重是否就位
C 端到端：设 VH_VCV_E2E=1 时真跑（v1 快；v2 需权重，默认跳过）
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PKG_CANDIDATES = [
    r"F:\OH-WorkSpace\音色转换_便携版",
    r"D:\音色转换_便携版",
    r"C:\音色转换_便携版",
]

passed = 0
failed = 0
skipped = 0


def chk(name, cond, extra=""):
    global passed, failed
    if cond:
        passed += 1
        print("  [OK] " + name)
    else:
        failed += 1
        print("  [FAIL] " + name + ((" -> " + str(extra)) if extra else ""))


def skip(name, why=""):
    global skipped
    skipped += 1
    print("  [SKIP] " + name + (("：" + why) if why else ""))


def read(p):
    with open(p, "rb") as f:
        return f.read().decode("utf-8-sig", errors="replace")


def main():
    js = os.path.join(ROOT, "js", "voiceconv.js")
    runner = os.path.join(ROOT, "py", "vcv_run.py")
    html = read(os.path.join(ROOT, "index.html"))
    mainjs = read(os.path.join(ROOT, "js", "main.js"))

    print("=== A. 面板接线 ===")
    chk("js/voiceconv.js 存在", os.path.exists(js))
    fetcher = os.path.join(ROOT, "py", "vcv_fetch_v2.py")
    chk("py/vcv_run.py 存在", os.path.exists(runner))
    chk("py/vcv_fetch_v2.py 存在", os.path.exists(fetcher))
    if not (os.path.exists(js) and os.path.exists(runner)):
        return finish()

    code = read(js)
    rcode = read(runner)
    for label, path in (("voiceconv.js", js), ("vcv_run.py", runner), ("vcv_fetch_v2.py", fetcher)):
        if path.endswith(".js"):
            r = subprocess.run(["node", "--check", path], capture_output=True, text=True,
                               encoding="utf-8", errors="replace")
        else:
            r = subprocess.run([sys.executable, "-m", "py_compile", path], capture_output=True)
        chk("%s 语法可解析" % label, r.returncode == 0, (r.stderr or "")[:200])

    chk("底部 tab 有「换音色」", 'data-tab="voiceconv"' in html)
    chk("有 panel-voiceconv", 'id="panel-voiceconv"' in html)
    chk("引入了 js/voiceconv.js", 'src="js/voiceconv.js"' in html)
    chk("main.js 注册面板", "voiceconv: document.getElementById('panel-voiceconv')" in mainjs)
    chk("main.js 归入声音组", "audio: { members: soundTabs.map(" in mainjs and
        "document.querySelectorAll('.sound-options .tab')" in mainjs and
        re.search(r'data-tools="voice"[^>]*>[^<]*(?:(?!</div>).)*data-tab="voiceconv"', html, re.S) is not None)

    ids = ["vcvGen", "vcvStop", "vcvInsBtn", "vcvBinBtn", "vcvGrabClip", "vcvRefSel",
           "vcvSrcRow", "vcvProg", "vcvOutWave", "vcvInsTrack", "vcvInsPos", "vcvPkgSave",
           "vcvEngine", "vcvV1Box", "vcvV2Box", "vcvSteps", "vcvCfgRate", "vcvCands",
           "vcvSim", "vcvIntel", "vcvLenAdj", "vcvTopP", "vcvTemp", "vcvRepPen", "vcvStyle",
           "vcvFetchV2"]
    for i in ids:
        chk("面板有 #%s" % i, ('id="%s"' % i) in html)

    # 参数说明必须写清楚（用户明确要求）
    for text in ["扩散采样步数", "控制「多贴参考音色」", "候选数", "相似度越高越贴参考音色",
                 "可懂度越高字越清楚", "对齐画面时长", "重复惩罚", "口音", "情绪"]:
        chk("有参数说明：%s" % text, text in html)

    chk("引擎选择 v1/v2", 'id="vcvEngine"' in html and ">v1" in html.replace("\n", "") and ">v2" in html.replace("\n", ""))

    for api in ["vcGetSelectedClipStr", "vcInsertToTimelineStr", "vcGetAudioTracks",
                "vcImportToBinStr", "vcGetPlayerPosition"]:
        chk("调用宿主 %s" % api, api in code)

    chk("面板调用 py/vcv_run.py", "vcv_run.py" in code)
    chk("面板能下载 v2 权重", "vcv_fetch_v2.py" in code and "fetchV2Weights" in code)
    for a in ["--engine", "--pkg", "--similarity", "--intelligibility", "--top-p",
              "--temperature", "--repetition-penalty", "--convert-style", "--length-adjust", "--candidates"]:
        chk("跑步器参数 %s" % a, a in code)

    for a in ["--desktop", "--steps"]:
        pass
    for a in ["--steps", "--cfg", "--candidates", "--similarity", "--intelligibility",
              "--top-p", "--temperature", "--repetition-penalty", "--convert-style", "--length-adjust"]:
        chk("runner 接收 %s" % a, a in rcode)
    chk("runner 支持 v1/v2", "choices=[\"v1\", \"v2\"]" in rcode)
    chk("runner 缺 v2 权重时给出中文提示", "缺少 v2 权重" in rcode)
    chk("runner 输出 RESULT 行", "RESULT:" in rcode)

    print("\n=== B. 引擎与权重 ===")
    pkg = next((p for p in PKG_CANDIDATES if os.path.exists(p)), "")
    if not pkg:
        skip("本机未安装「音色转换_便携版」，跳过引擎检查")
        return finish()
    py = os.path.join(pkg, "runtime", "python", "python.exe")
    app = os.path.join(pkg, "app")
    chk("便携包 python.exe", os.path.exists(py), py)
    chk("app/pipeline.py（v1）", os.path.exists(os.path.join(app, "pipeline.py")))
    chk("app/inference_v2.py（v2 代码）", os.path.exists(os.path.join(app, "inference_v2.py")))
    need = {
        "v2 cfm_small": (os.path.join(app, "local_models", "Plachta__Seed-VC", "v2", "cfm_small.pth"), 353349694),
        "v2 ar_base": (os.path.join(app, "local_models", "Plachta__Seed-VC", "v2", "ar_base.pth"), 358846893),
        "BSQ32": (os.path.join(app, "local_models", "Plachta__ASTRAL-quantization", "bsq32", "bsq32_light.pth"), 78156693),
        "BSQ2048": (os.path.join(app, "local_models", "Plachta__ASTRAL-quantization", "bsq2048", "bsq2048_light.pth"), 78181599),
    }
    for label, (path_, expect) in need.items():
        size = os.path.getsize(path_) if os.path.exists(path_) else 0
        if size >= expect * 0.98:
            chk("%s 权重完整（%.0fMB）" % (label, size / 1048576), True)
        else:
            skip("%s 权重未下完（%.0f/%.0fMB）" % (label, size / 1048576, expect / 1048576),
                 "面板点「⬇ v2 权重」可续传")

    print("\n=== C. 端到端 ===")
    if os.environ.get("VH_VCV_E2E") != "1":
        skip("端到端实跑", "设 VH_VCV_E2E=1 才跑（约 10~60 秒 + GPU 占用）")
        return finish()
    run_e2e(pkg, py, app, runner)

    return finish()


def run_e2e(pkg, py, app, runner):
    refs_dir = os.path.join(app, "refs")
    refs = [f for f in os.listdir(refs_dir) if f.lower().endswith((".mp3", ".wav"))]
    if not refs:
        skip("端到端实跑", "refs 空")
        return
    ref = os.path.join(refs_dir, refs[0])
    tmp = tempfile.mkdtemp(prefix="vcv-e2e-")
    try:
        src = os.path.join(tmp, "src.wav")
        r = subprocess.run([py, "-c",
                            "import imageio_ffmpeg,subprocess,sys;"
                            "ff=imageio_ffmpeg.get_ffmpeg_exe();"
                            "subprocess.run([ff,'-y','-t','2.5','-i',sys.argv[1],'-vn','-ac','2','-ar','44100',"
                            "'-c:a','pcm_s16le',sys.argv[2]],check=True)",
                            ref, src], capture_output=True, text=True, encoding="utf-8", errors="replace")
        if not os.path.exists(src):
            chk("端到端：切源音频", False, (r.stderr or "")[-300:])
            return
        out = os.path.join(tmp, "out")
        os.makedirs(out, exist_ok=True)
        cmd = [py, runner, "--pkg", pkg, "--engine", "v1", "--source", src,
               "--ref", ref, "--out", out, "--steps", "10", "--cfg", "0.7", "--candidates", "1"]
        r2 = subprocess.run(cmd, capture_output=True, timeout=900, text=True,
                            encoding="utf-8", errors="replace")
        ok = "RESULT:" in (r2.stdout or "") and '"ok": true' in (r2.stdout or "")
        chk("端到端 v1：产出 wav", ok, ((r2.stdout or "")[-300:] + (r2.stderr or "")[-200:]))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def finish():
    print("\n通过 %d / 失败 %d / 跳过 %d" % (passed, failed, skipped))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
