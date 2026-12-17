// Tokens visuais do PDF do plano alimentar compartilhável (Quadro #3181), do template do cliente (style.css).
// Medidas do CSS estão em px (96 dpi); o PDF usa pt: 1 px = 0,75 pt.
export const px = (n: number): number => n * 0.75;

export const PAGE_MM = { width: 104, height: 225 } as const;
export const PAGE_PT = { width: (PAGE_MM.width * 72) / 25.4, height: (PAGE_MM.height * 72) / 25.4 } as const;

export const FONT = { sans: "VxGeist", mono: "VxGeistMono" } as const;

/** Só preto, branco, laranja da marca e cinzas. Sem degradê. */
export const C = {
  bg: "#ECECEA",
  card: "#F7F7F5",
  line: "#DCDBD7",
  ink: "#0E0E0E",
  ink2: "#2B2B2B",
  mute: "#6B6B6B",
  mute2: "#9E9E9E",
  white: "#FFFFFF",
  orange: "#FF4D1F",
  /** Laranja escuro do texto de observação (do template do cliente). */
  obs: "#B83A12",
} as const;

export const RADIUS = { card: px(4), block: px(8), chip: px(3) } as const;
