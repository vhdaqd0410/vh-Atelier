"""离线英中双向字幕和剧本翻译。文本仅通过本机管道传入，不记录正文。"""
import json
import sys
from functools import lru_cache
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8", errors="strict")
sys.stderr.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, str(Path(__file__).resolve().parent))
from desk_translate import load

get_model = lru_cache(maxsize=2)(load)


def translate(request):
    pair = request.get("pair")
    lines = request.get("lines")
    if pair not in ("zh-en", "en-zh") or not isinstance(lines, list) or not 1 <= len(lines) <= 32:
        raise ValueError()
    folder = Path(request["folder"])
    if not folder.is_absolute() or folder.name != pair or str(folder).startswith(("\\\\", "//")):
        raise ValueError()
    if any(not isinstance(line, str) or len(line) > 12000 for line in lines):
        raise ValueError()
    model, source, target, argos = get_model(folder)
    chunks, owner = [], []
    for index, line in enumerate(lines):
        tokens = source.encode(line, out_type=str)
        for start in range(0, len(tokens), 240):
            chunks.append(tokens[start:start+240] + ([] if argos else ["</s>"]))
            owner.append(index)
    replies = model.translate_batch(chunks, beam_size=3, max_batch_size=16,
                                    max_decoding_length=480) if chunks else []
    if len(replies) != len(owner):
        raise RuntimeError()
    grouped = [[] for _ in lines]
    for index, result in zip(owner, replies):
        tokens = result.hypotheses[0]
        value = ("".join(tokens).replace("▁", " ").strip() if argos else target.decode(tokens))
        grouped[index].append(value.strip())
    return [" ".join(pieces).strip() for pieces in grouped]


if __name__ == "__main__":
    for raw in sys.stdin.buffer:
        try:
            out = {"out": translate(json.loads(raw.decode("utf-8-sig")))}
        except Exception:
            out = {"error": "本机翻译失败，请检查中英语言包和字幕环境"}
        print(json.dumps(out, ensure_ascii=False), flush=True)
