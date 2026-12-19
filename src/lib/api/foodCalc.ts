// Cliente da Edge Function `vertexa-food-calc` (calculadora de alimentos única; Quadro #3429).
import { supabase } from "@/lib/supabase";
import type { CalcItemOut, CalcOut, SearchHit } from "../../../supabase/functions/_shared/foodcalc/calc";
import type { CalcRequestItem } from "@/lib/domain/mealItems";

export type { CalcItemOut, CalcOut, SearchHit };

export async function calcFoods(items: CalcRequestItem[], band = false): Promise<CalcOut> {
  const { data, error } = await supabase.functions.invoke("vertexa-food-calc", { body: { action: "calc", items, band } });
  if (error) throw error;
  return data as CalcOut;
}

export async function searchFoods(q: string, limit = 20): Promise<SearchHit[]> {
  const { data, error } = await supabase.functions.invoke("vertexa-food-calc", { body: { action: "search", q, limit } });
  if (error) throw error;
  return (data as { foods: SearchHit[] }).foods;
}

/** Para a importação do plano: só a lista de itens calculados. */
export const calcItemsForPlan = async (items: CalcRequestItem[]): Promise<CalcItemOut[]> => (await calcFoods(items)).items;
