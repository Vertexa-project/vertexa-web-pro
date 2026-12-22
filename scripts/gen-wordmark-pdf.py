#!/usr/bin/env python3
"""Gera src/assets/vertexaWordmark.ts: wordmark sem transparência sobre o papel branco e sobre o canvas (cor lida de src/lib/pdf/theme.ts)."""
import base64, io, re
from PIL import Image

canvas = re.search(r'\bcanvas:\s*"(#[0-9A-Fa-f]{6})"', open("src/lib/pdf/theme.ts").read()).group(1)
src = Image.open("src/assets/vertexa-wordmark-preto.png").convert("RGBA")
im = src.resize((772, round(src.height * 772 / src.width)), Image.LANCZOS)
path = "src/assets/vertexaWordmark.ts"
text = open(path).read()
for name, color in (("WHITE", "#FFFFFF"), ("CANVAS", canvas)):
    bg = Image.new("RGBA", im.size, color)
    bg.alpha_composite(im)
    buf = io.BytesIO()
    bg.convert("RGB").quantize(32, dither=0).convert("RGB").save(buf, "PNG", optimize=True)
    text = re.sub(rf'(VERTEXA_WORDMARK_ON_{name} = "data:image/png;base64,)[^"]*', lambda m: m.group(1) + base64.b64encode(buf.getvalue()).decode(), text)
open(path, "w").write(text)
