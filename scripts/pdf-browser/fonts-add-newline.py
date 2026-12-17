#!/usr/bin/env python3
"""Mapeia U+000A (quebra de linha) ao glifo do espaço nas fontes Geist de src/assets/fonts.
Sem isso, qualquer "\\n" dentro de um Text faz o react-pdf cair na Helvetica (referência de fonte não embutida) só para esse caractere.
Uso: python3 scripts/pdf-browser/fonts-add-newline.py   (precisa de fonttools; idempotente)"""
import glob
from fontTools.ttLib import TTFont

for f in sorted(glob.glob("src/assets/fonts/*.woff")):
    t = TTFont(f)
    space = t.getBestCmap()[0x20]
    changed = False
    for sub in t["cmap"].tables:
        if sub.isUnicode() and 0x0A not in sub.cmap and (sub.format in (4, 12, 13) or True):
            sub.cmap[0x0A] = space
            changed = True
    if changed:
        t.flavor = "woff"
        t.save(f)
    print(f, "ok" if changed else "já tinha")
