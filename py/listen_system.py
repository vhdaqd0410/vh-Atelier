# -*- coding: utf-8 -*-
"""Only WASAPI loopback output. Emit newline-delimited JSON, never create a recording file."""
import base64
import json
import sys
from array import array

def send(**data):
    print(json.dumps(data, ensure_ascii=True), flush=True)

def devices(p, api):
    outputs = list(p.get_loopback_device_info_generator())
    selected = None
    try:
        default = p.get_device_info_by_index(p.get_host_api_info_by_type(api)['defaultOutputDevice'])
        selected = next((d for d in outputs if d['name'].removesuffix(' [Loopback]') == default['name']), None)
        if selected is None:
            choices = [d for d in outputs if default['name'] in d['name']]
            if len(choices) == 1:
                selected = choices[0]
    except (OSError, KeyError):
        pass
    return outputs, selected

def capture(p, device, fmt, duration):
    rate = int(device['defaultSampleRate'])
    channels = int(device['maxInputChannels'])
    if not 8000 <= rate <= 384000 or not 1 <= channels <= 32:
        raise ValueError('输出设备格式不支持，请切换播放设备')
    size = rate // 10
    stream = p.open(format=fmt, channels=channels, rate=rate, input=True,
                    input_device_index=device['index'], frames_per_buffer=size)
    try:
        send(event='start', device=device['name'], rate=rate, channels=channels)
        frames = 0
        while frames < rate * duration:
            # Read the final partial block too, so the last complete fingerprint window survives.
            n = min(size, rate * duration - frames)
            data = stream.read(n, exception_on_overflow=False)
            if len(data) != n * channels * 2:
                raise OSError('系统声音中断，请检查播放设备')
            pcm = array('h', data)
            peak = max(abs(min(pcm)), abs(max(pcm)))
            frames += n
            send(event='audio', time=round(frames/rate, 2), level=peak/32768,
                 pcm=base64.b64encode(data).decode('ascii'))
    finally:
        stream.stop_stream()
        stream.close()
    send(event='end')

def main():
    import pyaudiowpatch as audio
    p = audio.PyAudio()
    try:
        outputs, default = devices(p, audio.paWASAPI)
        if sys.argv[1] == '--devices':
            send(event='devices', items=[d['name'] for d in outputs],
                 default=default['name'] if default else '')
            return
        if sys.argv[1] != '--listen':
            raise ValueError('未知录音参数')
        name = sys.argv[2]
        target = next((d for d in outputs if d['name'] == name), None) if name else default
        if not target:
            raise ValueError('没有找到播放设备，请刷新设备并选择耳机或扬声器')
        capture(p, target, audio.paInt16, 9)
    finally:
        p.terminate()

if __name__ == '__main__':
    try:
        main()
    except ImportError:
        send(event='error', error='录音环境缺少 PyAudioWPatch，请检查插件运行环境')
        sys.exit(1)
    except Exception as exc:
        send(event='error', error=str(exc))
        sys.exit(1)
