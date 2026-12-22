// Itens estruturados do plano ativo, com os valores por 100 g (o editor mantém o que não mudou).
import { supabase } from "@/lib/supabase";
import type { MealOptionItemInput } from "@/lib/api/planMutations";

/** Chave "mealId|option_index". "*" e não lista de colunas: fiber_100g pode ainda não existir no banco. */
export type StoredItems = Record<string, MealOptionItemInput[]>;

export async function getStoredItems(mealIds: string[]): Promise<StoredItems> {
  if (mealIds.length === 0) return {};
  const { data, error } = await supabase.from("meal_option_items").select("*").in("meal_id", mealIds).order("option_index").order("position");
  if (error) throw error;
  const out: StoredItems = {};
  const num = (v: unknown) => (v == null || v === "" ? null : Number(v));
  for (const r of (data ?? []) as Record<string, unknown>[]) {
    (out[`${String(r.meal_id)}|${Number(r.option_index)}`] ??= []).push({
      name: String(r.name ?? ""), quantity: num(r.quantity), unit: (r.unit as string | null) ?? null, grams_per_unit: num(r.grams_per_unit),
      kcal_100g: num(r.kcal_100g), protein_100g: num(r.protein_100g), carb_100g: num(r.carb_100g), fat_100g: num(r.fat_100g),
      fiber_100g: num(r.fiber_100g), optional: r.optional === true, source: (r.source as string | null) ?? null,
    });
  }
  return out;
}
