import { supabase } from "@/lib/supabase";

export interface PlanVersionMeal {
  id: string;
  time: string | null;
  name: string | null;
  items: string[] | null;
  calories: number | null;
  options?: unknown;
  code?: string | null;
  dish?: string | null;
  /** Marcações do paciente guardadas quando a refeição (ou opção) saiu do plano. */
  marks?: unknown[];
}

export interface PlanVersion {
  id: string;
  version: number;
  title: string;
  saved_at: string;
  saved_by_name: string | null;
  snapshot: { meals?: PlanVersionMeal[] };
}

/** Versões anteriores do plano alimentar (a atual é o próprio plano), da mais nova para a mais antiga. */
export async function getNutritionPlanHistory(patientId: string): Promise<PlanVersion[]> {
  const { data, error } = await supabase
    .from("nutrition_plan_versions")
    .select("id, version, title, saved_at, saved_by_name, snapshot")
    .eq("patient_id", patientId)
    .order("version", { ascending: false });
  if (error) throw error;
  return (data ?? []) as PlanVersion[];
}

/** Grava o conteúdo da versão como uma versão nova. `expectedAt` = `created_at` do plano que está na tela. */
export async function restoreNutritionPlanVersion(versionId: string, expectedAt: string | null): Promise<void> {
  const { error } = await supabase.rpc("restore_nutrition_plan_version", { p_version_id: versionId, p_expected_at: expectedAt });
  if (error) throw error;
}
