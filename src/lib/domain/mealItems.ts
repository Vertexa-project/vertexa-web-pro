// Itens estruturados do plano (meal_option_items) × calculadora (Quadro #3429). Puro, sem I/O.
// A importação lê "Banana — 100 g"; a calculadora (Edge Function vertexa-food-calc) devolve os valores por 100 g; aqui os dois se juntam.
// Item sem par fica com os valores nulos (o simulador lista "sem informação nutricional"; nunca vira zero).
import type { CalcItemOut } from "../../../supabase/functions/_shared/foodcalc/calc";
import type { MealInput, MealOptionItemInput } from "@/lib/api/planMutations";

export interface CalcRequestItem { name: string; qty: number | null; unit: string | null }
export type CalcFn = (items: CalcRequestItem[]) => Promise<CalcItemOut[]>;

/** Todos os itens de todas as opções, numa lista só (uma chamada à calculadora por importação). */
export function collectCalcItems(meals: MealInput[]): CalcRequestItem[] {
  return meals.flatMap((m) => (m.optionItems ?? []).flatMap((o) => o.items.map((i) => ({ name: i.name, qty: i.quantity, unit: i.unit }))));
}

export const NUTRITION_SOURCE = "calculadora";

/** Devolve as refeições com os valores por 100 g (e gramas por unidade) em cada item; `results` na mesma ordem de collectCalcItems. */
export function applyCalc(meals: MealInput[], results: CalcItemOut[]): MealInput[] {
  let k = 0;
  return meals.map((m) => {
    if (!m.optionItems) return m;
    return {
      ...m,
      optionItems: m.optionItems.map((o) => ({
        ...o,
        items: o.items.map((i): MealOptionItemInput => {
          const r = results[k++];
          // sem par (ou sem medida para a unidade): valores nulos; achou o alimento mas não os gramas: ainda guarda os valores por 100 g
          if (!r || r.kcal_100g == null) return { ...i, grams_per_unit: null, kcal_100g: null, protein_100g: null, carb_100g: null, fat_100g: null, source: null };
          return { ...i, grams_per_unit: r.grams_per_unit, kcal_100g: r.kcal_100g, protein_100g: r.protein_100g, carb_100g: r.carb_100g, fat_100g: r.fat_100g, source: r.food_name ? `${NUTRITION_SOURCE}: ${r.food_name}`.slice(0, 80) : NUTRITION_SOURCE };
        }),
      })),
    };
  });
}

/** Junta calculadora e refeições. Falha da calculadora não impede de salvar o plano: os itens seguem sem valores. */
export async function enrichMeals(meals: MealInput[], calcFn: CalcFn | undefined): Promise<MealInput[]> {
  const wanted = collectCalcItems(meals);
  if (!calcFn || wanted.length === 0) return meals;
  try {
    const out = await calcFn(wanted);
    return out.length === wanted.length ? applyCalc(meals, out) : meals;
  } catch {
    return meals;
  }
}
