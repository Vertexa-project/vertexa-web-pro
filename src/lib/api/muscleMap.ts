import { supabase } from "@/lib/supabase";
import type { MuscleMap, MusclePeriod } from "@/lib/domain/muscleMap";

/** Mapa muscular do paciente (séries por músculo no período + o período anterior + mobilidade por região), uma chamada. Só equipe clínica com acesso (RPC SECURITY DEFINER). */
export async function getPatientMuscleMap(patientId: string, period: MusclePeriod): Promise<MuscleMap> {
  const { data, error } = await supabase.rpc("patient_muscle_map", { p_patient: patientId, p_period: period });
  if (error) throw error;
  return data as MuscleMap;
}
