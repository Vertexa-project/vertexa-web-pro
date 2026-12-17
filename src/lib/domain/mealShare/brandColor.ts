// Cor dos blocos do PDF/prévia do plano compartilhável (Quadro #3181), regra do guia da marca (white-label):
// o bloco usa a cor da clínica cadastrada (pdfBrandOf → brand.color) com texto branco dentro; sem cor cadastrada, o laranja do manual #FF4D1F.
// Se a cor da clínica for clara demais para texto branco (menos de 4,5:1), escurece SÓ o fundo, mantendo o matiz. Nunca troca por laranja fixo.
export const BRAND_FALLBACK = "#FF4D1F";
const MIN_CONTRAST = 4.5;

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance([r, g, b]: [number, number, number]): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Contraste do texto branco sobre o fundo (1 a 21). */
export function contrastWithWhite(hex: string): number {
  const rgb = parseHex(hex);
  return rgb ? 1.05 / (luminance(rgb) + 0.05) : 1;
}

function parseHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Fundo do bloco de cor: cor da clínica (escurecida só se precisar para 4,5:1 com texto branco) ou #FF4D1F quando não há cor. */
export function blockColor(clinicColor: string | null | undefined): string {
  const rgb = clinicColor ? parseHex(clinicColor) : null;
  if (!rgb) return BRAND_FALLBACK;
  let f = 1;
  let cur = rgb;
  while (contrastWithWhite(toHex(cur)) < MIN_CONTRAST && f > 0.05) {
    f -= 0.02;
    cur = [Math.round(rgb[0] * f), Math.round(rgb[1] * f), Math.round(rgb[2] * f)];
  }
  return toHex(cur);
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}
