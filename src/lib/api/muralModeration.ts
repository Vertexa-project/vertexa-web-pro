// Moderação do mural das Expedições (Quadro #2280, Entrega 4): RPCs SECURITY DEFINER da equipe da PRÓPRIA clínica.
// O servidor recusa quem não é admin, profissional clínico ou gestor da clínica (Recepção/Financeiro/Estoque não passam) e nunca devolve outra clínica.
// Do autor só chega o APELIDO (nunca nome do paciente).
import { supabase } from "@/lib/supabase";

export type MuralScope = "cordada" | "comunidade";
export type MuralReason = "ofensivo" | "spam" | "dado_pessoal" | "outro";
export type ModerationAction = "manter" | "remover";
export interface ReportedMessage {
  id: string;
  scope: MuralScope;
  body: string;
  created_at: string;
  /** `ativa` = ainda no mural (menos de 3 denúncias); `em_revisao` = fora do mural até a equipe decidir. */
  status: "ativa" | "em_revisao";
  author_nickname: string | null;
  author_avatar: string | null;
  report_count: number;
  reasons: Array<{ reason: MuralReason; count: number }> | null;
  last_reported_at: string | null;
}

export async function listReportedMessages(clinicId: string): Promise<ReportedMessage[]> {
  const { data, error } = await supabase.rpc("mural_reported_list", { p_clinic: clinicId });
  if (error) throw error;
  return (data ?? []) as ReportedMessage[];
}

export async function moderateMessage(clinicId: string, postId: string, action: ModerationAction): Promise<{ post_id: string; action: ModerationAction; status: string }> {
  const { data, error } = await supabase.rpc("mural_moderate", { p_clinic: clinicId, p_post: postId, p_action: action });
  if (error) throw error;
  return data as { post_id: string; action: ModerationAction; status: string };
}
