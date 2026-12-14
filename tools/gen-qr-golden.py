#!/usr/bin/env python3
"""Dev-only. Regenerates tests/vectors/qr-golden.json with libqrencode (the `qrencode` CLI, a system tool that is never shipped)
as an independent reference: byte mode (-8), error-correction level M, no quiet zone, smallest version, its own mask choice.
usage: python3 tools/gen-qr-golden.py"""
import json, subprocess, sys

CAP = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213]  # byte-mode capacity, level M, versions 1..10
def filler(n):
    base = 'http://192.168.1.20:8787/j/'
    s = base + 'AbCd-_0123456789xyzXYZ' * 20
    return s[:n]
texts = ['HELLO WORLD', 'http://127.0.0.1:8787/j/AbCdEfGhIjKlMnOpQrStUv', 'https://friends-poker.example/j/Zx9_-Qw3Er5Ty7Ui9OpAs1', 'ABC', '01234567']
for v, cap in enumerate(CAP, 1):
    texts.append(filler(cap))
    if v < 10:
        texts.append(filler(cap + 1))
out = []
for t in texts:
    r = subprocess.run(['qrencode', '-8', '-l', 'M', '-m', '0', '-t', 'ASCII', t], capture_output=True, text=True, check=True)
    rows = []
    for line in r.stdout.splitlines():
        if not line.strip() and not rows:
            continue
        rows.append(''.join('1' if line[i:i + 2] == '##' else '0' for i in range(0, len(line), 2)).ljust(0, '0'))
    n = max(len(x) for x in rows)
    rows = [x.ljust(n, '0') for x in rows]
    assert len(rows) == n, (t, len(rows), n)
    out.append({'text': t, 'bytes': len(t.encode()), 'version': (n - 17) // 4, 'rows': rows})
json.dump({'generator': 'libqrencode ' + subprocess.run(['qrencode', '--version'], capture_output=True, text=True).stderr.split('\n')[0] + ' (qrencode -8 -l M -m 0 -t ASCII)', 'vectors': out}, open('tests/vectors/qr-golden.json', 'w'), indent=0)
print(len(out), 'vectors', [(o['bytes'], o['version']) for o in out])
