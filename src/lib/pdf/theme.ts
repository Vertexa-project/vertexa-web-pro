/**
 * Tokens dos PDFs VERTEXA (guia do redesign, Quadro #3180). ÚNICO lugar com cor em hexadecimal em
 * src/lib/pdf: o resto do código importa daqui. Paleta fechada: preto, branco, laranja e cinzas.
 * Sem degradê, sem verde, vermelho, azul, âmbar ou rosa. Laranja = dado atual ou destaque; preto =
 * histórico ou referência; cinza = sem dado.
 *
 * White-label: `brandTokens(cor)` devolve brand, brandInk (escurecido até 4,5:1 no branco) e brandSoft
 * (clareado a ~92%) a partir da cor da clínica; sem cor, vale o laranja Vertexa.
 * Os nomes antigos (BRAND, NEUTRAL, STATUS, vriColor) continuam exportados e apontam para a paleta nova,
 * para que os documentos que ainda não foram redesenhados já saiam dentro da marca.
 */

// ---- Tokens do guia (tokens.css) ----
export const TOKENS = {
  brand: "#FF4D1F",
  brandInk: "#B83A12",
  brandSoft: "#FFECE5",
  canvas: "#ECECEA",
  panel: "#F7F7F5",
  inverse: "#0E0E0E",
  muted: "#6B6B6B",
  line: "#E2E1DD",
  grid: "#EEECE8", // grade dos gráficos, quase invisível
  white: "#FFFFFF",
  track: "#DCDBD7", // trilho dos arcos e barras
  dotOff: "#C9C8C3", // ponto sem registro
  faint: "#A3A3A3", // texto desativado e eixos
  canvasLine: "#DADAD6", // linhas sobre o canvas
  darkChip: "#262626", // etiqueta sobre painel preto
  darkTrack: "#3A3A3A", // trilho do anel sobre painel preto
} as const;

export interface BrandTokens {
  brand: string;
  /** Fundo dos blocos de marca (herói, chip de data, quadrado do topo): a cor da clínica, escurecida só o bastante para o texto branco passar 4,5:1. */
  brandBg: string;
  brandInk: string;
  brandSoft: string;
}

// ---- Cor da clínica (white-label) ----
const parseHex = (hex: string): [number, number, number] | null => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex ?? "").trim());
  if (!m) return null;
  const h = m[1]!.length === 3 ? m[1]!.split("").map((c) => c + c).join("") : m[1]!;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};
