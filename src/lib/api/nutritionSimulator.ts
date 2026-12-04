import { supabase } from "@/lib/supabase";
import type { NutritionSimulation, SimSelection } from "@/lib/domain/nutritionSimulator";

/** Simulação do dia (uma chamada, conta no servidor). Só equipe clínica com acesso; a simulação não grava nada. */
export async function getPatientNutritionSimulation(patientId: string, selection: SimSelection, marginKcal: number | null): Promise<NutritionSimulation> {
  const { data, error } = await supabase.rpc("patient_nutrition_simulation", { p_patient: patientId, p_selection: selection, p_margin_kcal: marginKcal });
  if (error) throw error;
  return data as NutritionSimulation;
}

export interface OptionItemInput {
  name: string; quantity: number | null; unit: string | null; grams_per_unit: number | null;
  kcal_100g: number | null; protein_100g: number | null; carb_100g: number | null; fat_100g: number | null; optional: boolean; source: string | null;
}

/** Troca os alimentos (com valores por 100 g) de UMA opção de refeição. Só nutricionista da clínica. */
export async function saveMealOptionItems(mealId: string, optionIndex: number, items: OptionItemInput[]): Promise<void> {
  const { error } = await supabase.rpc("save_meal_option_items", { p_meal: mealId, p_option: optionIndex, p_items: items });
  if (error) throw error;
}

export interface TargetsInput { kcal: number | null; protein: number | null; carb: number | null; fat: number | null; margin: number | null }
/** Meta do dia e margem de preparo do plano. Só nutricionista da clínica. */
export async function setNutritionTargets(patientId: string, t: TargetsInput): Promise<void> {
  const { error } = await supabase.rpc("set_nutrition_targets", { p_patient: patientId, p_kcal: t.kcal, p_protein: t.protein, p_carb: t.carb, p_fat: t.fat, p_margin: t.margin });
  if (error) throw error;
}
