#!/usr/bin/env python3
"""Sinh src/styles/fonts-bvp.css + copy woff2 vào public/fonts (PERF-04).

Chạy lại khi nâng @fontsource/be-vietnam-pro:
    python3 scripts/gen-fonts.py
Giữ nguyên unicode-range của fontsource, bỏ đuôi .woff legacy, url trỏ /fonts/.
"""
import re, os, shutil

FS = 'node_modules/@fontsource/be-vietnam-pro'
OUT_CSS = 'src/styles/fonts-bvp.css'
OUT_DIR = 'public/fonts'
STYLES = ['400', '500', '600', '700', '800', '400-italic', '600-italic', '700-italic', '800-italic']

os.makedirs(OUT_DIR, exist_ok=True)
chunks = [
    '/* Be Vietnam Pro self-host (PERF-04, audit run-4): sinh từ @fontsource CSS,',
    "   chỉ giữ woff2 (bỏ 27 file woff legacy ~299KB), url trỏ /fonts/.",
    '   Unicode-range giữ nguyên của fontsource. Generator: scripts/gen-fonts.py */',
]
copied = set()
for st in STYLES:
    css = open(f'{FS}/{st}.css').read()
    css = re.sub(r"url\([^)]*\.woff\) format\('woff'\),\s*", '', css)
    for u in re.findall(r"url\(([^)]*\.woff2)\)", css):
        fname = os.path.basename(u)
        css = css.replace(u, f'/fonts/{fname}')
        copied.add(fname)
    chunks.append(css)

open(OUT_CSS, 'w').write('\n'.join(chunks))
for f in sorted(copied):
    shutil.copy2(f'{FS}/files/{f}', f'{OUT_DIR}/{f}')
print(f'OK: {OUT_CSS} + {len(copied)} woff2 -> {OUT_DIR}/')
