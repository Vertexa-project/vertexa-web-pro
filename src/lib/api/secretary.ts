// Secretária no Hoje (Quadro #2114 · E6): tudo por RPC SECURITY DEFINER (a recepção não lê as tabelas direto).
import { supabase } from "@/lib/supabase";
import { DEFAULT_RETURN_DAYS, normalizeQueue, type ExamItemStatus, type SecretaryQueue } from "@/lib/domain/secretary";

export async function fetchSecretaryQueue(clinicId: string, returnDays = DEFAULT_RETURN_DAYS): Promise<SecretaryQueue> {
  const { data, error } = await supabase.rpc("secretary_queue", { p_clinic: clinicId, p_return_days: returnDays });
  if (error) throw error;
  return normalizeQueue(data);
}

export interface PatientCandidate { id: string; full_name: string }

export async function findPatientCandidates(clinicId: string, query: string): Promise<PatientCandidate[]> {
  const { data, error } = await supabase.rpc("secretary_patient_candidates", { p_clinic: clinicId, p_query: query });
  if (error) throw error;
  return Array.isArray(data) ? (data as PatientCandidate[]) : [];
}

export interface CreateTaskInput { clinicId: string; title: string; patientId: string | null; dueOn: string | null; phrase: string | null }

export async function createSecretaryTask(i: CreateTaskInput): Promise<string> {
  const { data, error } = await supabase.rpc("create_secretary_task", {
    p_clinic: i.clinicId, p_title: i.title, p_patient: i.patientId, p_due_on: i.dueOn, p_phrase: i.phrase,
  });
  if (error) throw error;
  return data as string;
}

export async function completeSecretaryTask(id: string, done = true): Promise<void> {
  const { error } = await supabase.rpc("complete_secretary_task", { p_id: id, p_done: done });
  if (error) throw error;
}

export async function markReturnDone(patientId: string): Promise<void> {
  const { error } = await supabase.rpc("secretary_mark_return_done", { p_patient: patientId });
  if (error) throw error;
}

export async function setExamItemStatus(itemId: string, status: ExamItemStatus): Promise<{ total: number; delivered: number; pending: number; complete: boolean }> {
  const { data, error } = await supabase.rpc("set_exam_item_status", { p_item: itemId, p_status: status });
  if (error) throw error;
  return data as { total: number; delivered: number; pending: number; complete: boolean };
}

export async function createExamOrder(patientId: string, title: string, dueOn: string | null, items: string[]): Promise<string> {
  const { data, error } = await supabase.rpc("create_exam_order", { p_patient: patientId, p_title: title.trim() || null, p_due_on: dueOn, p_items: items });
  if (error) throw error;
  return data as string;
}

export async function deleteExamOrder(id: string): Promise<void> {
  const { error } = await supabase.rpc("delete_exam_order", { p_id: id });
  if (error) throw error;
}

export interface ExamOrderItemRow { id: string; name: string; status: ExamItemStatus; position: number; received_at: string | null }
export interface ExamOrderRow { id: string; title: string | null; due_on: string | null; created_at: string; items: ExamOrderItemRow[] }

/** Pedidos de exame do paciente (ficha). RLS: só quem tem acesso clínico ao paciente lê. */
export async function listPatientExamOrders(patientId: string): Promise<ExamOrderRow[]> {
  const { data, error } = await supabase
    .from("exam_orders")
    .select("id, title, due_on, created_at, items:exam_order_items ( id, name, status, position, received_at )")
    .eq("patient_id", patientId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as unknown as ExamOrderRow[]).map((o) => ({ ...o, items: [...(o.items ?? [])].sort((a, b) => a.position - b.position) }));
}
