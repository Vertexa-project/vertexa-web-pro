// Destaque do trecho lido (Quadro #2680): acha, entre os itens de texto de uma página do PDF (pdf.js getTextContent), os que formam o trecho
// citado em "Fonte: página N · «trecho»", e devolve retângulos em fração da página. O trecho que a leitura guarda é a linha/linhas do documento
// (até 80 caracteres), então o destaque cobre o texto exato quando ele é achado inteiro e, senão, o começo dele (a linha que o contém).
export interface TextBox { str: string; x: number; y: number; w: number; h: number }
/** Fração da página (0 a 1), origem no canto superior esquerdo. */
export interface Rect { left: number; top: number; width: number; height: number }

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, "");

/** Itens na ordem de leitura: de cima para baixo (mesma linha = mesmo y com tolerância), da esquerda para a direita. */
function readingOrder(items: TextBox[]): TextBox[] {
  const sorted = items.filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: TextBox[][] = [];
  for (const it of sorted) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line[0].y - it.y) <= Math.max(1.5, 0.4 * Math.max(it.h, line[0].h))) line.push(it);
    else lines.push([it]);
  }
  return lines.flatMap((l) => l.sort((a, b) => a.x - b.x));
}

/** Procura o trecho (sem espaços, sem acento) numa ordem de leitura dos itens; devolve os itens cobertos e quanto do trecho foi achado. */
function search(ordered: TextBox[], needle: string): { hit: TextBox[]; len: number } | null {
  let hay = "";
  const owner: number[] = [];
  ordered.forEach((it, i) => {
    const f = fold(it.str);
    hay += f;
    for (let k = 0; k < f.length; k++) owner.push(i);
  });
  if (hay.length === 0) return null;
  // trecho inteiro; senão o começo dele, cada vez mais curto (a linha que o contém)
  for (const n of [needle.length, 60, 40, 24, 14, 8]) {
    const part = needle.slice(0, Math.min(n, needle.length));
    if (part.length < 6 && part.length < needle.length) continue;
    const at = hay.indexOf(part);
    if (at >= 0) return { hit: [...new Set(owner.slice(at, at + part.length))].map((i) => ordered[i]), len: part.length };
  }
  return null;
}

/**
 * O trecho guardado na leitura vem do texto do PDF na ordem do arquivo (unpdf) ou, nas tabelas lidas por posição, na ordem visual: tenta as duas e fica com a que achou mais.
 */
export function findHighlight(items: TextBox[], quote: string, pageW: number, pageH: number): Rect[] {
  const needle = fold(quote);
  if (needle.length < 3) return [];
  const real = items.filter((i) => i.str.trim());
  const found = [search(real, needle), search(readingOrder(real), needle)].filter((x): x is NonNullable<typeof x> => x != null).sort((a, b) => b.len - a.len)[0];
  if (!found) return [];
  return found.hit.map((it) => ({
    left: Math.max(0, (it.x - 1.5) / pageW),
    top: Math.max(0, (pageH - it.y - it.h * 1.05) / pageH),
    width: Math.min(1, (it.w + 3) / pageW),
    height: (it.h * 1.35) / pageH,
  }));
}
