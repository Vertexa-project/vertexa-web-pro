// "Meus alimentos" e dietas modelo do profissional (Quadro #3428, C07). Leitura sob RLS; escrita só por RPC.
import { supabase } from "@/lib/supabase";
import type { MealInput } from "@/lib/api/planMutations";

export interface MyFood {
  id: string; name: string; household: string | null; measureGrams: number | null;
  kcal: number | null; protein: number | null; carb: number | null; fat: number | null; fiber: number | null;
}
export interface MyFoodInput { name: string; measure: string; measureGrams: number | null; kcal: number; protein: number; carb: number; fat: number; fiber: number | null }

export async function listMyFoods(): Promise<MyFood[]> {
  const { data, error } = await supabase.from("food_catalog").select("*").eq("source", "rotulo").eq("active", true).order("name");
  if (error) throw error;
  const num = (v: unknown) => (v == null ? null : Number(v));
  return ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
    id: String(r.id), name: String(r.name), household: (r.household_default as string | null) ?? null, measureGrams: num(r.grams_per_unit),
    kcal: num(r.kcal_100), protein: num(r.protein_100), carb: num(r.carb_100), fat: num(r.fat_100), fiber: num(r.fiber_100),
  }));
}

export async function saveMyFood(id: string | null, f: MyFoodInput): Promise<void> {
  const { error } = await supabase.rpc("save_my_food" as never, {
    p_id: id,
    p_data: { name: f.name, measure: f.measure, measure_grams: f.measureGrams, kcal: f.kcal, protein: f.protein, carb: f.carb, fat: f.fat, fiber: f.fiber },
  } as never);
  if (error) throw error;
}
export async function removeMyFood(id: string): Promise<void> {
  const { error } = await supabase.rpc("remove_my_food" as never, { p_id: id } as never);
  if (error) throw error;
}

export interface DietTemplate { id: string; name: string; title: string; meals: MealInput[] }

export async function listDietTemplates(): Promise<DietTemplate[]> {
  const { data, error } = await supabase.from("nutrition_plan_templates" as never).select("id, name, title, meals").order("name");
  if (error) throw error;
  return (data ?? []) as unknown as DietTemplate[];
}
export async function saveDietTemplate(name: string, title: string, meals: MealInput[]): Promise<void> {
  const clean = meals.map(({ time, name: n, items, calories, options, notes, kind }) => ({ time, name: n, items, calories, options, notes, kind }));
  const { error } = await supabase.rpc("save_nutrition_template" as never, { p_name: name, p_title: title, p_meals: clean } as never);
  if (error) throw error;
}
export async function deleteDietTemplate(id: string): Promise<void> {
  const { error } = await supabase.rpc("delete_nutrition_template" as never, { p_id: id } as never);
  if (error) throw error;
}
