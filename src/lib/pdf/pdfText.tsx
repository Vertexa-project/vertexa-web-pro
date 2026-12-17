/**
 * Text dos PDFs (Quadro #3180, D228). Único Text usado em src/lib/pdf (o do @react-pdf só entra aqui e nos SVGs).
 *  1) fontSafe: troca por equivalentes (ou tira) os caracteres que o Geist não tem. Sem isso o react-pdf cai na Helvetica
 *     padrão (referência de fonte não embutida, glifo errado: "≈" saía como "H"). Vale para todo texto corrido, inclusive o vindo
 *     do banco (justificativa de exame, nomes, observações).
 *  2) hyphenationCallback por texto: palavra nunca é partida no meio, mesmo que o registro global (fonts.ts) falhe ou seja trocado.
 */
import { Children, type ReactNode } from "react";
import { Text as PdfText } from "@react-pdf/renderer";
import type { TextProps } from "@react-pdf/renderer";

/** Subconjunto latino do Geist (@fontsource latin): o que fica fora disso é trocado ou removido. */
const REPLACE: Record<string, string> = {
  "≈": "~", "→": "›", "←": "‹", "⇒": "›", "≥": ">=", "≤": "<=", "≠": "!=", "✓": "", "✔": "", "★": "", "☆": "", "○": "·", "●": "•", "▪": "•", "◦": "·", "─": "-", "—": " · ", "‑": "-",
};
const EMOJI = /[\p{Extended_Pictographic}\u200d\ufe0f\u20e3]/gu;
const KEEP = /[\u0000-\u00ff\u0131\u0152\u0153\u02bb\u02bc\u02c6\u02da\u02dc\u0304\u0308\u0329\u2000-\u206f\u20ac\u2122\u2191\u2193\u2212\u2215\ufeff\ufffd]/u;

/** Texto que o Geist consegue desenhar. Letras com acento fora do subconjunto perdem o acento; o resto sai. */
export function fontSafe(text: string): string {
  let out = "";
  for (const ch of text.normalize("NFC").replace(EMOJI, "")) {
    if (REPLACE[ch] !== undefined) out += REPLACE[ch];
    else if (KEEP.test(ch)) out += ch;
    else out += ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\u0000-\u00ff]/g, "");
  }
  return out.replace(/ {2,}/g, " ");
}

const noBreak = (word: string): string[] => [word];

/** Só as strings diretas passam pelo filtro; Text aninhado (nosso Text) trata as suas. */
const safeChildren = (children: ReactNode): ReactNode => Children.map(children, (c) => (typeof c === "string" ? fontSafe(c) : c));

/** Mesmo contrato do Text do react-pdf. Texto vindo de `render` (paginação) passa direto. */
export function Text({ children, ...props }: TextProps & { children?: ReactNode }) {
  return (
    <PdfText hyphenationCallback={noBreak} {...props}>
      {safeChildren(children)}
    </PdfText>
  );
}
