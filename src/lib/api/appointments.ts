import { supabase } from "@/lib/supabase";
import { addDaysSameTime } from "@/lib/domain/appointmentBooking";
import type { Appointment, AppointmentSituation, AppointmentType, AppointmentView, PaymentMethod, PaymentStatus } from "@/types/db";

// Linha de appointments com paciente/profissional embutidos (joins PostgREST) p/ resolver nomes.
interface RawAppointmentRow extends Appointment {
  patient: { profile: { full_name: string | null } | null } | null;
  professional: { profile: { full_name: string | null } | null } | null;
}

// Quadro #3428 (C23): valor e pagamento não se leem pela tabela (outro profissional não pode vê-los); vêm de ag_appointment_money.
// Coluna nova em appointments entra aqui e precisa de `grant select (coluna)` na migração.
export const APPOINTMENT_COLUMNS =
  "id, clinic_id, patient_id, professional_id, title, starts_at, ends_at, notes, created_at, type, status, origin, service_id, unit_id, room_id, timezone, patient_confirmed_at, canceled_at, canceled_by, situation, situation_at, situation_by, notice_accepted_at, notice_accepted_text, series_id";

const SELECT_WITH_NAMES =
  `${APPOINTMENT_COLUMNS}, patient:patients ( profile:profiles ( full_name ) ), professional:professionals ( profile:profiles!professionals_profile_id_fkey ( full_name ) )`;

type Money = Pick<Appointment, "id" | "price_cents" | "payment_method" | "payment_status">;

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
  const [rows, money] = await Promise.all([
    supabase
      .from("appointments")
      .select(SELECT_WITH_NAMES)
      .eq("clinic_id", clinicId)
      .gte("starts_at", fromISO)
      .lt("starts_at", toISO)
      .order("starts_at", { ascending: true }),
    supabase.rpc("ag_appointment_money", { p_clinic: clinicId, p_from: fromISO, p_to: toISO }),
  ]);
  if (rows.error) throw rows.error;
  if (money.error) throw money.error;
  return withMoney(((rows.data ?? []) as unknown as RawAppointmentRow[]).map(toView), (money.data ?? []) as Money[]);
}

/** Junta valor e pagamento; a consulta que não veio na lista é de quem este perfil não pode ver o dinheiro. */
export function withMoney(views: AppointmentView[], money: Money[]): AppointmentView[] {
  const byId = new Map(money.map((m) => [m.id, m]));
  return views.map((v) => {
    const m = byId.get(v.id);
    return m ? { ...v, ...m } : { ...v, money_hidden: true };
  });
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
  /** Sala do local (C23). Ausente = não mexe. */
  roomId?: string | null;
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
    ...(input.roomId !== undefined ? { room_id: input.roomId } : {}),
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
  const { data, error } = await supabase.from("appointments").insert(toInsertRows(input)).select(APPOINTMENT_COLUMNS).order("starts_at", { ascending: true });
  if (error) throw error;
  return (data as unknown as Appointment[])[0];
}

export async function updateAppointment(id: string, input: AppointmentInput): Promise<Appointment> {
  if (!input.title.trim()) throw new Error("Dê um título ao compromisso.");
  const { data, error } = await supabase
    .from("appointments")
    .update(toUpdateRow(input))
    .eq("id", id)
    .select(APPOINTMENT_COLUMNS)
    .single();
  if (error) throw error;
  return data as unknown as Appointment;
}

export const DELETE_DENIED = "Seu perfil não exclui este compromisso. Para desmarcar, mude a situação para cancelada, ou peça a exclusão ao administrador.";
export async function deleteAppointment(id: string): Promise<void> {
  // sem permissão o banco não dá erro: só não apaga nada. Sem conferir, a tela fechava como se tivesse excluído.
  const { data, error } = await supabase.from("appointments").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error(DELETE_DENIED);
}
