// Cálculo puro do plano compartilhável (Quadro #3181). Regras da especificação:
//   valor = nutriente × quantidade / 100; unidade "un" converte pelos g da medida (grams_per_unit);
//   total da opção = itens da opção + itens comuns; total do dia = soma das opções A + extras;
//   arredondar SÓ na exibição; alimento sem cadastro mostra só a porção e NÃO soma (nunca vira zero).
import type { Food, Macros, ShareItem, ShareMeal, SharePlan, ShareOption } from "./types";

export type SkipReason = "sem_cadastro" | "sem_valores" | "sem_quantidade" | "sem_conversao";

export interface ItemCalc {
  /** Gramas (ou ml) da porção; nulo quando não dá para saber. */
  grams: number | null;
  macros: Macros | null;
  reason: SkipReason | null;
}

export type FoodIndex = ReadonlyMap<string, Food>;

export const ZERO: Macros = { kcal: 0, protein: 0, carb: 0, fat: 0 };

export function addMacros(a: Macros, b: Macros): Macros {
  return { kcal: a.kcal + b.kcal, protein: a.protein + b.protein, carb: a.carb + b.carb, fat: a.fat + b.fat };
}

export function hasAllValues(f: Food): boolean {
  return f.kcal_100 != null && f.protein_100 != null && f.carb_100 != null && f.fat_100 != null;
}

/** Porção em g/ml: "g" e "ml" valem a própria quantidade; "un" multiplica pelos g de 1 unidade da medida do alimento. */
export function itemGrams(item: ShareItem, food: Food | undefined): number | null {
  if (item.quantidade == null || !Number.isFinite(item.quantidade) || item.quantidade < 0) return null;
  if (item.unidade !== "un") return item.quantidade;
  if (food?.grams_per_unit == null) return null;
  return item.quantidade * food.grams_per_unit;
}

export function calcItem(item: ShareItem, foods: FoodIndex): ItemCalc {
  const food = item.alimento_id ? foods.get(item.alimento_id) : undefined;
  if (!food) return { grams: itemGrams(item, undefined), macros: null, reason: "sem_cadastro" };
  const grams = itemGrams(item, food);
  if (!hasAllValues(food)) return { grams, macros: null, reason: "sem_valores" };
  if (item.quantidade == null) return { grams: null, macros: null, reason: "sem_quantidade" };
  if (grams == null) return { grams: null, macros: null, reason: "sem_conversao" };
  const k = grams / 100;
  return {
    grams,
    reason: null,
    macros: { kcal: (food.kcal_100 as number) * k, protein: (food.protein_100 as number) * k, carb: (food.carb_100 as number) * k, fat: (food.fat_100 as number) * k },
  };
}

export interface Sum {
  macros: Macros;
  counted: number;
  skipped: number;
}

export function sumItems(items: ShareItem[], foods: FoodIndex): Sum {
  let macros = ZERO;
  let counted = 0;
  let skipped = 0;
  for (const it of items) {
    const c = calcItem(it, foods);
    if (c.macros) {
      macros = addMacros(macros, c.macros);
      counted += 1;
    } else skipped += 1;
  }
  return { macros, counted, skipped };
}

/** Total de uma opção: itens da opção + itens comuns da refeição. */
export function optionTotal(meal: ShareMeal, option: ShareOption, foods: FoodIndex): Sum {
  return sumItems([...option.itens, ...meal.itens_comuns], foods);
}

/** Opção A da refeição: a de letra A se estiver incluída; senão a primeira incluída. Nula se nenhuma. */
export function firstOption(meal: ShareMeal): ShareOption | null {
  const inc = [...meal.opcoes].filter((o) => o.incluida).sort((a, b) => a.ordem - b.ordem);
  return inc.find((o) => o.letra === "A") ?? inc[0] ?? null;
}

export interface DayTotal extends Sum {
  /** Quantas refeições (e extras) entraram na soma. */
  meals: number;
}

/** Total do dia: soma das opções A (e das opções A das refeições extras). Itens sem valor ficam de fora e são contados em `skipped`. */
export function dayTotal(plan: Pick<SharePlan, "refeicoes">, foods: FoodIndex): DayTotal {
  let macros = ZERO;
  let counted = 0;
  let skipped = 0;
  let meals = 0;
  for (const m of plan.refeicoes) {
    const o = firstOption(m);
    if (!o) continue;
    const t = optionTotal(m, o, foods);
    macros = addMacros(macros, t.macros);
    counted += t.counted;
    skipped += t.skipped;
    meals += 1;
  }
  return { macros, counted, skipped, meals };
}

export interface MacroShare {
  protein: number;
  carb: number;
  fat: number;
}

/** % da energia por macro (proteína e carbo 4 kcal/g, gordura 9 kcal/g), sobre a soma das kcal dos macros. Nulo sem energia. */
export function macroPercents(m: Macros): MacroShare | null {
  const e = m.protein * 4 + m.carb * 4 + m.fat * 9;
  if (e <= 0) return null;
  return { protein: (m.protein * 4 * 100) / e, carb: (m.carb * 4 * 100) / e, fat: (m.fat * 9 * 100) / e };
}
