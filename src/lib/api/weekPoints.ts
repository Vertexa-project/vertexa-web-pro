import { supabase } from "@/lib/supabase";
import type { WeekPoints } from "@/lib/domain/weekPoints";

export async function getWeekPoints(patientId: string): Promise<WeekPoints> {
  const { data, error } = await supabase.rpc("patient_week_points", { p_patient: patientId });
  if (error) throw error;
  return data as WeekPoints;
}
