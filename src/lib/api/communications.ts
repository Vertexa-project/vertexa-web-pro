// Comunicação integrada (Quadro #2114 · E8): lembretes por app e e-mail numa caixa só. Tudo por RPC SECURITY DEFINER;
// o e-mail sai (ou é SIMULADO) pela Edge Function comm-email, nunca direto do navegador.
import { supabase } from "@/lib/supabase";
import {
  normalizeContact, normalizeEmailMode, normalizeTimeline, summarizeSend,
  type CommChannel, type CommSource, type EmailMode, type PatientContact, type SendResultRaw, type SendSummary, type TimelineItem,
} from "@/lib/domain/communication";

export interface CommSettings {
  clinic_name: string;
  email_enabled: boolean;
  from_name: string | null;
  from_address: string | null;
  reply_to: string | null;
  template: string;
  custom_template: boolean;
  clinical: boolean;
}

export async function fetchCommSettings(clinicId: string): Promise<CommSettings> {
  const { data, error } = await supabase.rpc("comm_settings_get", { p_clinic: clinicId });
  if (error) throw error;
  return data as CommSettings;
}

export interface SaveCommSettingsInput { clinicId: string; enabled: boolean; fromName: string; fromAddress: string; replyTo: string; template: string }
export async function saveCommSettings(i: SaveCommSettingsInput): Promise<void> {
  const { error } = await supabase.rpc("comm_settings_save", {
    p_clinic: i.clinicId, p_enabled: i.enabled, p_from_name: i.fromName, p_from_address: i.fromAddress, p_reply_to: i.replyTo, p_template: i.template,
  });
  if (error) throw error;
}

export async function fetchPatientContact(patientId: string): Promise<PatientContact> {
  const { data, error } = await supabase.rpc("patient_comm_contact", { p_patient: patientId });
  if (error) throw error;
  return normalizeContact(data);
}

export async function setPatientAcceptsEmail(patientId: string, value: boolean): Promise<void> {
  const { error } = await supabase.rpc("set_patient_accepts_email", { p_patient: patientId, p_value: value });
  if (error) throw error;
}

export async function fetchCommTimeline(patientId: string, limit = 100): Promise<TimelineItem[]> {
  const { data, error } = await supabase.rpc("comm_timeline", { p_patient: patientId, p_limit: limit });
  if (error) throw error;
  return normalizeTimeline(data);
}

/** Modo do e-mail (real ou em teste). Falha ao consultar = trata como em teste (nunca promete envio). */
export async function fetchEmailMode(clinicId: string): Promise<EmailMode> {
  const { data, error } = await supabase.functions.invoke("comm-email", { body: { action: "status", clinic_id: clinicId } });
  if (error) return { mode: "simulated", reason: "no_key" };
  return normalizeEmailMode(data);
}

type EmailOutcome = { status: "sent" | "simulated" | "failed" | "unknown" };

/** Pede à função para enviar/simular o e-mail já registrado. Reenvio de "falhou" usa a mesma chamada. */
export async function dispatchEmail(logId: string): Promise<EmailOutcome> {
  const { data, error } = await supabase.functions.invoke("comm-email", { body: { log_id: logId } });
  if (error) return { status: "failed" };
  const st = (data as { status?: string } | null)?.status;
  return { status: st === "sent" || st === "simulated" || st === "failed" ? st : "unknown" };
}

export interface SendCommInput {
  patientId: string;
  channels: CommChannel[];
  body: string;
  subject: string | null;
  source: CommSource;
  refId?: string | null;
  /** AAAA-MM-DD usada no modelo da Recepção ({data}). */
  dateIso?: string | null;
}

/** Registra (app na hora, e-mail pendente) e despacha o e-mail. Devolve as frases da confirmação. */
export async function sendCommunication(i: SendCommInput): Promise<SendSummary> {
  const { data, error } = await supabase.rpc("comm_send", {
    p_patient: i.patientId, p_channels: i.channels, p_body: i.body, p_subject: i.subject, p_source: i.source, p_ref: i.refId ?? null, p_date: i.dateIso ?? null,
  });
  if (error) throw error;
  const raw = data as SendResultRaw;
  const pending = raw.email?.status === "pending" ? raw.email.log_id : undefined;
  const outcome = pending ? await dispatchEmail(pending) : null;
  return summarizeSend(raw, outcome);
}
