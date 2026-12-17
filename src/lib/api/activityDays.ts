import { supabase } from "@/lib/supabase";

/**
 * Instantes de atividade do paciente no app (peso, treino, hábitos...: activity_events), do mais novo para o mais antigo, a partir de `sinceIso`.
 * Base da cobertura do VRI nos PDFs ("N de M dias com registro"). Só lê (RLS por paciente) e nunca derruba o PDF: falha devolve lista vazia.
 */
export async function getActivityDates(patientId: string, sinceIso: string | null, limit = 5000): Promise<string[]> {
  try {
    let q = supabase.from("activity_events").select("created_at").eq("patient_id", patientId).order("created_at", { ascending: false }).limit(limit);
    if (sinceIso) q = q.gte("created_at", sinceIso);
    const { data, error } = await q;
    if (error) throw error;
    return (data ?? []).map((r) => (r as { created_at: string | null }).created_at).filter((d): d is string => Boolean(d));
  } catch {
    return [];
  }
}
