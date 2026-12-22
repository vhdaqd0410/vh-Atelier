"""Seed-VC V2 使用主插件模型和便携包的本地模型，无需改写便携包。"""
from pathlib import Path


def model_dir():
    return Path(__file__).resolve().parents[1] / 'models' / 'seed-v2' / 'facebook__hubert-large-ll60k'


def prepare_config(app, work):
    """为本次转换建立独立配置，保留便携包原件及已有的自定义路径。"""
    app = Path(app)
    rel = 'configs/v2/vc_wrapper.yaml'
    cfg = (app / rel).read_text(encoding='utf-8')
    for repo, required in [('openai/whisper-small', ['tokenizer.json', 'config.json']),
                           ('facebook/hubert-large-ll60k', ['config.json', 'preprocessor_config.json', 'pytorch_model.bin']),
                           ('nvidia/bigvgan_v2_22khz_80band_256x', ['config.json', 'bigvgan_generator.pt'])]:
        roots = [app / 'local_models' / repo.replace('/', '__')]
        if repo.startswith('facebook/'):
            roots.insert(0, model_dir())
        for root in roots:
            if repo.startswith('facebook/') and root == model_dir():
                weights = root / 'pytorch_model.bin'
                if not weights.is_file() or weights.stat().st_size != 1261920069:
                    continue
            if all((root / f).is_file() and (root / f).stat().st_size > 0 for f in required):
                cfg = cfg.replace('"' + repo + '"', '"' + root.as_posix() + '"')
                break
    dest = Path(work) / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(cfg, encoding='utf-8')
