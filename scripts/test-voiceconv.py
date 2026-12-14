# -*- coding: utf-8 -*-
"""换音色面板（voiceconv）自检。

A 静态：面板接线（tab / 面板 / 脚本 / main.js 注册 / 关键 id / host 接口 / pipeline 参数）
B 引擎：本机便携包是否可用（python.exe、app/pipeline.py、refs 参考音频）
C 端到端：设 VH_VCV_E2E=1 时真跑一次 2.5 秒样本（默认跳过，耗时约 10 秒且占用 GPU）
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
    html = read(os.path.join(ROOT, "index.html"))
    mainjs = read(os.path.join(ROOT, "js", "main.js"))

    print("=== A. 面板接线 ===")
    chk("js/voiceconv.js 存在", os.path.exists(js))
    if not os.path.exists(js):
        return finish()
    code = read(js)
    r = subprocess.run(["node", "--check", js], capture_output=True, text=True, encoding="utf-8",
                       errors="replace")
    chk("voiceconv.js 语法可解析", r.returncode == 0, (r.stderr or "")[:200])

    chk("底部 tab 有「换音色」", 'data-tab="voiceconv"' in html and "换音色" in html)
    chk("有 panel-voiceconv", 'id="panel-voiceconv"' in html)
    chk("引入了 js/voiceconv.js", 'src="js/voiceconv.js"' in html)
    chk("main.js 注册面板", "voiceconv: document.getElementById('panel-voiceconv')" in mainjs)
    chk("main.js 归入声音组", re.search(r"audio:\s*\{\s*members:\s*\[[^\]]*'voiceconv'", mainjs) is not None)

    for i in ["vcvGen", "vcvStop", "vcvInsBtn", "vcvBinBtn", "vcvGrabClip", "vcvRefSel",
              "vcvSrcRow", "vcvProg", "vcvOutWave", "vcvInsTrack", "vcvInsPos", "vcvPkgSave"]:
        chk("面板有 #%s" % i, ('id="%s"' % i) in html)

    for api in ["vcGetSelectedClipStr", "vcInsertToTimelineStr", "vcGetAudioTracks",
                "vcImportToBinStr", "vcGetPlayerPosition"]:
        chk("调用宿主 %s" % api, api in code)

    for flag in ["--target", "--out", "--tag", "--steps", "--cfg", "--candidates"]:
        chk("pipeline 参数 %s" % flag, flag in code)

    chk("结果插入带 vcInsertPayload", "vcInsertPayload" in code, "")
    chk("停止用 taskkill /T /F", "/T" in code and "/F" in code)

    print("\n=== B. 引擎 ===")
    pkg = next((p for p in PKG_CANDIDATES if os.path.exists(p)), "")
    if pkg:
        py = os.path.join(pkg, "runtime", "python", "python.exe")
        pipe = os.path.join(pkg, "app", "pipeline.py")
        chk("便携包 python.exe", os.path.exists(py), py)
        chk("便携包 app/pipeline.py", os.path.exists(pipe), pipe)
        refs_dir = os.path.join(pkg, "app", "refs")
        refs = [f for f in os.listdir(refs_dir) if f.lower().endswith((".wav", ".mp3", ".flac", ".m4a"))] \
            if os.path.isdir(refs_dir) else []
        chk("refs 里有参考音频", len(refs) > 0, refs)
    else:
        skip("本机未安装「音色转换_便携版」，跳过引擎检查")

    print("\n=== C. 端到端 ===")
    if os.environ.get("VH_VCV_E2E") != "1":
        skip("端到端实跑", "设 VH_VCV_E2E=1 才跑（约 10 秒 + GPU 占用）")
    elif not pkg:
        skip("端到端实跑", "没有便携包")
    else:
        run_e2e(pkg)

    return finish()


def run_e2e(pkg):
    py = os.path.join(pkg, "runtime", "python", "python.exe")
    app = os.path.join(pkg, "app")
    pipe = os.path.join(app, "pipeline.py")
    refs_dir = os.path.join(app, "refs")
    refs = [f for f in os.listdir(refs_dir) if f.lower().endswith((".mp3", ".wav"))]
    if not refs:
        skip("端到端实跑", "refs 空")
        return
    ref = os.path.join(refs_dir, refs[0])
    tmp = tempfile.mkdtemp(prefix="vcv-e2e-")
    try:
        # 用参考音频本身裁 2.5 秒当源
        src = os.path.join(tmp, "src.wav")
        try:
            import wave  # noqa: F401
            subprocess.run([sys.executable, "-c", "pass"], check=False)
        except Exception:
            pass
        # 用包里的 ffmpeg 更稳：imageio_ffmpeg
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
        args = [py, pipe, src, "--target", ref, "--out", out, "--tag", "e2e",
                "--steps", "10", "--cfg", "0.7", "--candidates", "1"]
        env = dict(os.environ, HF_HOME=os.path.join(app, "cache"), TRANSFORMERS_OFFLINE="1",
                   HF_HUB_OFFLINE="1", PYTHONIOENCODING="utf-8", PYTHONUTF8="1")
        r2 = subprocess.run(args, cwd=app, env=env, capture_output=True, timeout=600)
        outs = [f for f in os.listdir(out) if f.startswith("e2e") and f.endswith(".wav")] if os.path.isdir(out) else []
        chk("端到端：产出 wav", len(outs) > 0, (r2.stderr or b"").decode("utf-8", "replace")[-300:])
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def finish():
    print("\n通过 %d / 失败 %d / 跳过 %d" % (passed, failed, skipped))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
