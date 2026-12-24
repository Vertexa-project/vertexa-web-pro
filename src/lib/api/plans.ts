import type { MealOptionItemInput } from "@/lib/api/planMutations";
import { totalsOf } from "@/lib/domain/planNutrition";
import { supabase } from "@/lib/supabase";
import type { NutritionPlanFull, PlanListItem, WorkoutPlanFull } from "@/types/db";

/** Plano de treino mais recente do paciente, com treinos (ordenados) e exercícios. */
export async function getWorkoutPlan(patientId: string): Promise<WorkoutPlanFull | null> {
  const { data, error } = await supabase
    .from("workout_plans")
    .select(`*, workouts ( *, workout_exercises ( * ) )`)
    .eq("patient_id", patientId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;

  const plan = data as unknown as WorkoutPlanFull;
  plan.workouts = [...(plan.workouts ?? [])]
    .sort((a, b) => (a.day_index ?? 0) - (b.day_index ?? 0))
    .map((w) => ({
      ...w,
      workout_exercises: [...(w.workout_exercises ?? [])].sort(
        (a, b) => (a.order_index ?? 0) - (b.order_index ?? 0),
      ),
    }));
  return plan;
}

/** Plano alimentar mais recente do paciente, com refeições ordenadas. */
type MealRow = NutritionPlanFull["meals"][number] & { meal_option_items?: Array<MealOptionItemInput & { option_index: number }> };
/** Refeição sem calorias gravadas (algum alimento fora da tabela): leva a soma dos itens conhecidos, a mesma conta do editor. */
export function withPartialKcal({ meal_option_items: rows, ...meal }: MealRow): NutritionPlanFull["meals"][number] {
  if (meal.calories != null) return meal;
  const kcal = Math.round(totalsOf((rows ?? []).filter((r) => r.option_index === 1)).kcal);
  return kcal > 0 ? { ...meal, partial_calories: kcal } : meal;
}

export async function getNutritionPlan(patientId: string): Promise<NutritionPlanFull | null> {
  const { data, error } = await supabase
    .from("nutrition_plans")
    .select(`*, meals ( *, meal_option_items ( option_index, name, quantity, unit, grams_per_unit, kcal_100g, optional, created_at ) )`)
    .eq("patient_id", patientId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;

  const plan = data as unknown as NutritionPlanFull;
  // o simulador troca os alimentos de uma opção sem gravar o plano de novo: a data do conteúdo é a mais nova das duas
  const itemDates = (plan.meals ?? []).flatMap((m) => ((m as { meal_option_items?: Array<{ created_at?: string }> }).meal_option_items ?? []).map((i) => i.created_at ?? ""));
  plan.content_at = [plan.created_at, ...itemDates].reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
  plan.meals = [...(plan.meals ?? [])].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0)).map(withPartialKcal);
  return plan;
}

interface RawPlanRow {
  id: string;
  title: string;
  created_at: string;
  patient_id: string | null;
  patient: { profile: { full_name: string | null } | null } | null;
}

/** Todos os planos (treino + alimentar) entre pacientes, para a tela /planos. */
export async function listAllPlans(): Promise<PlanListItem[]> {
  const select = "id, title, created_at, patient_id, patient:patients ( profile:profiles ( full_name ) )";
  const [w, n] = await Promise.all([
    supabase.from("workout_plans").select(select),
    supabase.from("nutrition_plans").select(select),
  ]);
  if (w.error) throw w.error;
  if (n.error) throw n.error;

  const map = (rows: RawPlanRow[] | null, type: PlanListItem["type"]): PlanListItem[] =>
    (rows ?? []).map((r) => ({
      id: r.id,
      type,
      title: r.title,
      patientId: r.patient_id ?? "",
      patientName: r.patient?.profile?.full_name ?? null,
      createdAt: r.created_at,
    }));

  return [
    ...map(w.data as unknown as RawPlanRow[], "treino"),
    ...map(n.data as unknown as RawPlanRow[], "alimentar"),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
