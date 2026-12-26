"""超分站本地凭据保护。账号标识只用于区分文件，Windows 负责加解密。"""
import base64
import ctypes
import json
import os
from pathlib import Path
import re
import tempfile


class _Blob(ctypes.Structure):
    _fields_ = [('size', ctypes.c_uint32), ('ptr', ctypes.c_void_p)]


def _dpapi(data, topic, decrypt=False):
    if os.name != 'nt':
        raise OSError('当前系统没有 Windows 凭据保护，不保存明文')
    lib = ctypes.WinDLL('crypt32', use_last_error=True)
    free = ctypes.WinDLL('kernel32', use_last_error=True).LocalFree
    free.argtypes = [ctypes.c_void_p]
    free.restype = ctypes.c_void_p
    method = lib.CryptUnprotectData if decrypt else lib.CryptProtectData
    method.argtypes = [ctypes.POINTER(_Blob), ctypes.c_void_p, ctypes.POINTER(_Blob),
                       ctypes.c_void_p, ctypes.c_void_p, ctypes.c_uint32, ctypes.POINTER(_Blob)]
    method.restype = ctypes.c_int
    entropy = ('vh-atl/enhance/' + topic).encode('ascii')
    buf = ctypes.create_string_buffer(data)
    salt = ctypes.create_string_buffer(entropy)
    src = _Blob(len(data), ctypes.addressof(buf))
    info = _Blob(len(entropy), ctypes.addressof(salt))
    out = _Blob()
    if not method(ctypes.byref(src), None, ctypes.byref(info), None, None, 1, ctypes.byref(out)):
        raise OSError('请使用原 Windows 用户读取本机凭据')
    try:
        return ctypes.string_at(out.ptr, out.size)
    finally:
        ctypes.memset(out.ptr, 0, out.size)
        free(out.ptr)


def profile():
    name = os.environ.get('VH_EN_PROFILE', '')
    return name if re.fullmatch(r'(?:personal|[0-9a-f]{32})', name) else ''


def directory(root):
    name = profile()
    if name == 'personal':
        return Path(root)
    return Path(root) / 'enhance-profiles' / (name or 'unavailable')


def save(path, value, topic=None):
    path = Path(path)
    owner = topic or profile()
    if not owner or path.is_symlink():
        raise ValueError('本机配置位置不可用')
    context = owner + '/' + path.name
    raw = json.dumps(value, ensure_ascii=False).encode('utf8')
    blob = _dpapi(raw, context)
    if _dpapi(blob, context, True) != raw:
        raise ValueError('加密回读不一致，原设置未更改')
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile('w', encoding='utf8', dir=path.parent, delete=False) as file:
        tmp = Path(file.name)
        json.dump({'dpapiV1': base64.b64encode(blob).decode('ascii')}, file)
        file.flush()
        os.fsync(file.fileno())
    try:
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def read(path):
    path = Path(path)
    name = profile()
    if not name or not path.exists():
        return {}
    if path.is_symlink() or path.stat().st_size > 256 * 1024:
        raise ValueError('凭据文件异常')
    data = json.loads(path.read_text(encoding='utf-8-sig'))
    if 'dpapiV1' in data:
        raw = _dpapi(base64.b64decode(data['dpapiV1'], validate=True), name + '/' + path.name, True)
        return json.loads(raw.decode('utf8'))
    if name != 'personal':
        raise ValueError('不自动使用旧版共用凭据')
    if isinstance(data, dict) and ('token' in data or ('user' in data and 'pwd' in data)):
        save(path, data)
        return data
    return {}


def clear(*paths):
    if not profile():
        raise ValueError('账号信息未就绪')
    for path in paths:
        Path(path).unlink(missing_ok=True)
