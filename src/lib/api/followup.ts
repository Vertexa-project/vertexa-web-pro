// Acompanhamento de pacientes (Quadro #3428): só RPCs; permissão, limite e janela são do servidor.
import { supabase } from "@/lib/supabase";

export interface FollowupRow {
  patient_id: string; name: string; situation: string; last_visit_on: string | null; return_on: string | null; next_appt_at: string | null;
  exam_total: number; exam_received: number; paused: boolean; paused_reason: string | null; channel: string; consent: boolean | null;
  imported_no_login: boolean; next_step: string | null; next_on: string | null; sent_count: number; last_sent_at: string | null;
}
export interface FollowupList {
  today: string; clinical: boolean; can_configure: boolean; rules_on: boolean; total: number; counts: Record<string, number>; items: FollowupRow[];
}
export interface FollowupFilters { situation?: string; search?: string; last_visit?: string; next_step?: string; sent?: string; channel?: string }
export interface FollowupDetailData {
  patient: { patient_id: string; full_name: string; situation: string; last_visit_on: string | null; return_on: string | null; next_appt_at: string | null;
    exam_total: number; exam_received: number; paused_reason: string | null; closed: boolean; channel: string; imported_no_login: boolean };
  history: { id: string; at: string; channel: string; status: string; subject: string; body: string | null }[];
  clinical: boolean;
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const followupList = (clinicId: string, filters: FollowupFilters, limit: number, offset: number) =>
  rpc<FollowupList>("followup_list", { p_clinic: clinicId, p_filters: filters, p_limit: limit, p_offset: offset });
export const followupDetail = (patientId: string) => rpc<FollowupDetailData>("followup_detail", { p_patient: patientId });
export const followupAction = (patientId: string, action: "pause" | "resume" | "close" | "reopen") =>
  rpc<void>("followup_action", { p_patient: patientId, p_action: action });
