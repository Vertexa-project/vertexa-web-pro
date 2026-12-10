// Agenda completa (Quadro #2570 · E2): locais, lista de espera e histórico da situação. A autoridade (quem pode, conflito, aceite) é do servidor.
import type { AppointmentSituation } from "@/types/db";
import { daysText, PERIOD_LABEL, type Period } from "@/lib/domain/agendaOnline";

export interface AgendaLocation {
  id: string; name: string; address: string | null; is_telemedicine: boolean; online_booking: boolean; patient_notice: string | null; is_primary: boolean; is_active: boolean;
}
export interface LocationInput { id: string | null; name: string; address: string; telemedicine: boolean; online: boolean; notice: string; active: boolean }

export interface WaitlistEntry {
  id: string; patient_id: string; patient_name: string; service_id: string | null; service_name: string | null; unit_id: string | null; unit_name: string | null;
  preferred_days: number[]; preferred_period: Period; note: string | null; status: "aguardando" | "marcado"; appointment_id: string | null; created_at: string;
  duration_min: number | null; fits?: boolean;
}
export interface WaitlistInput { id: string | null; patientId: string | null; serviceId: string | null; unitId: string | null; days: number[]; period: Period; note: string }
export interface WaitlistPatient { id: string; name: string }
export interface SituationResult { id: string; situation: AppointmentSituation; changed: boolean; freed: boolean; waitlist: WaitlistEntry[] }
export interface SituationLogEntry { from: AppointmentSituation | null; to: AppointmentSituation; by_name: string | null; at: string; note: string | null }

/** "Qualquer dia, de manhã" / "Seg, Qua · Tarde". */
export function preferenceText(e: Pick<WaitlistEntry, "preferred_days" | "preferred_period">): string {
  const days = daysText(e.preferred_days);
  return e.preferred_period === "qualquer" ? days : `${days} · ${PERIOD_LABEL[e.preferred_period]}`;
}

/** Local de uma consulta: "Telemedicina" ou "Consultório (Rua…)". Sem local, "—". */
export function placeText(l: Pick<AgendaLocation, "name" | "address" | "is_telemedicine"> | null | undefined): string {
  if (!l) return "—";
  return l.is_telemedicine ? `${l.name} (online)` : l.address ? `${l.name} · ${l.address}` : l.name;
}
