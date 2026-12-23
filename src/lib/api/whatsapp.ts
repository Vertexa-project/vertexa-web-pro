// WhatsApp (Quadro #2577): leitura e ações da caixa. Tudo por RPC SECURITY DEFINER (papel + plano no banco) ou pela função whatsapp-admin
// (fala com a Meta). Segredos nunca voltam ao navegador: só os 4 últimos caracteres.
import { supabase } from "@/lib/supabase";
import type { WaStage } from "@/lib/domain/whatsapp";

export class WaError extends Error {
  constructor(public code: string, message?: string) { super(message ?? code); this.name = "WaError"; }
}
const asError = (e: { message?: string; hint?: string | null; details?: string | null } | null): WaError => new WaError(e?.hint || e?.message || "erro", e?.message);

export interface WaAccess {
  can_attend: boolean;
  entitled: boolean;
  entitlement?: "plan" | "grant" | null;
  plan_code?: string | null;
  is_admin: boolean;
  connected: boolean;
  status: "disconnected" | "configured" | "connected" | "error";
}
export interface WaSetup {
  verify_token: string;
  phone_number_id: string | null;
  waba_id: string | null;
  display_phone: string | null;
  verified_name: string | null;
  quality: string | null;
  status: "disconnected" | "configured" | "connected" | "error";
  last_error: string | null;
  last_checked_at: string | null;
  app_secret_last4: string | null;
  token_last4: string | null;
  connected_at: string | null;
}
export interface WaLead {
  id: string;
  wa_id: string;
  display_name: string | null;
  stage: WaStage;
  lost_reason: string | null;
  assigned_professional_id: string | null;
  assigned_name: string | null;
  patient_id: string | null;
  patient_name: string | null;
  last_inbound_at: string | null;
  last_message_at: string | null;
  last_message_preview: string | null;
  unread_count: number;
  window_open: boolean;
  created_at: string;
}
export interface WaMessage {
  id: string;
  direction: "in" | "out";
  msg_type: string;
  body: string | null;
  media_state: "none" | "pending" | "stored" | "failed";
  media_mime: string | null;
  media_name: string | null;
  template_name: string | null;
  status: string;
  error: string | null;
  sent_by_name: string | null;
  occurred_at: string;
  /** 'celular' = escrita no app WhatsApp Business do celular da clínica (coexistência); 'vertexa' = enviada por aqui. */
  source?: "vertexa" | "celular";
}
export interface WaNote { id: string; body: string; author_name: string | null; created_at: string }
export interface WaAttendant { professional_id: string; full_name: string }
export interface WaTemplate { name: string; language: string; category: string | null; body: string; variables: { key: string; named: boolean; index: number }[] }
export interface WaPatientSuggestion { patient_id: string; full_name: string }
export interface WaLeadFilters { search?: string; stage?: WaStage | null; assigned?: "me" | "none" | string | null; limit?: number; offset?: number }

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw asError(error);
  return data as T;
}

export async function invokeWa<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("whatsapp-admin", { body });
  if (error) {
    let code = "function_error";
    let message: string | undefined;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      try {
        const p = (await ctx.json()) as { error?: string; message?: string };
        if (p?.error) code = String(p.error);
        message = p?.message;
      } catch { /* corpo não-JSON */ }
    }
    throw new WaError(code, message);
  }
  return data as T;
}

export const getWaAccess = (clinicId: string) => rpc<WaAccess>("wa_my_access", { p_clinic: clinicId });
export const getWaSetup = (clinicId: string) => rpc<WaSetup>("wa_get_setup", { p_clinic: clinicId });
export const saveWaConnection = (i: { clinicId: string; phoneNumberId: string; wabaId: string; appSecret: string; accessToken: string }) =>
  rpc<WaSetup>("wa_save_connection", { p_clinic: i.clinicId, p_phone_number_id: i.phoneNumberId, p_waba_id: i.wabaId, p_app_secret: i.appSecret, p_access_token: i.accessToken });
export const disconnectWa = (clinicId: string) => rpc<WaSetup>("wa_disconnect", { p_clinic: clinicId });
export const checkWaOnMeta = (clinicId: string) =>
  invokeWa<{ connected: boolean; display_phone?: string | null; verified_name?: string | null; quality?: string | null; error?: string }>({ action: "check", clinic_id: clinicId });

