// Medidas caseiras → gramas (puro). Chaves canônicas das unidades (iguais a food_units.unit_norm no banco).
import { norm } from "./normalize.ts";

export type UnitKey = "g" | "kg" | "ml" | "l" | "un" | "fatia" | "col_sopa" | "col_cha" | "col_sobremesa" | "xicara" | "copo" | "concha" | "porcao" | "scoop" | "dose" | "pote" | "lata" | "pedaco" | "bife" | "file";

const TABLE: Array<[RegExp, UnitKey]> = [
  [/^(g|gr|grama|gramas)$/, "g"],
  [/^(kg|quilo|quilos|kilo|kilos)$/, "kg"],
  [/^(ml|mililitro|mililitros)$/, "ml"],
  [/^(l|lt|litro|litros)$/, "l"],
  [/^(un|und|unid|unidade|unidades|ovo|ovos)$/, "un"],
  [/^fatias?$/, "fatia"],
  [/^(col|colher|colheres)( de)? sopa$|^(cs|col sopa|colher sopa|colher|colheres|col)$/, "col_sopa"],
  [/^(col|colher|colheres)( de)? (cha|cafe)$|^(cc|col cha)$/, "col_cha"],
  [/^(col|colher|colheres)( de)? sobremesa$/, "col_sobremesa"],
  [/^xicaras?$/, "xicara"],
  [/^copos?$/, "copo"],
  [/^conchas?$/, "concha"],
  [/^(porcao|porcoes)$/, "porcao"],
  [/^scoops?$/, "scoop"],
  [/^doses?$/, "dose"],
  [/^potes?$/, "pote"],
  [/^latas?$/, "lata"],
  [/^(pedaco|pedacos)$/, "pedaco"],
  [/^bifes?$/, "bife"],
  [/^(file|files)$/, "file"],
];

/** "g", "fatias", "col. de sopa", "un." → chave canônica; texto que não é unidade → null. */
export function parseUnit(raw: string | null | undefined): UnitKey | null {
  const t = norm(raw);
  if (!t) return null;
  for (const [re, k] of TABLE) if (re.test(t)) return k;
  return null;
}

/** Unidades que já são peso/volume (sem tabela de medida caseira). */
export function weightGrams(unit: UnitKey, qty: number): number | null {
  switch (unit) {
    case "g": return qty;
    case "kg": return qty * 1000;
    case "ml": return qty; // densidade 1 (líquidos)
    case "l": return qty * 1000;
    default: return null;
  }
}

/** "100 g", "2 fatias", "30 g com água", "1,5 col. de sopa" → { qty, unit } (unit = chave canônica ou null). */
export function parseQtyText(text: string | null | undefined): { qty: number | null; unit: UnitKey | null; unitText: string | null } {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*([A-Za-zÀ-ÿ.]+(?:\s+(?:de\s+)?[A-Za-zÀ-ÿ.]+)?)?/.exec(text ?? "");
  if (!m) return { qty: null, unit: null, unitText: null };
  const qty = Number(m[1].replace(",", "."));
  const words = (m[2] ?? "").trim();
  // "30 g com água": a 2ª palavra não faz parte da unidade; tenta a frase inteira e depois só a 1ª palavra
  const first = words.split(/\s+/)[0] ?? "";
  const unit = parseUnit(words) ?? parseUnit(first);
  return { qty: Number.isFinite(qty) ? qty : null, unit, unitText: unit ? (parseUnit(words) ? words : first) : null };
}

/** Gramas de 1 unidade a partir de household_default ("1 col. sopa (25 g)", "3 col. de sopa (90 g)") — só para a unidade pedida. */
export function householdGrams(household: string | null | undefined, unit: UnitKey): number | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s+(.+?)\s*\(\s*(\d+(?:[.,]\d+)?)\s*(?:g|ml)\s*\)/i.exec(household ?? "");
  if (!m) return null;
  const count = Number(m[1].replace(",", "."));
  const g = Number(m[3].replace(",", "."));
  const words = m[2].replace(/\b(rasa|cheia|pequen[oa]|medi[oa]|grande|picada|cheio|raso)\b/gi, "").trim();
  if (!(count > 0) || !(g > 0)) return null;
  if (parseUnit(words) !== unit) return null;
  return g / count;
}
