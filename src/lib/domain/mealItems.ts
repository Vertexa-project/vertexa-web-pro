// Itens estruturados do plano (meal_option_items) × calculadora (Quadro #3429). Puro, sem I/O.
// A importação lê "Banana — 100 g"; a calculadora (Edge Function vertexa-food-calc) devolve os valores por 100 g; aqui os dois se juntam.
// Item sem par fica com os valores nulos (o simulador lista "sem informação nutricional"; nunca vira zero).
import type { CalcItemOut } from "../../../supabase/functions/_shared/foodcalc/calc";
import type { MealInput, MealOptionItemInput } from "@/lib/api/planMutations";

export interface CalcRequestItem { name: string; qty: number | null; unit: string | null; food_id?: string }
/** Item com o alimento da biblioteca escolhido na Conferência: vai à calculadora pelo id e não é gravado. */
type Linked = MealOptionItemInput & { food_id?: string };
export type CalcFn = (items: CalcRequestItem[]) => Promise<CalcItemOut[]>;

/** Todos os itens de todas as opções, numa lista só (uma chamada à calculadora por importação). */
export function collectCalcItems(meals: MealInput[]): CalcRequestItem[] {
  return meals.flatMap((m) => (m.optionItems ?? []).flatMap((o) => o.items.map((i: Linked) => ({ name: i.name, qty: i.quantity, unit: i.unit, ...(i.food_id ? { food_id: i.food_id } : {}) }))));
}

export const NUTRITION_SOURCE = "calculadora";
/** Itens por chamada à calculadora (o servidor recusa acima de 60). */
export const CALC_CHUNK = 50;

/** Devolve as refeições com os valores por 100 g (e gramas por unidade) em cada item; `results` na mesma ordem de collectCalcItems. */
export function applyCalc(meals: MealInput[], results: CalcItemOut[]): MealInput[] {
  let k = 0;
  return meals.map((m) => {
    if (!m.optionItems) return m;
    return {
      ...m,
      optionItems: m.optionItems.map((o) => ({
        ...o,
        items: o.items.map(({ food_id: _chosen, ...i }: Linked): MealOptionItemInput => {
          const r = results[k++];
          // sem par (ou sem medida para a unidade): valores nulos; achou o alimento mas não os gramas: ainda guarda os valores por 100 g
          if (!r || r.kcal_100g == null) return { ...i, grams_per_unit: null, kcal_100g: null, protein_100g: null, carb_100g: null, fat_100g: null, fiber_100g: null, source: null };
          return { ...i, grams_per_unit: r.grams_per_unit, kcal_100g: r.kcal_100g, protein_100g: r.protein_100g, carb_100g: r.carb_100g, fat_100g: r.fat_100g, fiber_100g: r.fiber_100g ?? null, source: r.food_name ? `${NUTRITION_SOURCE}: ${r.food_name}`.slice(0, 80) : NUTRITION_SOURCE };
        }),
      })),
    };
  });
}

/** Junta calculadora e refeições. Falha da calculadora não impede de salvar o plano: os itens seguem sem valores. */
export async function enrichMeals(meals: MealInput[], calcFn: CalcFn | undefined): Promise<MealInput[]> {
  const wanted = collectCalcItems(meals);
  const plain = () => meals.map((m) => (m.optionItems ? { ...m, optionItems: m.optionItems.map((o) => ({ ...o, items: o.items.map(({ food_id: _chosen, ...x }: Linked) => x) })) } : m));
  if (!calcFn || wanted.length === 0) return plain();
  try {
    // A calculadora aceita até 60 itens por chamada (um plano de 4 refeições × 4 opções passa disso): lotes em paralelo, na mesma ordem.
    const chunks: CalcRequestItem[][] = [];
    for (let i = 0; i < wanted.length; i += CALC_CHUNK) chunks.push(wanted.slice(i, i + CALC_CHUNK));
    const out = (await Promise.all(chunks.map((c) => calcFn(c)))).flat();
    return out.length === wanted.length ? applyCalc(meals, out) : plain();
  } catch {
    return plain();
  }
}
