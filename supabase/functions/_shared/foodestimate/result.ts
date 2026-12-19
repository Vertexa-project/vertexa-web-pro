// Resposta da estimativa (Quadro #3429): reconhecimento do modelo + calculadora + opção do plano mais parecida. Puro.
// Mantém os campos antigos (items[].quantity_text/kcal/protein_g/carb_g/fat_g/uncertain e total) para o app velho não quebrar.
import { calcItem, findFood, kcalBand, sumItems, type CalcItemOut, type Index } from "../foodcalc/calc.ts";
import { wordsKey } from "../foodcalc/normalize.ts";
import type { Recognition } from "./model.ts";
import { NOTICE_AI, NOTICE_AI_PHOTO, NOTICE_NOT_FOOD, type FoodItem } from "./types.ts";

export interface PlanOption { index: number; code: string | null; name: string | null; kcal: number | null; foods: string[] }
export interface PlanMeal { id: string; options: PlanOption[] }
export interface ClosestOption { meal_id: string; option_index: number; code: string | null; name: string | null; kcal: number | null }

/** Item da resposta: tudo da calculadora, mas kcal/macros sempre número (0 = sem par; matched=false diz que é 0 por falta de dado) para o app velho. */
export interface EstimateItem extends Omit<CalcItemOut, "kcal" | "protein_g" | "carb_g" | "fat_g">, Omit<FoodItem, "grams" | "per100"> {
  confidence: "alta" | "media" | "baixa";
  food_name: string | null;
}

export interface EstimateResponse {
  mode: "demo" | "openai";
  dish: string | null;
  items: EstimateItem[];
  total: { kcal: number; protein_g: number; carb_g: number; fat_g: number };
  kcal_min: number | null;
  kcal_max: number | null;
  closest_option: ClosestOption | null;
  used: number;
  limit: number;
  notice: string;
  cached?: boolean;
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Opção do plano mais parecida com o que foi comido: mesmos alimentos (60%) e kcal próxima (40%). null = nada em comum. */
export function closestOption(ix: Index, items: Array<{ name: string; food_id: string | null }>, totalKcal: number, plan: PlanMeal | null): ClosestOption | null {
  if (!plan || plan.options.length === 0 || items.length === 0) return null;
  const key = (name: string, id: string | null) => id ?? findFood(ix, name)?.id ?? `n:${wordsKey(name)}`;
  const eaten = new Set(items.map((i) => key(i.name, i.food_id)));
  let best: { o: PlanOption; score: number } | null = null;
  for (const o of plan.options) {
    const set = new Set(o.foods.map((f) => key(f, null)));
    const inter = [...eaten].filter((k) => set.has(k)).length;
    if (inter === 0) continue;
    const jac = inter / (eaten.size + set.size - inter);
    const sim = o.kcal && o.kcal > 0 && totalKcal > 0 ? Math.max(0, 1 - Math.abs(totalKcal - o.kcal) / o.kcal) : null;
    const score = sim == null ? jac : 0.6 * jac + 0.4 * sim;
    if (!best || score > best.score) best = { o, score };
  }
  return best && best.score >= 0.2 ? { meal_id: plan.id, option_index: best.o.index, code: best.o.code, name: best.o.name, kcal: best.o.kcal } : null;
}

export function buildEstimate(a: { mode: "demo" | "openai"; rec: Recognition; ix: Index; photo: boolean; plan: PlanMeal | null; used: number; limit: number; cached?: boolean }): EstimateResponse {
  const calcd = a.rec.items.map((r) => {
    const c = calcItem(a.ix, { name: r.food, qty: r.grams > 0 ? r.grams : null, unit: "g" });
    const uncertain = r.confidence === "baixa" || !c.matched;
    const item: EstimateItem = {
      ...c,
      // sem par, o peso reconhecido segue no item: o paciente escolhe o alimento e o app recalcula sem nova chamada
      grams: c.grams ?? (r.grams > 0 ? r.grams : null),
      name: cap(r.food),
      food_name: c.food_name,
      confidence: r.confidence,
      uncertain,
      quantity_text: r.grams > 0 ? `${String(r.grams).replace(".", ",")} g` : "",
      // app velho espera número: item sem par vale 0 e vem marcado uncertain/matched=false
      kcal: c.kcal ?? 0, protein_g: c.protein_g ?? 0, carb_g: c.carb_g ?? 0, fat_g: c.fat_g ?? 0,
    };
    return item;
  });
  const total = sumItems(calcd);
  const band = a.photo && calcd.some((i) => i.matched) ? kcalBand(total.kcal) : null;
  const empty = calcd.length === 0;
  return {
    mode: a.mode, dish: a.rec.dish, items: calcd, total,
    kcal_min: band?.kcal_min ?? null, kcal_max: band?.kcal_max ?? null,
    closest_option: closestOption(a.ix, calcd, total.kcal, a.plan),
    used: a.used, limit: a.limit,
    notice: empty ? NOTICE_NOT_FOOD : a.photo ? NOTICE_AI_PHOTO : NOTICE_AI,
    ...(a.cached ? { cached: true } : {}),
  };
}

/** Linhas do banco → opções do plano de UMA refeição (opção 1 = a própria refeição; 2.. = meals.options). */
export function planMealFromRows(meal: { id: string; calories: number | null; code?: string | null; dish?: string | null; items?: string[] | null; options?: Array<{ items?: string[]; calories?: number | null; code?: string | null; name?: string | null }> | null },
  rows: Array<{ option_index: number; name: string; quantity?: number | null; grams_per_unit?: number | null; unit?: string | null; kcal_100g?: number | null }>): PlanMeal {
  const textFoods = (items: string[] | null | undefined) => (items ?? []).map((t) => t.split(" — ")[0].trim()).filter(Boolean);
  const gramsOf = (r: { quantity?: number | null; unit?: string | null; grams_per_unit?: number | null }) => {
    const u = (r.unit ?? "").toLowerCase();
    if (r.quantity == null) return null;
    if (u === "g" || u === "ml") return r.quantity;
    return r.grams_per_unit != null ? r.quantity * r.grams_per_unit : null;
  };
  const sumKcal = (idx: number): number | null => {
    const rs = rows.filter((r) => r.option_index === idx);
    if (rs.length === 0 || rs.some((r) => r.kcal_100g == null || gramsOf(r) == null)) return null;
    return Math.round(rs.reduce((s, r) => s + (gramsOf(r)! * r.kcal_100g!) / 100, 0));
  };
  const foodsOf = (idx: number, text: string[] | null | undefined) => {
    const rs = rows.filter((r) => r.option_index === idx).map((r) => r.name);
    return rs.length > 0 ? rs : textFoods(text);
  };
  const opts: PlanOption[] = [{ index: 1, code: meal.code ?? null, name: meal.dish ?? null, kcal: meal.calories ?? sumKcal(1), foods: foodsOf(1, meal.items) }];
  (meal.options ?? []).forEach((o, i) => opts.push({ index: i + 2, code: o.code ?? null, name: o.name ?? null, kcal: o.calories ?? sumKcal(i + 2), foods: foodsOf(i + 2, o.items) }));
  return { id: meal.id, options: opts };
}
