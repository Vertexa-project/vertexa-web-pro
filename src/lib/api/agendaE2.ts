import { supabase } from "@/lib/supabase";
import type { TeleRoom } from "@/lib/domain/teleconsulta";
import type { AgendaLocation, LocationInput, SituationLogEntry, SituationResult, WaitlistEntry, WaitlistInput, WaitlistPatient } from "@/lib/domain/agendaE2";
import type { AppointmentSituation } from "@/types/db";

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const listLocations = (clinicId: string) => rpc<AgendaLocation[] | null>("ag_list_locations", { p_clinic: clinicId }).then((r) => r ?? []);
export const saveLocation = (clinicId: string, i: LocationInput) =>
  rpc<string>("ag_save_location", { p_clinic: clinicId, p_id: i.id, p_name: i.name.trim(), p_address: i.address.trim() || null, p_telemedicine: i.telemedicine, p_online: i.online, p_notice: i.notice.trim() || null, p_active: i.active });
export const setClinicNotice = (clinicId: string, text: string) => rpc<void>("ag_set_notice", { p_clinic: clinicId, p_text: text.trim() || null });

/** Muda a situação da consulta (quem e quando ficam no histórico). Cancelamento ou falta devolve a lista de espera daquele serviço e local. */
export const setSituation = (appointmentId: string, situation: AppointmentSituation, note?: string) =>
  rpc<SituationResult>("ag_set_situation", { p_id: appointmentId, p_situation: situation, p_note: note?.trim() || null });
export const appointmentHistory = (appointmentId: string) => rpc<SituationLogEntry[] | null>("ag_appointment_history", { p_id: appointmentId }).then((r) => r ?? []);

export const listWaitlist = (clinicId: string, status: "aguardando" | "marcado" | "todos" = "aguardando") => rpc<WaitlistEntry[] | null>("ag_waitlist_list", { p_clinic: clinicId, p_status: status }).then((r) => r ?? []);
export const searchWaitlistPatients = (clinicId: string, q: string) => rpc<WaitlistPatient[] | null>("ag_waitlist_patients", { p_clinic: clinicId, p_q: q }).then((r) => r ?? []);
export const saveWaitlist = (clinicId: string, i: WaitlistInput) =>
  rpc<string>("ag_waitlist_save", { p_clinic: clinicId, p_id: i.id, p_patient: i.patientId, p_service: i.serviceId, p_unit: i.unitId, p_days: i.days, p_period: i.period, p_note: i.note.trim() || null });
export const deleteWaitlist = (id: string) => rpc<void>("ag_waitlist_delete", { p_id: id });
export const scheduleFromWaitlist = (i: { id: string; professionalId: string; startsAt: string; endsAt: string | null; notes: string | null }) =>
  rpc<string>("ag_waitlist_schedule", { p_id: i.id, p_professional: i.professionalId, p_starts_at: i.startsAt, p_ends_at: i.endsAt, p_notes: i.notes });

/** Sala de teleconsulta da consulta. `create: false` só lê (null se ainda não existe); `true` gera a sala quando falta (mesma sala nas próximas vezes). */
export const getTeleRoom = (appointmentId: string, create: boolean) => rpc<TeleRoom | null>("ag_tele_room", { p_id: appointmentId, p_create: create });
/** Ids das consultas do período que têm sala (para a marca "Teleconsulta" na agenda); não traz o nome da sala. */
export const listTeleIds = (clinicId: string, fromISO: string, toISO: string) => rpc<string[] | null>("ag_tele_list", { p_clinic: clinicId, p_from: fromISO, p_to: toISO }).then((r) => r ?? []);
