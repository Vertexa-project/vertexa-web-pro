// Quadro #3428 C11: envio dos combinados em cascata. O banco guarda no app e decide o que pode; o WhatsApp sai pela
// função whatsapp-admin e o e-mail pela comm-email (que só envia com o envio ligado na clínica).
import { supabase } from "@/lib/supabase";
import { invokeFn } from "@/lib/api/clinical";
import { CHANNEL_NAME, noticeText, PATIENT_APP_LINK, WHATSAPP_TEMPLATE, type Channel, type ChannelFacts } from "../../../supabase/functions/_shared/comms/channels";

export interface Facts extends ChannelFacts { clinic_id: string; clinic_name: string }
export interface Delivery { id: string; ref_id: string; channel: Channel; status: "pending" | "sent" | "simulated" | "failed"; error: string | null; created_at: string }

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const getChannelFacts = (patientId: string) => rpc<Facts>("comm_channel_facts", { p_patient: patientId });

export async function listDeliveries(sendIds: string[]): Promise<Delivery[]> {
  const { data, error } = await supabase.from("communication_log").select("id,ref_id,channel,status,error,created_at").in("ref_id", sendIds).order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as Delivery[];
}

interface Sent { send_id: string; clinic_id: string; clinic_name: string; next: Channel | null; email_log_id: string | null }

/** Se a função não responder, o registro fica "Aguardando envio" na aba Comunicações, com "Enviar agora". */
const sendEmailLog = (logId: string) => invokeFn<{ status: string }>("comm-email", { log_id: logId }).catch(() => null);

async function sendWhatsapp(sent: Sent): Promise<string | null> {
  try {
    const lead = await rpc<{ lead_id: string; window_open: boolean }>("clinical_agreement_whatsapp_lead", { p_send: sent.send_id });
    const base = { action: "send", clinic_id: sent.clinic_id, lead_id: lead.lead_id, request_id: sent.send_id };
    await invokeFn("whatsapp-admin", lead.window_open
      ? { ...base, kind: "text", text: noticeText(sent.clinic_name).body }
      : { ...base, kind: "template", template: { ...WHATSAPP_TEMPLATE, values: { "1": sent.clinic_name, "2": PATIENT_APP_LINK } } });
    return null;
  } catch (e) {
    const code = (e as Error).message;
    return code === "WA_TEMPLATE_NOT_APPROVED"
      ? `Fora das 24 horas o WhatsApp exige o modelo "${WHATSAPP_TEMPLATE.name}" aprovado na Meta.`
      : "O WhatsApp não aceitou o envio.";
  }
}

/** Resolve quando os combinados estão salvos; `notice` termina depois, com o aviso por WhatsApp ou e-mail. */
export async function sendAgreementsByChannels(encounterId: string, text: string): Promise<{ notice: Promise<void> }> {
  const sent = await rpc<Sent>("clinical_send_agreements_channels", { p_encounter: encounterId, p_text: text });
  return { notice: sendNotice(sent) };
}

async function sendNotice(sent: Sent): Promise<void> {
  let emailLog = sent.email_log_id;
  if (sent.next === "whatsapp") {
    const reason = await sendWhatsapp(sent);
    const result = await rpc<{ email_log_id: string | null }>("clinical_agreement_whatsapp_result", { p_send: sent.send_id, p_reason: reason });
    emailLog = result.email_log_id;
  }
  if (emailLog) await sendEmailLog(emailLog);
}

const STATUS: Record<Delivery["status"], string> = { sent: "enviado", pending: "aguardando envio", simulated: "simulado, nada saiu", failed: "não foi" };

export function deliveryText(d: Delivery, hasApp: boolean | undefined): string {
  if (d.channel === "app") return hasApp === false ? "App: salvo; o paciente ainda não usa o app" : "App: enviado";
  return `${CHANNEL_NAME[d.channel]}: ${STATUS[d.status]}${d.error ? `. ${d.error}` : ""}`;
}