const toHex = (rgb: readonly number[]): string => `#${rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const lin = (v: number): number => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = (rgb: readonly number[]): number => 0.2126 * lin(rgb[0]!) + 0.7152 * lin(rgb[1]!) + 0.0722 * lin(rgb[2]!);
/** Contraste WCAG entre duas cores hexadecimais. */
export function contrastRatio(a: string, b: string): number {
  const ra = parseHex(a);
  const rb = parseHex(b);
  if (!ra || !rb) return 1;
  const la = luminance(ra);
  const lb = luminance(rb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Escurece a cor (x0,93 por passo) até o contraste com branco chegar a 4,5:1. */
function darkenForWhite(rgb: readonly number[]): number[] {
  let c: number[] = [...rgb];
  for (let i = 0; i < 40 && contrastRatio(toHex(c), TOKENS.white) < 4.5; i++) c = c.map((v) => v * 0.93);
  return c;
}

/**
 * brand (a cor da clínica, para linhas, pontos e gráficos), brandBg (fundo dos blocos com texto branco: a mesma cor, escurecida só se
 * precisar para 4,5:1), brand-ink (texto de destaque em fundo claro, 4,5:1 no branco) e brand-soft (92% de branco).
 * Sem cor cadastrada vale o laranja Vertexa do guia (#FF4D1F), no fundo e no texto, como definido.
 */
export function brandTokens(color?: string | null): BrandTokens {
  const rgb = color ? parseHex(color) : null;
  if (!rgb) return { brand: TOKENS.brand, brandBg: TOKENS.brand, brandInk: TOKENS.brandInk, brandSoft: TOKENS.brandSoft };
  const dark = toHex(darkenForWhite(rgb));
  return { brand: toHex(rgb), brandBg: dark, brandInk: dark, brandSoft: toHex(rgb.map((v) => v + (255 - v) * 0.92)) };
}

// ---- Nomes antigos (compatibilidade): tudo dentro da paleta nova ----
export const BRAND = {
  orange: TOKENS.brand,
  orangeDeep: TOKENS.brandInk,
  orangeTint: TOKENS.brandSoft,
  orangeTintSoft: TOKENS.brandSoft,
} as const;

export const NEUTRAL = {
  ink: TOKENS.inverse,
  inkSoft: TOKENS.muted,
  inkFaint: TOKENS.faint,
  hair: TOKENS.line,
  hairStrong: TOKENS.line,
  canvas: TOKENS.canvas,
  surface: TOKENS.white,
  surfaceAlt: TOKENS.panel,
} as const;

/**
 * Antigo vocabulário de status. Sem verde, vermelho, azul ou âmbar: melhora/atual vira laranja, histórico
 * vira preto, sem dado vira cinza.
 */
export const STATUS = {
  success: TOKENS.brand,
  successText: TOKENS.brandInk,
  successTint: TOKENS.brandSoft,
  danger: TOKENS.inverse,
  dangerText: TOKENS.inverse,
  dangerTint: TOKENS.panel,
  warning: TOKENS.inverse,
  warningText: TOKENS.inverse,
  warningTint: TOKENS.panel,
  info: TOKENS.inverse,
  infoText: TOKENS.inverse,
  infoTint: TOKENS.panel,
  neutral: TOKENS.muted,
  neutralTint: TOKENS.panel,
} as const;

/** Nível de adesão (VRI) -> cor. Alta e moderada em laranja; os demais em preto e cinza. */
export function vriColor(level: string | null | undefined): { fg: string; text: string; tint: string } {
  switch ((level ?? "").toLowerCase()) {
    case "alta":
    case "moderada":
      return { fg: TOKENS.brand, text: TOKENS.brandInk, tint: TOKENS.brandSoft };
    case "baixa":
    case "risco":
      return { fg: TOKENS.inverse, text: TOKENS.inverse, tint: TOKENS.panel };
    default:
      return { fg: TOKENS.muted, text: TOKENS.muted, tint: TOKENS.panel };
  }
}

// ---- Tipografia (famílias registradas em fonts.ts) ----
export const FONT = {
  body: "Geist", // texto
  display: "Geist", // títulos e números (peso 300 nos números grandes)
  mono: "GeistMono", // rótulos e dados em caixa alta
} as const;

/** Escala do guia (pt). Número herói 64, painel 26-30, nome 30, seção 21, título de painel 11, texto 9, rótulo 8,4, mono 7,2. */
export const TYPE = { hero: 64, panelNumber: 28, name: 30, section: 21, panelTitle: 11, body: 9, label: 8.4, mono: 7.2 } as const;

// ---- Página (A4 em pontos PDF; 1 mm = 2,8346 pt) ----
const MM = 72 / 25.4;
export const PAGE = {
  width: 595.28,
  height: 841.89,
  padX: 13 * MM, // margem lateral 13 mm
  padTop: 12 * MM, // topo 12 mm
  footerBottom: 8 * MM, // rodapé a 8 mm do fim
  padBottom: 8 * MM + 16, // conteúdo termina acima do rodapé
} as const;

/** Largura útil do conteúdo (dentro das margens laterais). */
export const CONTENT_W = PAGE.width - PAGE.padX * 2;

// ---- Escala de espaçamento (pt) ----
export const SP = { xs: 4, sm: 6, md: 8, lg: 12, xl: 16, xxl: 20, xxxl: 28 } as const;

/** Painel raio 4, herói raio 8, vão de 3 px entre painéis (guia). */
export const RADIUS = { sm: 3, md: 4, lg: 4, xl: 8 } as const;
export const GAP = 3;
