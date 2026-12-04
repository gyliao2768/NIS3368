# -*- coding: utf-8 -*-
"""渲染 PlantUML 源码为 PNG（经 plantuml.com 在线服务器，无需本地 Java）。
用法：python tools\render_puml.py <输入.puml> [输出.png]
依赖：仅 Python 标准库；需要能访问 plantuml.com
"""
import zlib, urllib.request, sys, os

def encode(text):
    data = zlib.compress(text.encode('utf-8'), 9)[2:-4]
    ALPHA = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_'
    enc = []
    for i in range(0, len(data), 3):
        b = list(data[i:i+3]) + [0] * (3 - len(data[i:i+3]))
        enc.append(ALPHA[b[0] >> 2])
        enc.append(ALPHA[((b[0] & 0x3) << 4) | (b[1] >> 4)])
        enc.append(ALPHA[((b[1] & 0xF) << 2) | (b[2] >> 6)])
        enc.append(ALPHA[b[2] & 0x3F])
    return ''.join(enc)

if __name__ == '__main__':
    src = sys.argv[1] if len(sys.argv) > 1 else 'EMS一层数据流图.puml'
    dst = sys.argv[2] if len(sys.argv) > 2 else os.path.splitext(src)[0] + '.png'
    text = open(src, encoding='utf-8').read()
    url = 'https://www.plantuml.com/plantuml/png/' + encode(text)
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        body = urllib.request.urlopen(req, timeout=30).read()
    except Exception as e:
        sys.exit('NETWORK FAIL: %s（可改用 VS Code PlantUML 插件离线渲染）' % e)
    if body[:4] == b'\x89PNG' and len(body) > 2000:
        open(dst, 'wb').write(body)
        print('OK ->', dst, '(%d bytes)' % len(body))
    else:
        open(dst + '.err.png', 'wb').write(body)
        sys.exit('渲染失败：源码有语法错误，错误图已存 %s.err.png（用看图软件打开可定位行号）' % dst)
