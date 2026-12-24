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

// Régua (C20)
export interface RulesDetail {
  rules_on: boolean; consent: boolean | null; opted_out_by_patient: boolean; week_count: number; channel: string;
  next: { step: string | null; label: string | null; due_on: string | null; edited: boolean; subject: string; body: string };
  replies: { at: string; answer: string }[];
  exams_to_analyze: { id: string; name: string; received_at: string }[];
}
export interface RuleStep { key: string; label: string; /** null = campo apagado na tela */ days: number | null; audience: "patient" | "staff"; subject: string; body: string; enabled: boolean }
export interface RulesConfig {
  enabled: boolean; activated_at: string | null; can_switch: boolean; email_enabled: boolean; whatsapp_connected: boolean; consented: number; patients: number; steps: RuleStep[];
}
export interface FollowupAlert { id: string; kind: string; patient_id: string; patient_name: string; at: string; item_id: string | null }

export const rulesDetail = (patientId: string) => rpc<RulesDetail>("followup_rules_detail", { p_patient: patientId });
export const sendNow = (patientId: string, subject: string | null, body: string | null) => rpc<{ channel: string }>("followup_send_now", { p_patient: patientId, p_subject: subject, p_body: body });
export const saveDraft = (patientId: string, step: string, subject: string, body: string) => rpc<void>("followup_save_draft", { p_patient: patientId, p_step: step, p_subject: subject, p_body: body });
export const registerConsent = (patientId: string, granted: boolean) => rpc<void>("followup_consent_register", { p_patient: patientId, p_granted: granted });
export const rulesConfig = (clinicId: string) => rpc<RulesConfig>("followup_config_get", { p_clinic: clinicId });
export const saveRulesConfig = (clinicId: string, enabled: boolean, steps: RuleStep[] | null) =>
  rpc<void>("followup_config_save", { p_clinic: clinicId, p_enabled: enabled, p_steps: steps });
export const alertsList = (clinicId: string) => rpc<FollowupAlert[]>("followup_alerts_list", { p_clinic: clinicId });
export const resolveAlert = (alertId: string) => rpc<void>("followup_alert_resolve", { p_alert: alertId });
export const examAnalyzed = (itemId: string) => rpc<void>("followup_exam_analyzed", { p_item: itemId });

// Resumo diário do profissional (C21)
export interface Digest { available: boolean; enabled?: boolean; send_email?: boolean; email_enabled?: boolean; counts?: (Record<string, number> & { total: number }) | null }
export const myDigest = (clinicId: string) => rpc<Digest>("followup_digest", { p_clinic: clinicId });
export const saveMyDigest = (clinicId: string, enabled: boolean, sendEmail: boolean) => rpc<void>("followup_digest_save", { p_clinic: clinicId, p_enabled: enabled, p_send_email: sendEmail });
