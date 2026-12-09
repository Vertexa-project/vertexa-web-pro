// Dieta em TABELA (Quadro #2663, prioridade 1 da cliente): "Código / prato | Ingredientes (quantidade) | kcal".
// O texto do PDF traz cada linha da tabela quebrada pela largura da célula; aqui a linha é REMONTADA antes de virar item:
//   "J4 - Carne moída com" + "arroz" + "Carne moída 120 g, Arroz e" + "feijão 150 g, Azeite 5 g 672"  →  1 prato, 4 itens, 672 kcal em campo próprio.
// Puro; sem I/O. Nunca inventa quantidade: item sem número fica incerto.
import { foldKeepLength, parseNumberBR } from "./numbers.ts";

/** Início de linha da tabela: código curto do prato + separador ("B1 - Vitamina banana"). */
export const DISH_ROW_RE = /^([a-z]{1,2}\d{1,2})\s*[-–—.:]\s*\S/;

const COLUMN_WORDS = /\b(codigo|prato|ingredientes?|alimentos?|quantidades?|qtd|porcao|refeicao|dia|cafe|almoco|lanche|jantar|ceia|energia|calorias|kcal)\b/g;

/** Cabeçalho de tabela ("Código / prato Ingredientes (quantidade) kcal", "Dia Café Almoço Lanche Jantar kcal"): nunca vira campo. */
export function isTableHeader(fold: string): boolean {
  if (/\d/.test(fold) || fold.length > 90) return false;
  if (!/\b(kcal|calorias|energia)\b/.test(fold)) return false;
  const words = new Set(fold.match(COLUMN_WORDS) ?? []);
  return words.size >= 3 || (words.has("prato") && words.has("ingredientes"));
}

const QTY_ONLY = /^\d+(?:[.,]\d+)?(?:\s*[a-zçãõé]+(?:\s+de\s+[a-zçãõé]+)?)?(?:\s*\(.*\))?$/i;

/** Quebra a célula de ingredientes em itens: vírgula/ponto e vírgula (fora de parênteses); "Leite, 250 ml" volta a ser um item só. */
export function splitIngredients(cell: string): string[] {
  const parts: string[] = [];
  let depth = 0, cur = "";
  for (const ch of cell) {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if ((ch === "," || ch === ";") && depth === 0) { parts.push(cur); cur = ""; } else cur += ch;
  }
  parts.push(cur);
  const out: string[] = [];
  for (const raw of parts.map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean)) {
    // só a quantidade ("250 ml", "150") = pertence ao nome anterior ("Leite desnatado,")
    if (out.length > 0 && QTY_ONLY.test(raw) && !/\d/.test(out[out.length - 1].replace(/\([^)]*\)/g, ""))) out[out.length - 1] = `${out[out.length - 1]} ${raw}`;
    else out.push(raw);
  }
  return out;
}

export interface DishRow { code: string; name: string; ingredients: string; kcal: string | null; nameUnsure: boolean }

const KCAL_TAIL = /(?:^|\s)(\d{1,2}\.\d{3}|\d{2,4})(?:\s*kcal)?\s*$/i;
const UNIT_TAIL = /(?:\b(?:g|gr|ml|l|kg|un|unid|unidades?|fatias?|colheres?|xicaras?|copos?|porcoes?|porcao|conchas?|scoops?)|\)|tolerad[oa]|vontade|gosto)\s*$/;

/** "…Azeite 5 g 672" → kcal 672 e o resto. Só é kcal o número final que não é a quantidade do último item. */
export function splitTrailingKcal(text: string): { rest: string; kcal: string | null } {
  const t = text.replace(/\s+/g, " ").trim();
  const m = KCAL_TAIL.exec(t);
  if (!m) return { rest: t, kcal: null };
  const rest = t.slice(0, m.index).trim();
  const before = foldKeepLength(rest);
  const explicit = /kcal\s*$/i.test(t);
  const n = parseNumberBR(m[1], { integer: true });
  // "Ovos 2" (sem kcal) ≠ "Azeite 5 g 672": o número final só é kcal depois de unidade, ")" ou outro número
  const afterUnit = UNIT_TAIL.test(before) || /\d\s*$/.test(before);
  if (n == null || !(explicit || afterUnit || n >= 100) || rest === "") return { rest: t, kcal: null };
  return { rest, kcal: String(n) };
}

const upper = (w: string) => /^[A-ZÀ-ÝÇ]/.test(w);

/** Separa código, nome do prato e ingredientes. O nome acaba onde começa a próxima palavra com inicial maiúscula ("Ovos e pão | Ovos 2 un"). */
export function parseDishRow(joined: string): DishRow | null {
  const { rest, kcal } = splitTrailingKcal(joined);
  const m = /^([A-Za-z]{1,2}\d{1,2})\s*[-–—.:]\s*(.+)$/.exec(rest);
  if (!m) return null;
  const words = m[2].split(" ");
  let cut = words.findIndex((w, i) => i > 0 && upper(w));
  let unsure = false;
  if (cut < 0) {
    // sem inicial maiúscula para marcar a fronteira: o nome vai até a palavra antes da 1ª quantidade
    const num = words.findIndex((w) => /\d/.test(w));
    cut = num > 1 ? num - 1 : -1;
    unsure = true;
  }
  if (cut < 0) return { code: m[1].toUpperCase(), name: m[2], ingredients: "", kcal, nameUnsure: true };
  return { code: m[1].toUpperCase(), name: words.slice(0, cut).join(" ").replace(/[,\s]+$/, ""), ingredients: words.slice(cut).join(" "), kcal, nameUnsure: unsure };
}
