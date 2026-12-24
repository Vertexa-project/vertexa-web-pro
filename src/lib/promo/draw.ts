// Desenho dos materiais num canvas: a prévia da tela e o arquivo baixado saem daqui, então são sempre iguais.
import { inkOn, PROMO_FORMATS, shortLink, type PromoContent, type PromoFormat } from "./promo";
import { qrMatrix } from "./qr";

const FONT = '"Google Sans Flex", "Geist", system-ui, sans-serif';
type Ctx = CanvasRenderingContext2D;

function drawQr(c: Ctx, text: string, x: number, y: number, size: number) {
  const m = qrMatrix(text), n = m.length + 8, cell = Math.floor(size / n), off = Math.floor((size - cell * n) / 2) + cell * 4;
  c.fillStyle = "#FFFFFF"; c.fillRect(x, y, size, size);
  c.fillStyle = "#000000";
  m.forEach((row, j) => row.forEach((on, i) => { if (on) c.fillRect(x + off + i * cell, y + off + j * cell, cell, cell); }));
}
function wrap(c: Ctx, text: string, max: number): string[] {
  const out: string[] = []; let line = "";
  for (const w of text.trim().split(/ +/)) { const next = line ? `${line} ${w}` : w; if (line && c.measureText(next).width > max) { out.push(line); line = w; } else line = next; }
  return line ? [...out, line] : out;
}
interface TextOpts { size: number; weight: number; max: number; lines: number; /** altura que não pode passar */ maxH?: number; align?: CanvasTextAlign; color: string }
/** Escreve diminuindo a letra até caber na largura, no número de linhas e na altura. Devolve a altura usada; `dry` só mede. */
function text(c: Ctx, s: string, x: number, y: number, o: TextOpts, dry = false): number {
  if (!s.trim()) return 0;
  let size = o.size, lines: string[] = [];
  for (;; size *= 0.93) {
    c.font = `${o.weight} ${size}px ${FONT}`; lines = wrap(c, s, o.max);
    if ((lines.length <= o.lines && lines.every((l) => c.measureText(l).width <= o.max) && (!o.maxH || lines.length * size * 1.2 <= o.maxH)) || size < o.size * 0.35) break;
  }
  if (dry) return lines.length * size * 1.2;
  c.fillStyle = o.color; c.textAlign = o.align ?? "center"; c.textBaseline = "top";
  lines.forEach((l, i) => c.fillText(l, x, y + i * size * 1.2));
  return lines.length * size * 1.2;
}
function logo(c: Ctx, p: PromoContent, x: number, y: number, maxW: number, maxH: number, align: "center" | "left", color: string): number {
  if (p.logo && p.logoSize) {
    const k = Math.min(maxW / p.logoSize.w, maxH / p.logoSize.h), w = p.logoSize.w * k, h = p.logoSize.h * k;
    c.drawImage(p.logo, align === "center" ? x - w / 2 : x, y, w, h);
    return h;
  }
  return text(c, p.clinicName, x, y, { size: maxH * 0.5, weight: 700, max: maxW, lines: 2, align, color });
}