export interface WaEsConfig { enabled: boolean; app_id: string | null; config_id: string | null }
export interface WaEsResult { connected: boolean; display_phone: string | null; verified_name: string | null; coexistence: boolean }
/** Dados públicos do Embedded Signup (App ID e config_id); enabled=false enquanto o app não foi liberado na Meta. */
export const getWaEsConfig = (clinicId: string) => invokeWa<WaEsConfig>({ action: "es_config", clinic_id: clinicId });
export const completeWaEs = (i: { clinicId: string; code: string; wabaId: string; phoneNumberId: string | null }) =>
  invokeWa<WaEsResult>({ action: "es_complete", clinic_id: i.clinicId, code: i.code, waba_id: i.wabaId, phone_number_id: i.phoneNumberId });

export const listWaLeads = (clinicId: string, f: WaLeadFilters = {}) =>
  rpc<WaLead[]>("wa_list_leads", { p_clinic: clinicId, p_search: f.search?.trim() || null, p_stage: f.stage ?? null, p_assigned: f.assigned ?? null, p_limit: f.limit ?? 60, p_offset: f.offset ?? 0 });
export const getWaStageCounts = (clinicId: string) => rpc<Record<string, number>>("wa_stage_counts", { p_clinic: clinicId });
export const listWaMessages = (leadId: string, before: string | null = null, limit = 60) => rpc<WaMessage[]>("wa_get_messages", { p_lead: leadId, p_before: before, p_limit: limit });
export const markWaRead = (leadId: string) => rpc<void>("wa_mark_read", { p_lead: leadId });
export const listWaAttendants = (clinicId: string) => rpc<WaAttendant[]>("wa_attendants", { p_clinic: clinicId });
export const assignWaLead = (leadId: string, professionalId: string | null) => rpc<void>("wa_assign", { p_lead: leadId, p_professional: professionalId });
export const setWaStage = (leadId: string, stage: WaStage, reason?: string) => rpc<void>("wa_set_stage", { p_lead: leadId, p_stage: stage, p_reason: reason ?? null });
export const addWaNote = (leadId: string, body: string) => rpc<string>("wa_add_note", { p_lead: leadId, p_body: body });
export const listWaNotes = (leadId: string) => rpc<WaNote[]>("wa_list_notes", { p_lead: leadId });
export const suggestWaPatients = (leadId: string) => rpc<WaPatientSuggestion[]>("wa_suggest_patients", { p_lead: leadId });
export const linkWaPatient = (leadId: string, patientId: string | null) => rpc<void>("wa_link_patient", { p_lead: leadId, p_patient: patientId });

export const listWaTemplates = (clinicId: string) => invokeWa<{ templates: WaTemplate[] }>({ action: "templates", clinic_id: clinicId }).then((r) => r.templates);
export interface WaSendResult { parts: number; duplicate: boolean; results: { id: string; outcome: string; error?: string }[] }
/** requestId é a chave de idempotência: o MESMO id numa nova tentativa nunca dobra o envio. */
export const sendWaText = (i: { clinicId: string; leadId: string; requestId: string; text: string }) =>
  invokeWa<WaSendResult>({ action: "send", kind: "text", clinic_id: i.clinicId, lead_id: i.leadId, request_id: i.requestId, text: i.text });
export const sendWaTemplate = (i: { clinicId: string; leadId: string; requestId: string; name: string; language: string; values: Record<string, string> }) =>
  invokeWa<WaSendResult>({ action: "send", kind: "template", clinic_id: i.clinicId, lead_id: i.leadId, request_id: i.requestId, template: { name: i.name, language: i.language, values: i.values } });
export const retryWaMessage = (clinicId: string, messageId: string) => invokeWa<{ results: unknown[] }>({ action: "retry", clinic_id: clinicId, message_id: messageId });
export const flushWaOutbox = (clinicId: string) => invokeWa<{ results: unknown[] }>({ action: "flush", clinic_id: clinicId });
export const getWaMediaUrl = (messageId: string) => invokeWa<{ url: string; mime: string | null }>({ action: "media", message_id: messageId });
