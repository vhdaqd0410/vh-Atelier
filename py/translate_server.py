# -*- coding: utf-8 -*-
"""本地离线翻译服务（MarianMT / opus-mt，CPU）。

启动：python translate_server.py --models "<collect/translate_models>" [--port 17895]
接口：
  GET  /health                       -> {"ok":true,"loaded":[...]}
  POST /translate  {"texts":[...], "to":"zh"|"en"}  -> {"ok":true,"out":[...]}
      （也支持 ?text=...&to=zh 的 GET）
模型按需加载：第一次请求某方向会加载模型（约 5~15 秒），之后每句约 0.3~1.5 秒。
"""
import argparse
import json
import os
import re
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

LOCK = threading.Lock()
PIPES = {}
MODEL_ROOT = ""


def log(*a):
    print(time.strftime("[%H:%M:%S]"), *a, flush=True)


def load_pipe(direction):
    """direction: 'en-zh' / 'zh-en'；返回 (tokenizer, model)

    transformers 5.x 已经删掉 pipeline("translation") 任务，这里直接用
    AutoTokenizer + AutoModelForSeq2SeqLM（Marian），更可控也更快。
    """
    if direction in PIPES:
        return PIPES[direction]
    import torch
    from transformers import AutoTokenizer, AutoModelForSeq2SeqLM
    d = os.path.join(MODEL_ROOT, "opus-mt-" + direction)
    if not os.path.isdir(d):
        raise RuntimeError("模型目录不存在: " + d)
    t0 = time.time()
    tok = AutoTokenizer.from_pretrained(d)
    model = AutoModelForSeq2SeqLM.from_pretrained(d)
    model.eval()
    try:
        model.to("cpu")
    except Exception:
        pass
    PIPES[direction] = (tok, model)
    log("模型已加载", direction, "%.1fs" % (time.time() - t0))
    return PIPES[direction]


def pick_direction(text, to):
    if to == "zh":
        return "en-zh"
    if to == "en":
        return "zh-en"
    if any(0x4E00 <= ord(ch) <= 0x9FFF for ch in text):
        return "zh-en"
    return "en-zh"


def do_translate(texts, to):
    import torch
    res = [""] * len(texts)
    groups = {}
    for i, t in enumerate(texts):
        groups.setdefault(pick_direction(t, to), []).append((i, t))
    for d, items in groups.items():
        tok, model = load_pipe(d)
        chunk = [t for _, t in items]
        with LOCK:
            batch = tok(chunk, return_tensors="pt", padding=True, truncation=True, max_length=512)
            # 输出长度按输入自适应，避免短句被拉长跑偏
            src_len = int(batch["input_ids"].shape[1])
            new_tokens = max(48, min(320, src_len * 3))
            with torch.no_grad():
                out = model.generate(**batch, max_new_tokens=new_tokens, num_beams=4,
                                     no_repeat_ngram_size=3, length_penalty=1.0)
            preds = tok.batch_decode(out, skip_special_tokens=True)
            preds = list(preds)
            # 极短句（如「Where is she?」）beam 搜索容易跑偏、夹英文；这类改贪心再挑一次
            for j, (idx, src) in enumerate(items):
                outtxt = str(preds[j]).strip()
                if d == "en-zh" and len(re.findall(r"[A-Za-z]{3,}", outtxt)) >= 1:
                    one = tok([src], return_tensors="pt", padding=True, truncation=True, max_length=512)
                    with torch.no_grad():
                        o2 = model.generate(**one, max_new_tokens=96, num_beams=1,
                                            no_repeat_ngram_size=3)
                    alt = tok.batch_decode(o2, skip_special_tokens=True)[0].strip()
                    if len(re.findall(r"[A-Za-z]{3,}", alt)) < len(re.findall(r"[A-Za-z]{3,}", outtxt)):
                        preds[j] = alt
        for (idx, _), p in zip(items, preds):
            res[idx] = str(p).strip()
    return res


class Handler(BaseHTTPRequestHandler):
    def _send(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()

    def do_GET(self):
        try:
            from urllib.parse import urlparse, parse_qs
            u = urlparse(self.path)
            q = parse_qs(u.query)
            if u.path == "/health":
                self._send({"ok": True, "loaded": list(PIPES.keys()), "models": MODEL_ROOT})
                return
            if u.path == "/translate":
                text = (q.get("text") or [""])[0]
                to = (q.get("to") or ["zh"])[0]
                if not text.strip():
                    self._send({"ok": False, "error": "空文本"}, 400)
                    return
                t0 = time.time()
                out = do_translate([text], to)
                self._send({"ok": True, "out": out, "ms": int((time.time() - t0) * 1000)})
                return
            self._send({"ok": False, "error": "not found"}, 404)
        except Exception as e:
            self._send({"ok": False, "error": str(e)}, 500)

    def do_POST(self):
        try:
            from urllib.parse import urlparse
            if urlparse(self.path).path != "/translate":
                self._send({"ok": False, "error": "not found"}, 404)
                return
            n = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(n).decode("utf-8", "replace") if n else "{}"
            log("POST 收到 bytes=%d body=%d" % (n, len(raw)))
            j = json.loads(raw or "{}")
            texts = j.get("texts")
            to = str(j.get("to") or "zh")
            if texts is None and j.get("text"):
                texts = [j["text"]]
            if not isinstance(texts, list) or not texts:
                self._send({"ok": False, "error": "texts 为空"}, 400)
                return
            t0 = time.time()
            out = do_translate([str(x) for x in texts], to)
            self._send({"ok": True, "out": out, "ms": int((time.time() - t0) * 1000)})
        except Exception as e:
            self._send({"ok": False, "error": str(e)}, 500)

    def log_message(self, fmt, *args):
        pass


def main():
    global MODEL_ROOT
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", required=True)
    ap.add_argument("--port", type=int, default=17895)
    ap.add_argument("--warm", action="store_true")
    a = ap.parse_args()
    MODEL_ROOT = os.path.abspath(a.models)
    if a.warm:
        for d in ("en-zh", "zh-en"):
            try:
                if os.path.isdir(os.path.join(MODEL_ROOT, "opus-mt-" + d)):
                    load_pipe(d)
            except Exception as e:
                log("预热失败", d, e)
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)
    log("listening", a.port, "models", MODEL_ROOT)
    srv.serve_forever()


if __name__ == "__main__":
    main()
