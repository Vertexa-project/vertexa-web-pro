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

/**
 * Dias com qualquer registro do paciente a partir de `sinceIso`: atividade no app, sono, suplementos tomados e treinos feitos.
 * Mesma base do relatório completo (cobertura do VRI igual em todos os PDFs). Cada leitura que falhar vira lista vazia.
 */
export async function getRecordDates(patientId: string, sinceIso: string | null): Promise<string[]> {
  const sinceDay = sinceIso ? sinceIso.slice(0, 10) : null;
  const days = async (table: string, col: string): Promise<string[]> => {
    try {
      let q = supabase.from(table).select(col).eq("patient_id", patientId).limit(5000);
      if (sinceDay) q = q.gte(col, sinceDay);
      const { data, error } = await q;
      if (error) throw error;
      return ((data ?? []) as unknown as Array<Record<string, string | null>>).map((r) => r[col]).filter((d): d is string => Boolean(d));
    } catch {
      return [];
    }
  };
  const parts = await Promise.all([
    getActivityDates(patientId, sinceIso),
    days("sleep_logs", "slept_on"),
    days("supplement_intakes", "taken_on"),
    days("workout_session_logs", "performed_on"),
  ]);
  return parts.flat();
}
