/**
 * Registro das fontes da marca no @react-pdf/renderer (guia do redesign dos PDFs, Quadro #3180):
 * texto = Geist (300 números grandes, 400 texto, 500 e 600 ênfase), rótulos e dados = Geist Mono
 * (400 e 500). Nunca negrito acima de 18px: o 700 só existe para o texto pequeno legado.
 *
 * Formato: o react-pdf não lê WOFF2 (Brotli). Usamos os .woff estáticos do pacote @fontsource
 * (latin, licença OFL-1.1) copiados para src/assets/fonts: o Vite resolve o import para uma URL de
 * asset do próprio site, sem CDN, sem CORS e funciona offline. Os testes e o harness registram as
 * mesmas famílias por caminho de disco (preview/diskFonts.ts, que lê FONT_FILES daqui).
 */
import { Font } from "@react-pdf/renderer";

import geist300 from "@/assets/fonts/geist-latin-300-normal.woff";
import geist400 from "@/assets/fonts/geist-latin-400-normal.woff";
import geist500 from "@/assets/fonts/geist-latin-500-normal.woff";
import geist600 from "@/assets/fonts/geist-latin-600-normal.woff";
import geist700 from "@/assets/fonts/geist-latin-700-normal.woff";
import mono400 from "@/assets/fonts/geist-mono-latin-400-normal.woff";
import mono500 from "@/assets/fonts/geist-mono-latin-500-normal.woff";

/** Famílias, pesos e nomes de arquivo (em src/assets/fonts). Fonte única para o registro e para o runner de testes. */
export const FONT_FILES = {
  Geist: [300, 400, 500, 600, 700].map((w) => ({ weight: w, file: `geist-latin-${w}-normal.woff` })),
  GeistMono: [400, 500].map((w) => ({ weight: w, file: `geist-mono-latin-${w}-normal.woff` })),
} as const;

let registered = false;

/** Idempotente: chamar antes de gerar qualquer PDF. */
export function registerReportFonts(): void {
  if (registered) return;
  registered = true;

  Font.register({
    family: "Geist",
    fonts: [
      { src: geist300, fontWeight: 300 },
      { src: geist400, fontWeight: 400 },
      { src: geist500, fontWeight: 500 },
      { src: geist600, fontWeight: 600 },
      { src: geist700, fontWeight: 700 },
    ],
  });
  Font.register({
    family: "GeistMono",
    fonts: [
      { src: mono400, fontWeight: 400 },
      { src: mono500, fontWeight: 500 },
    ],
  });

  // Sem hifenização automática (quebraria palavras como "Bioimpedância" com hífens).
  Font.registerHyphenationCallback((word) => [word]);
}
