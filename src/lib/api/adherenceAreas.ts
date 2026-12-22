import { supabase } from "@/lib/supabase";
import type { AdherenceAreaRow } from "@/lib/domain/adherenceAreas";

/** Previsto x feito por área no período (YYYY-MM-DD). Mesma função do app e dos PDFs. */
export async function getPatientAdherence(patientId: string, from: string, to: string): Promise<AdherenceAreaRow[]> {
  const { data, error } = await supabase.rpc("patient_adherence", { p_patient: patientId, p_from: from, p_to: to });
  if (error) throw error;
  return (data ?? []) as AdherenceAreaRow[];
}