export function drawPromo(canvas: HTMLCanvasElement, f: PromoFormat, p: PromoContent): void {
  const { w, h } = PROMO_FORMATS[f];
  canvas.width = w; canvas.height = h;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("PROMO_CANVAS");
  c.fillStyle = "#FFFFFF"; c.fillRect(0, 0, w, h);
  if (f === "qr") { drawQr(c, p.link, 0, 0, w); return; }
  // "CRM-AM 12345" e "RQE 6789" não se partem entre duas linhas
  const proLine = p.proLine.replace(/ (?=\d)/g, "\u00a0");
  const ink = inkOn(p.color), dark = "#1A1A1A", soft = "#4B4B4B";

  if (f === "cartao" || f === "tv") { // deitado: texto à esquerda, código à direita, rodapé na largura toda
    const pad = h * 0.08, x = pad * 1.2;
    // numa coluna estreita ao lado do código, o registro saía com 2 pt no cartão impresso
    const foot = p.logo ? [p.clinicName, proLine].filter(Boolean).join(" · ") : proLine;
    const footO: TextOpts = { size: h * (f === "tv" ? 0.04 : 0.038), weight: 500, max: w - x - pad, lines: 3, align: "left", color: dark };
    const footY = h - pad * 0.7 - text(c, foot, x, 0, footO, true), bottom = footY - h * 0.035;
    const qr = Math.min(h * 0.7, bottom - pad * 0.8), max = w - x - qr - pad * 1.7;
    c.fillStyle = p.color; c.fillRect(0, 0, pad * 0.45, h);
    let y = pad;
    y += logo(c, p, x, y, max, h * 0.17, "left", dark) + h * 0.05;
    y += text(c, p.title, x, y, { size: h * 0.115, weight: 700, max, lines: p.title.trim().length > 28 ? 3 : 2, align: "left", color: dark }) + h * 0.025;
    text(c, p.body, x, y, { size: h * 0.055, weight: 400, max, lines: 5, maxH: bottom - y, align: "left", color: soft });
    drawQr(c, p.link, w - qr - pad, pad * 0.8, qr);
    text(c, foot, x, footY, footO);
    return;
  }
  // em pé e quadrado: logo, chamada na cor da clínica, código e rodapé
  const tall = h / w, cx = w / 2, max = w * 0.84;
  const top = h * (tall > 1.2 ? 0.05 : 0.04), logoH = h * (tall > 1.2 ? 0.1 : 0.12);
  const used = logo(c, p, cx, top, max * 0.7, logoH, "center", dark);
  const bandY = top + Math.max(used, logoH * 0.6) + h * 0.03, pad = h * 0.03, gap = h * 0.012;
  const square = tall <= 1.2, longTitle = square && p.title.trim().length > 28;
  const titleO = { size: w * (longTitle ? 0.056 : 0.085), weight: 700, max, lines: square && !longTitle ? 1 : 2, color: ink }, bodyO = { size: w * 0.036, weight: 400, max, lines: 2, color: ink };
  // a faixa cresce com o texto: mede antes (desenhando), pinta e escreve por cima
  const titleH = text(c, p.title, cx, bandY + pad, titleO), bodyH = text(c, p.body, cx, bandY + pad + titleH + gap, bodyO);
  const bandH = pad * 2 + titleH + (bodyH ? gap + bodyH : 0);
  c.fillStyle = p.color; c.fillRect(0, bandY, w, bandH);
  text(c, p.title, cx, bandY + pad, titleO);
  text(c, p.body, cx, bandY + pad + titleH + gap, bodyO);
  // o rodapé também cresce com o texto: nome comprido com CRM e RQE ocupa duas linhas
  const foot: [string, TextOpts, number][] = [
    [shortLink(p.link), { size: w * 0.03, weight: 500, max, lines: 1, color: soft }, h * 0.008],
    ...(p.logo ? [[p.clinicName, { size: w * 0.034, weight: 700, max, lines: 1, color: dark }, h * 0.004] as [string, TextOpts, number]] : []),
    [proLine, { size: w * 0.028, weight: 500, max, lines: 2, color: dark }, 0],
  ];
  const footText = foot.reduce((s, [t, o, after]) => s + text(c, t, cx, 0, o, true) + after, 0);
  const footH = Math.max(h * (square ? 0.14 : 0.13), footText + h * 0.025), room = h - footH - (bandY + bandH), qr = Math.min(w * 0.72, room * 0.92);
  drawQr(c, p.link, cx - qr / 2, bandY + bandH + (room - qr) / 2, qr);
  let fy = h - footH;
  for (const [t, o, after] of foot) fy += text(c, t, cx, fy, o) + after;
}
