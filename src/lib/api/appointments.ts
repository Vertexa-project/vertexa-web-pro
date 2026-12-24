import { supabase } from "@/lib/supabase";
import { addDaysSameTime } from "@/lib/domain/appointmentBooking";
import type { Appointment, AppointmentSituation, AppointmentType, AppointmentView, PaymentMethod, PaymentStatus } from "@/types/db";

// Linha de appointments com paciente/profissional embutidos (joins PostgREST) p/ resolver nomes.
interface RawAppointmentRow extends Appointment {
  patient: { profile: { full_name: string | null } | null } | null;
  professional: { profile: { full_name: string | null } | null } | null;
}

const SELECT_WITH_NAMES =
  "*, patient:patients ( profile:profiles ( full_name ) ), professional:professionals ( profile:profiles!professionals_profile_id_fkey ( full_name ) )";

function toView(row: RawAppointmentRow): AppointmentView {
  const { patient, professional, ...appt } = row;
  return {
    ...appt,
    patient_name: patient?.profile?.full_name ?? null,
    professional_name: professional?.profile?.full_name ?? null,
  };
}

/**
 * Compromissos de uma clínica numa janela [from, to) (ISO), ordenados por início.
 * Escopado por `clinic_id` (isolamento por clínica do profissional logado). A web só
 * usa esta tabela (agenda interna); o app paciente não a consome.
 */
export async function listAppointments(
  clinicId: string,
  fromISO: string,
  toISO: string,
): Promise<AppointmentView[]> {
  const { data, error } = await supabase
    .from("appointments")
    .select(SELECT_WITH_NAMES)
    .eq("clinic_id", clinicId)
    .gte("starts_at", fromISO)
    .lt("starts_at", toISO)
    .order("starts_at", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as unknown as RawAppointmentRow[]).map(toView);
}

export interface AppointmentInput {
  clinicId: string;
  title: string;
  startsAt: string; // ISO
  endsAt: string | null; // ISO | null
  patientId: string | null;
  professionalId: string | null;
  notes: string | null;
  type: AppointmentType;
  /** Situação inicial (só ao criar). Depois de criada, a situação muda pelos botões da consulta (ag_set_situation), com quem e quando registrados. */
  situation?: AppointmentSituation;
  /** Local da consulta (unidade da clínica). */
  unitId?: string | null;
  /** Serviço, valor e pagamento (Quadro #3428, C17). Ausente = não mexe: arrastar no calendário não apaga o que já estava. */
  serviceId?: string | null;
  priceCents?: number | null;
  paymentMethod?: PaymentMethod | null;
  paymentStatus?: PaymentStatus | null;
  /** Só ao criar: cria também a mesma consulta daqui a N dias. */
  repeatDays?: number[];
}

function toRow(input: AppointmentInput) {
  return {
    clinic_id: input.clinicId,
    title: input.title.trim(),
    starts_at: input.startsAt,
    ends_at: input.endsAt,
    patient_id: input.patientId,
    professional_id: input.professionalId,
    notes: input.notes?.trim() || null,
    type: input.type,
    unit_id: input.unitId ?? null,
    ...(input.serviceId !== undefined ? { service_id: input.serviceId } : {}),
    ...(input.priceCents !== undefined ? { price_cents: input.priceCents } : {}),
    ...(input.paymentMethod !== undefined ? { payment_method: input.paymentMethod } : {}),
    ...(input.paymentStatus !== undefined ? { payment_status: input.paymentStatus } : {}),
  };
}

/**
 * Campos que a equipe pode alterar num compromisso existente. Clínica e paciente
 * não mudam depois de criado (o banco só libera UPDATE nestas colunas).
 */
export function toUpdateRow(input: AppointmentInput) {
  const { clinic_id: _c, patient_id: _p, ...row } = toRow(input);
  return row;
}

/** Ao criar, vai a situação escolhida (o banco ajusta o status antigo em par). */
function toInsertRow(input: AppointmentInput) {
  return { ...toRow(input), situation: input.situation ?? "agendada" };
}

/** A consulta e as repetições, na mesma gravação: ou entram todas ou nenhuma. */
export function toInsertRows(input: AppointmentInput, newId: () => string = () => crypto.randomUUID()) {
  const first = toInsertRow(input);
  const days = [...new Set(input.repeatDays ?? [])].sort((a, b) => a - b);
  if (days.length === 0) return [first];
  const series_id = newId();
  const later = days.map((d) => ({
    ...first, series_id, starts_at: addDaysSameTime(input.startsAt, d), ends_at: input.endsAt ? addDaysSameTime(input.endsAt, d) : null, situation: "agendada" as const,
    // pago é só a primeira: as seguintes ainda serão cobradas
    ...(input.paymentStatus === "pago" ? { payment_status: "pendente" as const } : {}),
  }));
  return [{ ...first, series_id }, ...later];
}

export async function createAppointment(input: AppointmentInput): Promise<Appointment> {
  if (!input.clinicId) throw new Error("Sem clínica para vincular o compromisso.");
  if (!input.title.trim()) throw new Error("Dê um título ao compromisso.");
  const { data, error } = await supabase.from("appointments").insert(toInsertRows(input)).select("*").order("starts_at", { ascending: true });
  if (error) throw error;
  return (data as Appointment[])[0];
}

export async function updateAppointment(id: string, input: AppointmentInput): Promise<Appointment> {
  if (!input.title.trim()) throw new Error("Dê um título ao compromisso.");
  const { data, error } = await supabase
    .from("appointments")
    .update(toUpdateRow(input))
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data as Appointment;
}

export async function deleteAppointment(id: string): Promise<void> {
  const { error } = await supabase.from("appointments").delete().eq("id", id);
  if (error) throw error;
}
