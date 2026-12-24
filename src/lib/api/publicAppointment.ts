// Consulta pelo link da mensagem, sem login (Quadro #3428, C18). O código do link é a credencial; quem decide o que pode é o servidor.
import { supabase } from "@/lib/supabase";
import type { PublicSlot } from "@/lib/domain/publicBooking";

export interface PublicAppointment {
  available: boolean;
  clinic_name?: string; starts_at?: string; timezone?: string; state?: "aberta" | "passada" | "cancelada";
  professional_name?: string | null; unit_name?: string | null; unit_address?: string | null; video_url?: string | null;
  confirmed?: boolean; can_confirm?: boolean; can_reschedule?: boolean; can_request?: boolean; requested?: boolean; max_window_days?: number;
  payment?: { amount_cents: number; pix_key: string; pix_holder: string | null } | null;
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const getAppointmentByLink = (token: string) => rpc<PublicAppointment>("pc_get", { p_token: token });
export const getLinkSlots = (token: string, from: string, to: string) => rpc<PublicSlot[] | null>("pc_slots", { p_token: token, p_from: from, p_to: to }).then((r) => r ?? []);
export const confirmByLink = (token: string) => rpc<void>("pc_confirm", { p_token: token });
export const rescheduleByLink = (token: string, startsAt: string) => rpc<{ starts_at: string; confirmed: boolean }>("pc_reschedule", { p_token: token, p_starts_at: startsAt });
export const requestRescheduleByLink = (token: string) => rpc<void>("pc_request_reschedule", { p_token: token });

export function linkErrorText(err: unknown): string {
  const msg = (err as { message?: string } | null)?.message ?? "";
  if (msg.includes("SLOT_UNAVAILABLE")) return "Esse horário acabou de ser ocupado. Escolha outro.";
  if (msg.includes("RESCHEDULE_OFF")) return "Não dá mais para remarcar por aqui. Fale com a clínica.";
  if (msg.includes("APPOINTMENT_CLOSED")) return "Essa consulta já passou ou foi cancelada.";
  if (msg.includes("TOO_MANY_REQUESTS")) return "Você já tem pedidos em aberto. A clínica vai responder.";
  if (msg.includes("LINK_NOT_FOUND")) return "Este link não vale mais. Fale com a clínica.";
  return "Não deu certo agora. Tente de novo em instantes.";
}

/** "terça-feira, 15 de dezembro, às 09:30" no fuso da consulta. */
export function appointmentWhen(iso: string, timezone?: string): string {
  const f = (tz: string) => {
    const d = new Date(iso);
    const day = new Intl.DateTimeFormat("pt-BR", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(d);
    return `${day}, às ${new Intl.DateTimeFormat("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(d)}`;
  };
  try { return f(timezone || "America/Sao_Paulo"); } catch { return f("America/Sao_Paulo"); }
}
