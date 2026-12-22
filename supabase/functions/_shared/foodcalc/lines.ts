// Linha escrita no plano ("2 ovos", "Arroz — 100 g") → item da calculadora (nome, quantidade, unidade). Puro; usado pelo editor e pelo rascunho da IA.
import { parseItem, splitItems } from "../docread/diet.ts";

export interface LineItem { name: string; qty: number | null; unit: string | null }

/** "1 pote (170 g)" → o peso entre parênteses vale; "2 un" → 2 un. */
export function splitQtyText(qty: string | null): { qty: number | null; unit: string | null } {
  const paren = /\((\d+(?:[.,]\d+)?)\s*(g|ml)\)/i.exec(qty ?? "");
  const m = paren ?? /^\s*(\d+(?:[.,]\d+)?)\s*((?:colher(?:es)?|col\.?)(?:\s+de)?\s+(?:sopa|ch[aá]|sobremesa)|[A-Za-zÀ-ÿ]+)?/i.exec(qty ?? "");
  if (!m) return { qty: null, unit: null };
  const n = Number(m[1].replace(",", "."));
  return { qty: Number.isFinite(n) && n > 0 ? n : null, unit: m[2] ? m[2].toLowerCase() : null };
}

/** "Arroz integral (100 g)" → "Arroz integral 100 g": a porção entre parênteses é a quantidade quando a linha não começa por número. */
const PORTION = /^([^\d(][^(]*?)\s*\((\d+(?:[.,]\d+)?\s*(?:g|ml|un|unidades?|fatias?|colher(?:es)?(?: de (?:sopa|ch[aá]|sobremesa))?|conchas?|x[ií]caras?|copos?)\b)[^)]*\)\s*$/i;

export function lineItems(line: string): LineItem[] {
  return splitItems(line).map((raw) => {
    const part = raw.replace(PORTION, "$1 $2");
    const it = parseItem(part);
    if (!it) return { name: part.trim().slice(0, 120), qty: null, unit: null };
    return { name: it.name.slice(0, 120), ...splitQtyText(it.qty) };
  });
}
