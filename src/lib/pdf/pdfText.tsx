/**
 * Text dos PDFs (Quadro #3180, D228 e D230). Único Text usado em src/lib/pdf (o do @react-pdf só entra aqui e nos SVGs).
 *  1) fontSafe: troca por equivalentes (ou tira) os caracteres que o Geist não tem. Sem isso o react-pdf cai na Helvetica
 *     padrão (referência de fonte não embutida, glifo errado: "≈" saía como "H"). Vale para todo texto corrido, inclusive o vindo
 *     do banco (justificativa de exame, nomes, observações).
 *     Também normaliza o que quebra a linha no meio da palavra: NBSP e demais espaços viram espaço comum (o react-pdf só quebra
 *     no U+0020: com NBSP as palavras viram uma "palavra" gigante e a linha quebra no meio dela, na borda), invisíveis (ZWSP,
 *     hífen opcional, BOM, marcas de direção) e controles saem, CR/LS/PS viram "\n".
 *  2) hyphenationCallback por texto: palavra nunca é partida no meio, mesmo que o registro global (fonts.ts) falhe ou seja trocado.
 */
import { Children, type ReactNode } from "react";
import { Text as PdfText } from "@react-pdf/renderer";
import type { TextProps } from "@react-pdf/renderer";

/** Caracteres que o Geist e o Geist Mono desenham (cmap das duas famílias, conferido por scripts/pdf-browser): o que sai disso é trocado ou removido. */
const SAFE = /[\u0020-\u007e\u00a1-\u00ac\u00ae-\u00ff\u2013\u2014\u2018-\u201a\u201c\u201d\u2022\u2026\u2212]/u;
const REPLACE: Record<string, string> = {
  "≈": "~", "→": ">", "←": "<", "⇒": ">", "≥": ">=", "≤": "<=", "≠": "!=", "✓": "", "✔": "", "★": "", "☆": "", "○": "·", "●": "•", "▪": "•", "◦": "·", "─": "-", "—": " · ", "‑": "-", "‐": "-", "€": "EUR ", "™": "",
};
const EMOJI = /[\p{Extended_Pictographic}\u20e3]/gu;
/** Espaços de qualquer tipo (NBSP, fino, estreito, ideográfico...), tab, VT e FF. */
const SPACES = /[\p{Zs}\t\v\f]/gu;
/** Separadores de linha: viram "\n" (o único caractere de controle que o texto aceita; o Geist o mapeia ao espaço, sem cair na Helvetica). */
const LINE_BREAKS = /\r\n|[\r\u0085\u2028\u2029]/g;
/** Invisíveis (largura zero, hífen opcional, marcas de direção, BOM), marcas combinantes soltas e demais controles. */
const INVISIBLE = /[\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{M}\u0000-\u0009\u000b-\u001f\u007f-\u009f]/gu;

/** Texto que o Geist consegue desenhar. Letras com acento fora do conjunto perdem o acento; o resto sai. */
export function fontSafe(text: string): string {
  let out = "";
  const src = text.normalize("NFC").replace(LINE_BREAKS, "\n").replace(SPACES, " ").replace(EMOJI, "").replace(INVISIBLE, "");
  for (const ch of src) {
    if (ch === "\n") out += ch;
    else if (REPLACE[ch] !== undefined) out += REPLACE[ch];
    else if (SAFE.test(ch)) out += ch;
    else out += [...ch.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")].filter((c) => SAFE.test(c)).join("");
  }
  return out.replace(/ {2,}/g, " ").replace(/ ?\n ?/g, "\n");
}

const EMOJI_SEQUENCE = /(\p{Extended_Pictographic}(?:\ufe0f|\u200d\p{Extended_Pictographic}|[\u{1f3fb}-\u{1f3ff}])*)/u;
/** fontSafe para o PDF que desenha emoji por imagem (plano alimentar): mantém só os que têm imagem. */
export const fontSafeWithEmoji = (text: string, hasImage: (emoji: string) => boolean): string =>
  text.split(EMOJI_SEQUENCE).map((part, i) => (i % 2 === 1 && hasImage(part) ? part : fontSafe(part))).join("");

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
