import { supabase } from "@/lib/supabase";
import type { CalendarExtras } from "@/lib/domain/agendaExtras";
import type { BlockKind } from "@/lib/domain/agendaOnline";
import { phoneText, type QuickPatient } from "@/lib/domain/quickPatient";

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export interface QuickPatientResult { created: boolean; id: string | null; duplicates: { id: string | null; name: string | null }[] }
export interface FoundPatient { id: string; name: string; phone: string | null }

export const quickPatient = (i: { clinicId: string; patient: QuickPatient; professionalId: string | null; allowDuplicate: boolean }) =>
  rpc<QuickPatientResult>("ag_quick_patient", {
    p_clinic: i.clinicId, p_name: i.patient.name.trim(), p_phone: phoneText(i.patient.phone), p_email: i.patient.email.trim() || null,
    p_birth_date: i.patient.birthDate || null, p_cpf: i.patient.cpf.trim() || null, p_postal_code: i.patient.postalCode.trim() || null,
    p_address: i.patient.address.trim() || null, p_professional: i.professionalId, p_allow_duplicate: i.allowDuplicate,
  });
export const searchAgendaPatients = (clinicId: string, query: string) =>
  rpc<FoundPatient[] | null>("ag_search_patients", { p_clinic: clinicId, p_query: query }).then((r) => r ?? []);
export const getCalendarExtras = (clinicId: string, fromISO: string, toISO: string) =>
  rpc<CalendarExtras>("ag_calendar_extras", { p_clinic: clinicId, p_from: fromISO, p_to: toISO });
export const addBlockSeries = (i: { clinicId: string; professionalId: string | null; periods: { starts_at: string; ends_at: string }[]; kind: BlockKind; note: string | null }) =>
  rpc<{ created: number; conflicts: number }>("ag_add_block_series", { p_clinic: i.clinicId, p_professional: i.professionalId, p_periods: i.periods, p_kind: i.kind, p_note: i.note });
export const removeBlockSeries = (id: string) => rpc<number>("ag_remove_block_series", { p_id: id });
export const saveReminder = (i: { clinicId: string; id: string | null; title: string; startsAt: string; patientId: string | null; professionalId: string | null }) =>
  rpc<string>("ag_save_reminder", { p_clinic: i.clinicId, p_id: i.id, p_title: i.title.trim(), p_starts_at: i.startsAt, p_patient: i.patientId, p_professional: i.professionalId });
export const completeReminder = (id: string) => rpc<void>("complete_secretary_task", { p_id: id, p_done: true });
export const deleteReminder = (id: string) => rpc<void>("ag_delete_reminder", { p_id: id });
