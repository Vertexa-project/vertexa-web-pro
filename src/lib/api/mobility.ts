import { supabase } from "@/lib/supabase";
import type { MobilityWeek } from "@/lib/domain/mobility";

/** Semana de mobilidade da paciente (segunda a domingo, BRT): realizado e meta. Só equipe clínica com acesso (RPC SECURITY DEFINER). */
export async function getPatientMobilityWeek(patientId: string, weekStart?: string | null): Promise<MobilityWeek> {
  const { data, error } = await supabase.rpc("patient_mobility_week", { p_patient: patientId, p_week_start: weekStart ?? null });
  if (error) throw error;
  return data as MobilityWeek;
}

/** Define a meta semanal (1 a 14 sessões); null tira a meta ("sem meta"). */
export async function setMobilityGoal(patientId: string, sessions: number | null): Promise<void> {
  const { error } = await supabase.rpc("set_mobility_goal", { p_patient: patientId, p_sessions: sessions });
  if (error) throw error;
}
