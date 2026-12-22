// Contas do editor do plano (Quadro #3428, C07): itens de uma opção → kcal, macros e fibra pela calculadora. Puro.
// Item sem par na tabela fica "sem dado": nunca vira zero nem número inventado, e o total diz que é parcial.
import { lineItems, type LineItem } from "../../../supabase/functions/_shared/foodcalc/lines";
import type { CalcItemOut } from "../../../supabase/functions/_shared/foodcalc/calc";
import type { MealOptionItemInput } from "@/lib/api/planMutations";

export const linesOf = (text: string) => text.split("\n").map((s) => s.trim()).filter(Boolean);
export const itemsOfText = (text: string): LineItem[] => linesOf(text).flatMap(lineItems);
export const itemKey = (i: LineItem) => `${i.name.toLowerCase()}|${i.qty ?? ""}|${i.unit ?? ""}`;

/** Linha calculada (nova) → linha gravada em meal_option_items. */
export function toOptionItem(i: LineItem, r: CalcItemOut | undefined): MealOptionItemInput {
  const known = r != null && r.kcal_100g != null;
  return {
    name: i.name, quantity: i.qty, unit: i.unit,
    grams_per_unit: known ? r.grams_per_unit : null,
    kcal_100g: known ? r.kcal_100g : null, protein_100g: known ? r.protein_100g : null,
    carb_100g: known ? r.carb_100g : null, fat_100g: known ? r.fat_100g : null,
    fiber_100g: known ? r.fiber_100g ?? null : null,
    source: known ? (r.food_name ? `calculadora: ${r.food_name}`.slice(0, 80) : "calculadora") : null,
  };
}

/** Mesma conta de gramas do simulador e do app. */
export function gramsOf(i: MealOptionItemInput): number | null {
  if (i.quantity == null) return null;
  const u = (i.unit ?? "").trim().toLowerCase();
  if (["g", "gr", "grama", "gramas", "ml"].includes(u)) return i.quantity;
  if (["kg", "l"].includes(u)) return i.quantity * 1000;
  return i.grams_per_unit != null ? i.quantity * i.grams_per_unit : null;
}

export interface Totals {
  kcal: number; protein_g: number; carb_g: number; fat_g: number; fiber_g: number;
  items: number;
  /** Nomes sem caloria pela tabela. */
  missing: string[];
  /** Itens com valor mas sem fibra na fonte (entram como parcial). */
  noFiber: number;
}
export const emptyTotals = (): Totals => ({ kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0, fiber_g: 0, items: 0, missing: [], noFiber: 0 });

export function totalsOf(items: MealOptionItemInput[]): Totals {
  const t = emptyTotals();
  for (const i of items) {
    if (i.optional) continue;
    t.items++;
    const g = gramsOf(i);
    if (g == null || i.kcal_100g == null) { t.missing.push(i.name); t.noFiber++; continue; }
    const per = (v: number | null | undefined) => (g * Number(v ?? 0)) / 100;
    t.kcal += per(i.kcal_100g); t.protein_g += per(i.protein_100g); t.carb_g += per(i.carb_100g); t.fat_g += per(i.fat_100g);
    if (i.fiber_100g == null) t.noFiber++; else t.fiber_g += per(i.fiber_100g);
  }
  return t;
}

export function addTotals(list: Totals[]): Totals {
  return list.reduce((a, b) => ({
    kcal: a.kcal + b.kcal, protein_g: a.protein_g + b.protein_g, carb_g: a.carb_g + b.carb_g, fat_g: a.fat_g + b.fat_g, fiber_g: a.fiber_g + b.fiber_g,
    items: a.items + b.items, missing: [...a.missing, ...b.missing], noFiber: a.noFiber + b.noFiber,
  }), emptyTotals());
}

/** kcal que a tabela pode afirmar: só com TODOS os itens conhecidos. */
export const completeKcal = (t: Totals): number | null => (t.items > 0 && t.missing.length === 0 ? Math.round(t.kcal) : null);

const n = (v: number) => (Math.round(v * 10) / 10).toLocaleString("pt-BR");
export function macrosText(t: Totals): string {
  if (t.items === 0 || t.missing.length === t.items) return "Sem dado na tabela";
  const fiber = t.noFiber >= t.items ? "Fibra sem dado" : `Fibra ${n(t.fiber_g)} g${t.noFiber > 0 ? " (parcial)" : ""}`;
  return `P ${n(t.protein_g)} g · C ${n(t.carb_g)} g · G ${n(t.fat_g)} g · ${fiber}`;
}
export const missingNote = (t: Totals): string | null =>
  t.missing.length === 0 ? null : `Sem dado: ${[...new Set(t.missing)].slice(0, 6).join(", ")}${t.missing.length > 6 ? "…" : ""}`;
