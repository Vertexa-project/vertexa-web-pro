import { supabase } from "@/lib/supabase";

/**
 * Data (ISO) da última consulta CONCLUÍDA do paciente = prontuário de consulta finalizado
 * (clinical_encounters.status = 'finalizado'; demonstração não conta). Sem consulta → null.
 */
export async function getLastFinalizedConsultAt(patientId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("clinical_encounters")
    .select("finalized_at")
    .eq("patient_id", patientId)
    .eq("status", "finalizado")
    .eq("is_demo", false)
    .not("finalized_at", "is", null)
    .order("finalized_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data as { finalized_at: string } | null)?.finalized_at ?? null;
}
