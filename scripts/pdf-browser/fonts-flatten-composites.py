#!/usr/bin/env python3
"""Achata os glifos compostos (ex.: "i" = ı + ponto) das fontes Geist dos PDFs em contornos simples.

Por quê: o fontkit guarda cada glifo em cache na primeira vez que é pedido. Ao embutir um PDF, o subset pede os
componentes de um glifo composto sem informar o caractere (o ponto que forma o "i", por exemplo). Do segundo PDF
gerado na mesma sessão em diante, o "." vinha do cache sem caractere: sumia do texto copiável e deslocava a
quebra de linha em uma letra por ponto ("Exame i / ndicado", "r / itmo"). Sem compostos, o subset não pede
componente nenhum e o problema não acontece.

Uso: python3 scripts/pdf-browser/fonts-flatten-composites.py   (precisa de fonttools; idempotente)
"""
import glob

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

FILES = sorted(glob.glob("src/assets/fonts/*.woff") + glob.glob("src/lib/pdf/mealShare/assets/*.ttf"))

for f in FILES:
    t = TTFont(f)
    glyf = t["glyf"]
    gs = t.getGlyphSet()
    n = 0
    for name in t.getGlyphOrder():
        g = glyf[name]
        if not g.isComposite():
            continue
        rec = DecomposingRecordingPen(gs)
        gs[name].draw(rec)
        pen = TTGlyphPen(None)
        rec.replay(pen)
        new = pen.glyph()
        new.recalcBounds(glyf)
        glyf[name] = new
        n += 1
    if n:
        if f.endswith(".woff"):
            t.flavor = "woff"
        t.save(f)
    print(f, f"{n} compostos achatados" if n else "sem compostos")
