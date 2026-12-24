import { supabase } from "@/lib/supabase";
import type { MsgConfig, MsgHistoryEntry, MsgItemInput, MsgSettings, QuickList, QuickResult } from "@/lib/domain/agendaMessages";

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const getMessageConfig = (clinicId: string) => rpc<MsgConfig>("ag_msg_get", { p_clinic: clinicId });
export const saveMessageConfig = (clinicId: string, items: MsgItemInput[]) => rpc<void>("ag_msg_save", { p_clinic: clinicId, p_items: items });
export const saveMessageSettings = (clinicId: string, s: MsgSettings) =>
  rpc<void>("ag_msg_settings_save", { p_clinic: clinicId, p_review_url: s.review_url, p_pix_key: s.pix_key, p_pix_holder: s.pix_holder });
export const getMessageHistory = (appointmentId: string) => rpc<MsgHistoryEntry[] | null>("ag_msg_history", { p_id: appointmentId }).then((r) => r ?? []);
export const listQuickMessages = (clinicId: string) => rpc<QuickList>("ag_quick_list", { p_clinic: clinicId });
export const saveQuickMessage = (clinicId: string, i: { id: string | null; title: string; body: string; active: boolean }) =>
  rpc<string>("ag_quick_save", { p_clinic: clinicId, p_id: i.id, p_title: i.title.trim(), p_body: i.body.trim(), p_active: i.active });
export const sendQuickMessage = (appointmentId: string, templateId: string, channels: Array<"app" | "email">) =>
  rpc<QuickResult>("ag_quick_send", { p_appointment: appointmentId, p_template: templateId, p_channels: channels });
