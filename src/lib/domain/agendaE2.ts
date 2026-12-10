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

// Horário no fuso do computador, o mesmo da Agenda (D192: a Dra. atende em Rio Preto e em Manaus).
const pad2 = (n: number) => String(n).padStart(2, "0");
/** ISO → "yyyy-mm-ddThh:mm" para campo datetime-local, no fuso de quem usa. */
export function isoToBrowserLocal(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
/** "yyyy-mm-ddThh:mm" digitado no fuso de quem usa → ISO. */
export function browserLocalToISO(v: string): string {
  return new Date(v).toISOString();
}
/** "qui., 11/12 às 11:00" no fuso de quem usa. */
export function whenLocal(iso: string): string {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }).format(d);
  const hm = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${day} às ${hm}`;
}
