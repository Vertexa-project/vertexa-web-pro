import { supabase } from "@/lib/supabase";
import type { SaveWorkoutPlanInput } from "@/lib/api/planMutations";

/** Rascunho do plano JÁ PUBLICADO (Quadro #2693): o mesmo conteúdo que o salvar manda, sem paciente nem autor. */
export type WorkoutPlanDraftPayload = Pick<SaveWorkoutPlanInput, "title" | "goal" | "workouts" | "weekBlocks" | "notes">;

export interface WorkoutPlanDraft {
  payload: WorkoutPlanDraftPayload;
  saved_at: string;
  saved_by_name: string;
  based_on_plan: string | null;
}

/** Lê o rascunho guardado (ou null). Só quem prescreve para o paciente lê; o paciente nunca. */
export async function getWorkoutPlanDraft(patientId: string): Promise<WorkoutPlanDraft | null> {
  const { data, error } = await supabase.rpc("workout_plan_draft_get", { p_patient_id: patientId });
  if (error) throw error;
  return (data as WorkoutPlanDraft | null) ?? null;
}

/** Guarda a edição sem publicar: o paciente continua vendo o plano publicado. Devolve a data de gravação. */
export async function saveWorkoutPlanDraft(patientId: string, payload: WorkoutPlanDraftPayload): Promise<string> {
  const { data, error } = await supabase.rpc("workout_plan_draft_save", { p_patient_id: patientId, p_payload: payload });
  if (error) throw error;
  return data as string;
}

export async function discardWorkoutPlanDraft(patientId: string): Promise<void> {
  const { error } = await supabase.rpc("workout_plan_draft_discard", { p_patient_id: patientId });
  if (error) throw error;
}
