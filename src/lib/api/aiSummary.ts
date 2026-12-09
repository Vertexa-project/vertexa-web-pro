import { invokeFn } from "@/lib/api/clinical";
import { supabase } from "@/lib/supabase";
import type { AiSummaryKind, AiSummaryRow } from "@/lib/domain/aiSummary";

/** Resumos guardados do paciente (uma consulta simples por índice; só a equipe clínica com acesso ao paciente — a RPC confere). */
export async function listAiSummaries(patientId: string): Promise<AiSummaryRow[]> {
  const { data, error } = await supabase.rpc("get_patient_ai_summaries", { p_patient: patientId });
  if (error) throw error;
  return (Array.isArray(data) ? data : []) as AiSummaryRow[];
}

/** Gera (ou atualiza) o resumo. Só sob clique: a Edge Function lê os dados, monta e guarda. */
export function generateAiSummary(kind: AiSummaryKind, patientId: string, preConsultaId?: string): Promise<{ mode: "demo" | "openai" }> {
  return invokeFn<{ mode: "demo" | "openai" }>("vertexa-resumo-ia", {
    action: "generate", kind, patient_id: patientId, ...(preConsultaId ? { pre_consulta_id: preConsultaId } : {}),
  });
}
