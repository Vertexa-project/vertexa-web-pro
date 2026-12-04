// Medicamentos (Quadro #2055 · E6): leitura numa chamada (med_overview) e escrita SÓ por RPC. O banco decide quem pode (disciplina) e recusa o resto.
import { supabase } from "@/lib/supabase";
import type { MedInterval, MedOverview, MedPlace, ReconcileAction, StatementSource, MedKind } from "@/lib/domain/treatment";

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const getMedOverview = (patientId: string) => rpc<MedOverview>("med_overview", { p_patient: patientId });

export interface StatementInput {
  patientId: string; name: string; kind: MedKind; dose: number | null; unit: string | null; route: string | null; frequency: string | null;
  validFrom: string | null; validTo: string | null; source: Exclude<StatementSource, "patient">; note: string;
}
export const addStatement = (i: StatementInput) =>
  rpc<string>("med_add_statement", { p_patient: i.patientId, p_name: i.name, p_kind: i.kind, p_dose: i.dose, p_unit: i.unit, p_route: i.route, p_frequency: i.frequency,
    p_valid_from: i.validFrom, p_valid_to: i.validTo, p_source: i.source, p_note: i.note || null });

export const reconcile = (i: { statementId: string; action: ReconcileAction; fields: Record<string, unknown> | null; note: string }) =>
  rpc<{ item_id: string; version_id: string | null; version?: number; cancelled?: number }>("med_reconcile", { p_statement: i.statementId, p_action: i.action, p_fields: i.fields, p_note: i.note || null });

export const suspendItem = (i: { itemId: string; reason: string; end: boolean }) => rpc<number>("med_suspend", { p_item: i.itemId, p_reason: i.reason, p_end: i.end });

export interface ScheduleInput { itemId: string; kind: MedInterval; n: number; firstOn: string; place: MedPlace; patientNotice: number; proNotice: number }
export const saveSchedule = (i: ScheduleInput) =>
  rpc<string>("med_save_schedule", { p_item: i.itemId, p_kind: i.kind, p_n: i.n, p_first_on: i.firstOn, p_place: i.place, p_patient_notice: i.patientNotice, p_pro_notice: i.proNotice });
export interface SchedulePreview { kept: number; cancelled_dates: string[]; new_dates: string[] }
export const previewScheduleChange = (i: { itemId: string; kind: MedInterval; n: number; nextOn: string }) =>
  rpc<SchedulePreview>("med_preview_schedule_change", { p_item: i.itemId, p_kind: i.kind, p_n: i.n, p_next_on: i.nextOn });
export const changeSchedule = (i: ScheduleInput) =>
  rpc<{ cancelled: number; created: number }>("med_change_schedule", { p_item: i.itemId, p_kind: i.kind, p_n: i.n, p_next_on: i.firstOn, p_place: i.place, p_patient_notice: i.patientNotice, p_pro_notice: i.proNotice, p_confirm: true });

export const rescheduleApp = (i: { appId: string; newOn: string; reason: string; recalcFollowing: boolean }) =>
  rpc<string>("med_reschedule_application", { p_app: i.appId, p_new_on: i.newOn, p_reason: i.reason || null, p_recalc_following: i.recalcFollowing });
export const cancelApp = (i: { appId: string; reason: string }) => rpc<void>("med_cancel_application", { p_app: i.appId, p_reason: i.reason });

export interface ConfirmInput {
  appId: string; doneOn: string; dose: number; unit: string; place: MedPlace; performedBy: string; note: string;
  stock: { item_id: string; unit_id: string; lot_id: string; qty: number; authorized: true } | null;
}
export const confirmApp = (i: ConfirmInput) =>
  rpc<{ application_id: string; movement_ids: string[] }>("med_confirm_application", { p_app: i.appId, p_done_on: i.doneOn, p_dose: i.dose, p_unit: i.unit, p_place: i.place,
    p_performed_by: i.performedBy || null, p_note: i.note || null, p_stock: i.stock });
export const registerDelivery = (i: { itemId: string; deliveredOn: string; quantity: number; note: string; stock: { item_id: string; unit_id: string } | null }) =>
  rpc<string>("med_register_delivery", { p_item: i.itemId, p_delivered_on: i.deliveredOn, p_quantity: i.quantity, p_note: i.note || null, p_stock_item: i.stock?.item_id ?? null, p_stock_unit: i.stock?.unit_id ?? null });
export const deleteDelivery = (deliveryId: string) => rpc<void>("med_delete_delivery", { p_delivery: deliveryId });
export const dismissReport = (i: { appId: string; note: string }) => rpc<void>("med_dismiss_report", { p_app: i.appId, p_note: i.note || null });

export const linkExam = (i: { appId: string; examItemId: string }) => rpc<void>("med_link_exam", { p_app: i.appId, p_exam_item: i.examItemId });
export const unlinkExam = (i: { appId: string; examItemId: string }) => rpc<void>("med_unlink_exam", { p_app: i.appId, p_exam_item: i.examItemId });
export const completeReview = (reminderId: string) => rpc<void>("med_complete_review", { p_reminder: reminderId });
export const dispatchReminders = (clinicId: string) => rpc<{ sent: number; failed: number; expired: number }>("med_dispatch_reminders", { p_clinic: clinicId });

export interface StockOption { item_id: string; item_name: string; unit_id: string; unit_name: string; qty_on_hand: number }
export interface StockLot { lot_id: string; lot_code: string; expiry_date: string | null; qty_on_hand: number; expired: boolean }
export async function listStockOptions(patientId: string): Promise<StockOption[]> {
  const rows = await rpc<Array<Record<string, unknown>>>("med_stock_options", { p_patient: patientId });
  return (rows ?? []).map((r) => ({ ...(r as unknown as StockOption), qty_on_hand: Number(r.qty_on_hand) }));
}
export async function listStockLots(i: { patientId: string; itemId: string; unitId: string }): Promise<StockLot[]> {
  const rows = await rpc<Array<Record<string, unknown>>>("med_stock_lots", { p_patient: i.patientId, p_item: i.itemId, p_unit: i.unitId });
  return (rows ?? []).map((r) => ({ ...(r as unknown as StockLot), qty_on_hand: Number(r.qty_on_hand) }));
}

/** Pedidos de exame ainda pendentes do paciente (para vincular à aplicação). Leitura direta; a RLS limita a quem tem acesso clínico. */
export async function listPendingExams(patientId: string): Promise<Array<{ id: string; name: string }>> {
  const { data, error } = await supabase.from("exam_order_items").select("id, name").eq("patient_id", patientId).eq("status", "pending").order("name");
  if (error) throw error;
  return (data ?? []) as Array<{ id: string; name: string }>;
}

// Chave do lembrete de aplicação na clínica (A3, mantida): liga o aviso ao paciente e o "Informar que apliquei" no app.
export async function getMedSettings(clinicId: string): Promise<boolean> {
  const r = await rpc<{ patient_reminder_enabled: boolean }>("med_get_settings", { p_clinic: clinicId });
  return Boolean(r?.patient_reminder_enabled);
}
export const setMedSettings = (clinicId: string, enabled: boolean) => rpc<void>("med_set_settings", { p_clinic: clinicId, p_enabled: enabled });
