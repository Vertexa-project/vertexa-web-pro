#!/usr/bin/env python3
"""Gera src/styles/tema-vertexa.css a partir do cores.css do Ernani (Quadro #3445).

Saída: para cada tema ([data-theme=light] / [data-theme=dark]):
  - canais RGB de cada token (--brand-rgb: 254 73 39) para o Tailwind usar com opacidade (bg-brand/15);
  - os tokens do shadcn (--background, --primary...) em HSL, apontando para a paleta, para que todo
    componente que já usa bg-background / text-muted-foreground siga a paleta sem hex solto.
Uso: gen_tema.py <cores.css> <app: paciente|clinica> <saida.css>
"""
import colorsys, re, sys

src, app, out = sys.argv[1:4]
css = open(src).read()

def block(sel):
    m = re.search(re.escape(sel) + r"\{(.*?)\}", css, re.S)
    return dict(re.findall(r"--([\w-]+):\s*(#[0-9A-Fa-f]{6})", m.group(1)))

light = block(':root,[data-theme="light"]')
dark = block('[data-theme="dark"]')
for k, v in light.items():  # tokens sem versão dark herdam a do claro
    dark.setdefault(k, v)

def rgb(h):
    h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

def hsl(h):
    r, g, b = (x / 255 for x in rgb(h))
    hh, l, s = colorsys.rgb_to_hls(r, g, b)
    return f"{round(hh * 360, 1):g} {round(s * 100, 1):g}% {round(l * 100, 1):g}%"

COMMON = {  # shadcn → token da paleta
    "background": "bg", "foreground": "text",
    "card": "surface", "card-foreground": "text",
    "popover": "surface", "popover-foreground": "text",
    "primary": "action", "primary-foreground": "on-action",
    "secondary": "surface-2", "secondary-foreground": "text",
    "muted": "surface-2", "muted-foreground": "text-muted",
    "accent": "surface-2", "accent-foreground": "text",
    "destructive": "danger", "destructive-foreground": "on-action",
    "success": "done", "success-foreground": "on-action",
    "warning": "diet-fill",
    "border": "border", "input": "border", "ring": "brand",
}
EXTRA = {
    "paciente": {
        "sidebar-background": "surface", "sidebar-foreground": "text", "sidebar-primary": "action",
        "sidebar-primary-foreground": "on-action", "sidebar-accent": "surface-2", "sidebar-accent-foreground": "text",
        "sidebar-border": "border", "sidebar-ring": "brand",
    },
    "clinica": {
        "primary-ink": "action-text", "brand": "brand",
        "accent": "training-bg", "accent-foreground": "action-text",
        "info": "water", "info-foreground": "on-action",
        "sidebar-background": "surface", "sidebar-foreground": "text-muted", "sidebar-primary": "brand",
        "sidebar-primary-foreground": "on-action", "sidebar-accent": "surface-2", "sidebar-accent-foreground": "text",
        "sidebar-border": "border", "sidebar-ring": "brand",
    },
}[app]
MAP = {**COMMON, **EXTRA}
# texto escuro sobre o amarelo (cheio) nos dois temas
FIXED = {"warning-foreground": "#151517"}

def emit(sel, t):
    lines = [f"{sel} {{"]
    for k, v in t.items():
        lines.append(f"  --{k}-rgb: {' '.join(map(str, rgb(v)))};")
    for k, tok in MAP.items():
        lines.append(f"  --{k}: {hsl(t[tok])};")
    for k, v in FIXED.items():
        lines.append(f"  --{k}: {hsl(v)};")
    lines.append("}")
    return "\n".join(lines)

head = ("/* GERADO por gen_tema.py a partir de public/fonts/cores.css (Quadro #3445). Não editar à mão:\n"
        "   mude o cores.css e gere de novo. Os tokens de cor (--bg, --action...) vêm do cores.css;\n"
        "   aqui só os canais RGB (para opacidade no Tailwind) e os tokens do shadcn apontando para eles. */\n")
open(out, "w").write(head + emit(':root,\n[data-theme="light"]', light) + "\n\n" + emit('[data-theme="dark"]', dark) + "\n")
print("ok", out, len(light), "tokens")
