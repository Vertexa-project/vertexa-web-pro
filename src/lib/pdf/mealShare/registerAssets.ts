// Fontes Geist/Geist Mono, wordmark VERTEXA e Twemoji do PDF do plano compartilhável (Quadro #3181). Tudo same-origin (sem CDN).
// Formato TTF (subconjunto latino sem ligaduras; o @react-pdf não lê woff2). Famílias com prefixo próprio para não colidir com outros PDFs.
import { Font } from "@react-pdf/renderer";

import geist300 from "./assets/geist-latin-300-normal.ttf";
import geist400 from "./assets/geist-latin-400-normal.ttf";
import geist500 from "./assets/geist-latin-500-normal.ttf";
import geist600 from "./assets/geist-latin-600-normal.ttf";
import mono400 from "./assets/geist-mono-latin-400-normal.ttf";
import mono500 from "./assets/geist-mono-latin-500-normal.ttf";
import wordmark from "./assets/vertexa-wordmark.png";
import { twemojiName } from "@/lib/domain/mealShare/emojiSet";
import { FONT } from "./tokens";

export const WORDMARK_SRC: string = wordmark;

export interface PdfAssetSources {
  sans: Array<{ src: string; fontWeight: number }>;
  mono: Array<{ src: string; fontWeight: number }>;
  /** Pasta (URL ou caminho) dos PNG Twemoji, terminada em "/". */
  emojiBase: string;
}

export const BUNDLED_ASSETS: PdfAssetSources = {
  sans: [
    { src: geist300, fontWeight: 300 },
    { src: geist400, fontWeight: 400 },
    { src: geist500, fontWeight: 500 },
    { src: geist600, fontWeight: 600 },
  ],
  mono: [
    { src: mono400, fontWeight: 400 },
    { src: mono500, fontWeight: 500 },
  ],
  emojiBase: "/twemoji/",
};

let done = false;

/** Idempotente. Os testes passam fontes por caminho de disco. */
export function registerMealShareAssets(a: PdfAssetSources = BUNDLED_ASSETS): void {
  if (done && a === BUNDLED_ASSETS) return;
  if (a === BUNDLED_ASSETS) done = true;
  Font.register({ family: FONT.sans, fonts: a.sans });
  Font.register({ family: FONT.mono, fonts: a.mono });
  Font.registerEmojiSource({ format: "png", builder: (codepoints) => `${a.emojiBase}${twemojiName(String.fromCodePoint(...codepoints.split("-").map((h) => parseInt(h, 16))))}.png` });
}
