// Cronograma individual (Quadro #2114 · E7): tudo por RPC SECURITY DEFINER (a recepção não lê as tabelas direto).
import { supabase } from "@/lib/supabase";
import { normalizeCareSchedule, normalizeTemplate, type CareScheduleView, type TemplateStep } from "@/lib/domain/careSchedule";

export async function fetchCareSchedule(patientId: string): Promise<CareScheduleView> {
  const { data, error } = await supabase.rpc("care_schedule_get", { p_patient: patientId });
  if (error) throw error;
  return normalizeCareSchedule(data);
}

/** Idempotente: se já há cronograma em andamento devolve o dele. `startDate` nulo = start_date do cadastro (ou hoje). */
export async function createCareSchedule(patientId: string, startDate: string | null = null): Promise<string> {
  const { data, error } = await supabase.rpc("create_care_schedule", { p_patient: patientId, p_start: startDate });
  if (error) throw error;
  return data as string;
}

export async function pauseCareSchedule(patientId: string): Promise<void> {
  const { error } = await supabase.rpc("pause_care_schedule", { p_patient: patientId });
  if (error) throw error;
}
/** Devolve quantos dias as datas foram deslocadas. */
export async function resumeCareSchedule(patientId: string): Promise<number> {
  const { data, error } = await supabase.rpc("resume_care_schedule", { p_patient: patientId });
  if (error) throw error;
  return Number(data ?? 0);
}
/** Devolve quantos marcos foram cancelados. */
export async function dischargeCareSchedule(patientId: string): Promise<number> {
  const { data, error } = await supabase.rpc("discharge_care_schedule", { p_patient: patientId });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function setCareMilestoneStatus(id: string, status: "done" | "skipped" | "planned"): Promise<void> {
  const { error } = await supabase.rpc("set_care_milestone_status", { p_id: id, p_status: status });
  if (error) throw error;
}
export async function rescheduleCareMilestone(id: string, dueOn: string): Promise<void> {
  const { error } = await supabase.rpc("reschedule_care_milestone", { p_id: id, p_due_on: dueOn });
  if (error) throw error;
}
/** Cria o pedido de exames do marco (itens digitados ou os do modelo) ou liga a um pedido do paciente. */
export async function careMilestoneExamOrder(id: string, items: string[] | null, orderId: string | null = null): Promise<string> {
  const { data, error } = await supabase.rpc("care_milestone_exam_order", { p_id: id, p_items: items, p_order: orderId });
  if (error) throw error;
  return data as string;
}

export async function fetchCareTemplate(clinicId: string): Promise<{ custom: boolean; steps: TemplateStep[] }> {
  const { data, error } = await supabase.rpc("care_template_get", { p_clinic: clinicId });
  if (error) throw error;
  return normalizeTemplate(data);
}
/** Lista vazia = volta ao modelo de fábrica. Cronogramas já criados não mudam. */
export async function saveCareTemplate(clinicId: string, steps: TemplateStep[]): Promise<void> {
  const { error } = await supabase.rpc("care_template_save", { p_clinic: clinicId, p_steps: steps });
  if (error) throw error;
}
