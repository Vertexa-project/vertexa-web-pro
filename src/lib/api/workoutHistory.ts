import { supabase } from "@/lib/supabase";
import type { WorkoutHistory } from "@/lib/domain/workoutHistory";

/** Treinos que o paciente fez pelo app nos últimos N dias, com o prescrito e o feito por exercício e as notas dele. Só equipe clínica com acesso (RPC SECURITY DEFINER). */
export async function getPatientWorkoutHistory(patientId: string, days: number): Promise<WorkoutHistory> {
  const { data, error } = await supabase.rpc("patient_workout_history", { p_patient: patientId, p_days: days });
  if (error) throw error;
  return data as WorkoutHistory;
}
