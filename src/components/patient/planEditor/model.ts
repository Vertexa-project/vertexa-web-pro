// Formulário do editor do plano alimentar e a sua conversão para o que é gravado. Puro.
import type { MealInput, MealOptionItemInput } from "@/lib/api/planMutations";
import type { StoredItems } from "@/lib/api/planItems";
import { parseOptions } from "@/lib/domain/mealOptions";
import { completeKcal, itemKey, itemsOfText, linesOf, toOptionItem, totalsOf, type Totals } from "@/lib/domain/planNutrition";
import type { NutritionPlanFull } from "@/types/db";
import type { CalcItemOut } from "../../../../supabase/functions/_shared/foodcalc/calc";

/** calories: null = automático (o gravado enquanto os itens não mudam; depois, o da tabela). */
export interface OptionForm {
  items: string;
  calories: string | null;
  /** O que veio gravado (plano ou modelo): vale enquanto os itens forem os mesmos. */
  orig?: { items: string; calories: string };
  /** Posição desta opção no plano gravado (2..6); os itens calculados e as marcações a acompanham. */
  source?: number;
}
export interface MealForm extends OptionForm {
  /** Id da refeição no plano gravado: mantê-lo preserva as marcações "Comi esta" do paciente. */
  id?: string;
  time: string;
  name: string;
  notes: string;
  complement: boolean;
  options: OptionForm[];
}
export interface PlanForm { title: string; notes: string; meals: MealForm[] }

export const emptyMeal = (): MealForm => ({ time: "", name: "", items: "", calories: null, notes: "", complement: false, options: [] });
export const emptyComplement = (): MealForm => ({ ...emptyMeal(), name: "Complemento diário", complement: true });

const saved = (items: string, calories: number | null | undefined) => ({ items, calories: null, orig: { items, calories: calories?.toString() ?? "" } });

export function fromExisting(plan: NutritionPlanFull | null): PlanForm {
  if (!plan) return { title: "", notes: "", meals: [emptyMeal()] };
  return {
    title: plan.title,
    notes: plan.notes ?? "",
    meals: plan.meals.length
      ? plan.meals.map((m) => ({
          id: m.id,
          time: m.time ?? "",
          name: m.name ?? "",
          notes: m.notes ?? "",
          complement: m.kind === "complemento",
          ...saved((m.items ?? []).join("\n"), m.calories),
          options: parseOptions(m.options).map((o, k) => ({ ...saved(o.items.join("\n"), o.calories), source: k + 2 })),
        }))
      : [emptyMeal()],
  };
}

/** Dieta modelo → formulário: refeições novas (sem id), com os valores que o modelo trouxe. */
export function fromTemplate(t: { title: string; meals: MealInput[] }, notes: string): PlanForm {
  return {
    title: t.title,
    notes,
    meals: t.meals.map((m) => ({
      ...emptyMeal(),
      time: m.time ?? "", name: m.name ?? "", notes: m.notes ?? "", complement: m.kind === "complemento",
      ...saved((m.items ?? []).join("\n"), m.calories),
      options: (m.options ?? []).map((o) => saved(o.items.join("\n"), o.calories)),
    })),
  };
}

/** "450,5" → 451; "1.600" e "1.600,4" → 1600 (ponto de milhar). Não depende do idioma do navegador, que lia "450,5" como 4505. */
export function toKcal(v: string): number | null {
  const t = v.replace(/\s|kcal/gi, "");
  if (!t) return null;
  const n = Number(/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

export const unchanged = (o: OptionForm) => o.orig != null && linesOf(o.items).join("\n") === linesOf(o.orig.items).join("\n");

export interface CalcSource { cache: Map<string, CalcItemOut>; stored: StoredItems | null }

/** Itens desta opção: os gravados (se nada mudou) ou os calculados agora. */
export function optionItems(o: OptionForm, mealId: string | undefined, index: number | undefined, src: CalcSource): MealOptionItemInput[] {
  const kept = unchanged(o) && mealId && index ? src.stored?.[`${mealId}|${index}`] : undefined;
  return kept?.length ? kept : itemsOfText(o.items).map((i) => toOptionItem(i, src.cache.get(itemKey(i))));
}

export const mealItems = (m: MealForm, src: CalcSource) => optionItems(m, m.id, 1, src);
export const optionTotals = (o: OptionForm, mealId: string | undefined, index: number | undefined, src: CalcSource): Totals => totalsOf(optionItems(o, mealId, index, src));

/** O que o campo de calorias mostra e o que será gravado. */
export function caloriesText(o: OptionForm, totals: Totals): string {
  if (o.calories != null) return o.calories;
  if (unchanged(o)) return o.orig!.calories;
  return completeKcal(totals)?.toString() ?? "";
}

export function toMealInput(m: MealForm, src: CalcSource, withItems: boolean): MealInput {
  const first = mealItems(m, src);
  const options = m.options
    .map((o) => {
      const items = optionItems(o, m.id, o.source, src);
      return { items: linesOf(o.items), calories: toKcal(caloriesText(o, totalsOf(items))), source: o.source, structured: items };
    })
    .filter((o) => o.items.length > 0);
  return {
    ...(m.id ? { id: m.id, optionSources: [1, ...options.map((o) => o.source ?? null)] } : {}),
    time: m.complement ? null : m.time.trim() || null,
    name: m.name.trim() || null,
    items: linesOf(m.items),
    calories: toKcal(caloriesText(m, totalsOf(first))),
    options: options.map(({ items, calories }) => ({ items, calories })),
    notes: m.notes.trim(),
    kind: m.complement ? "complemento" : "refeicao",
    ...(withItems ? { optionItems: [first, ...options.map((o) => o.structured)].map((items, k) => ({ option_index: k + 1, items: items.slice(0, 30) })) } : {}),
  };
}

const minutesOf = (t: string): number | null => {
  const m = /^(\d{1,2})(?::|h)(\d{2})?/i.exec(t.trim());
  return m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : null;
};

/** Refeição nova com horário entra no lugar certo do dia; as que já existiam mantêm a ordem do profissional. Complemento vai ao fim. */
export function placeNewMeals<T extends { id?: string | null; time: string; complement?: boolean }>(list: T[]): T[] {
  const complements = list.filter((m) => m.complement);
  const meals = list.filter((m) => !m.complement);
  if (!meals.some((m) => m.id)) return [...meals, ...complements];
  const out = meals.filter((m) => m.id || minutesOf(m.time) === null);
  for (const m of meals.filter((x) => !x.id && minutesOf(x.time) !== null)) {
    const at = out.findIndex((x) => (minutesOf(x.time) ?? -1) > (minutesOf(m.time) as number));
    out.splice(at < 0 ? out.length : at, 0, m);
  }
  return [...out, ...complements];
}
