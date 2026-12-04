import { supabase } from "@/lib/supabase";
import type { TrainingWeek } from "@/lib/domain/trainingWeek";

/** Semana de treinamento da paciente (segunda a domingo, BRT), uma chamada por semana. Só equipe clínica com acesso (RPC SECURITY DEFINER). */
export async function getPatientTrainingWeek(patientId: string, weekStart?: string | null): Promise<TrainingWeek> {
  const { data, error } = await supabase.rpc("patient_training_week", { p_patient: patientId, p_week_start: weekStart ?? null });
  if (error) throw error;
  return data as TrainingWeek;
}

/** Metas de força (sessões/semana) e cardio (minutos/semana); null tira a meta ("não aplicável"). */
export async function setTrainingGoals(patientId: string, strength: number | null, cardio: number | null): Promise<void> {
  const { error } = await supabase.rpc("set_training_goals", { p_patient: patientId, p_strength: strength, p_cardio: cardio });
  if (error) throw error;
}
