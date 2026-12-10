import { supabase } from "@/lib/supabase";
import type { AgendaBlock, AgendaBand, AgendaRequest, AgendaService, AgendaSettings, AgendaAccess, AgendaPro } from "@/lib/domain/agendaOnline";
import type { AppointmentView } from "@/types/db";

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

/** Acesso à agenda + se a pessoa vê os relatórios (E6). Se a checagem dos relatórios falhar, só some a aba — a agenda segue. */
export const getAgendaAccess = async (clinicId: string): Promise<AgendaAccess> => {
  const [access, report] = await Promise.all([
    rpc<AgendaAccess>("ag_my_access", { p_clinic: clinicId }),
    rpc<{ can_view?: boolean }>("ag_report_access", { p_clinic: clinicId }).catch(() => null),
  ]);
  return { ...access, can_report: report?.can_view === true };
};
export const getAgendaSettings = (clinicId: string) => rpc<AgendaSettings>("ag_get_settings", { p_clinic: clinicId });
export const setAgendaSettings = (clinicId: string, s: AgendaSettings) =>
  rpc<void>("ag_set_settings", { p_clinic: clinicId, p_enabled: s.self_booking_enabled, p_confirm_mode: s.confirm_mode, p_min_notice_hours: s.min_notice_hours, p_max_window_days: s.max_window_days,
    p_cancel_notice_hours: s.cancel_notice_hours, p_reminder_enabled: s.reminder_enabled, p_reminder_hours: s.reminder_hours, p_slot_step_min: s.slot_step_min });
export const listAgendaServices = (clinicId: string) => rpc<AgendaService[]>("ag_list_services", { p_clinic: clinicId });
export const saveAgendaService = (i: { serviceId: string; durationMin: number; online: boolean; professionalIds: string[] }) =>
  rpc<void>("ag_save_service", { p_service: i.serviceId, p_duration_min: i.durationMin, p_online: i.online, p_professionals: i.professionalIds });
export const listAgendaPros = (clinicId: string) => rpc<AgendaPro[]>("ag_list_professionals", { p_clinic: clinicId });
export const getAvailability = (professionalId: string) => rpc<{ bands: AgendaBand[]; blocks: AgendaBlock[] }>("ag_get_availability", { p_professional: professionalId });
export const saveBands = (professionalId: string, bands: AgendaBand[]) =>
  rpc<number>("ag_save_bands", { p_professional: professionalId, p_bands: bands.map((b) => ({ weekday: b.weekday, start_time: b.start_time, end_time: b.end_time, unit_id: b.unit_id ?? null })) });
export const addBlock = (i: { clinicId: string; professionalId: string | null; startsAt: string; endsAt: string; kind: string; note: string | null }) =>
  rpc<{ id: string; conflicts: number }>("ag_add_block", { p_clinic: i.clinicId, p_professional: i.professionalId, p_starts_at: i.startsAt, p_ends_at: i.endsAt, p_kind: i.kind, p_note: i.note });
export const removeBlock = (id: string) => rpc<void>("ag_remove_block", { p_id: id });
export const listAgendaRequests = (clinicId: string, status: string | null = "aberto") => rpc<AgendaRequest[]>("ag_requests_list", { p_clinic: clinicId, p_status: status });
export const scheduleRequest = (i: { requestId: string; professionalId: string; startsAt: string; endsAt: string | null; serviceId: string | null; notes: string | null }) =>
  rpc<string>("ag_request_schedule", { p_request: i.requestId, p_professional: i.professionalId, p_starts_at: i.startsAt, p_ends_at: i.endsAt, p_service: i.serviceId, p_notes: i.notes });
export const refuseRequest = (requestId: string, reason: string) => rpc<void>("ag_request_refuse", { p_request: requestId, p_reason: reason });
export const dispatchAgendaReminders = (clinicId: string) => rpc<{ sent: number; failed: number; expired: number }>("ag_dispatch_reminders", { p_clinic: clinicId });
/** Agenda da equipe com nomes (Recepção e Gestor não leem pacientes direto). */
export const listAgendaViaRpc = (clinicId: string, fromISO: string, toISO: string) => rpc<AppointmentView[] | null>("ag_agenda_list", { p_clinic: clinicId, p_from: fromISO, p_to: toISO }).then((r) => r ?? []);
