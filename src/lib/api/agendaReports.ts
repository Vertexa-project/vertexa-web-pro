import { supabase } from "@/lib/supabase";
import type { ReportFilters, ReportList, ReportSummary } from "@/lib/domain/agendaReports";

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
const args = (clinicId: string, f: ReportFilters) => ({ p_clinic: clinicId, p_from: f.from || null, p_to: f.to || null, p_unit: f.unitId, p_professional: f.professionalId });

/** Uma chamada agregada: totais, taxas, ganhos e quebras por local, serviço e dia. O servidor decide quem vê e se há valores. */
export const getAgendaReport = (clinicId: string, f: ReportFilters) => rpc<ReportSummary>("ag_report_summary", args(clinicId, f));
/** Lista de consultas do período (só nome do paciente, data, local, serviço, situação e valor) — buscada só ao exportar. */
/** Valor do filtro para consulta sem profissional ou sem local. */
export const REPORT_NONE = "00000000-0000-0000-0000-000000000000";
/** Quem entra no filtro: quem atende hoje e quem já saiu mas tem consulta no histórico. */
export interface ReportProfessional { id: string; name: string; active: boolean }
export const getReportProfessionals = (p_clinic: string) => rpc<ReportProfessional[]>("ag_report_professionals", { p_clinic });
export const getAgendaReportList = (clinicId: string, f: ReportFilters) => rpc<ReportList>("ag_report_list", args(clinicId, f));

// ───────────── Ferramentas do administrador (Quadro #3428 · C22)
export interface ReportTools { is_admin: boolean; monthly?: { available: boolean; enabled: boolean; email: string | null; clinic_email_enabled: boolean } }
export interface ServiceInfo { id: string; name: string; active: boolean; appointments: number }
export interface ServiceMerge { id: string; from_name: string; to_name: string; appointments: number; created_at: string; undone_at: string | null }
export interface MergePreview { appointments: number; upcoming: number; requests: number; from_name: string; to_name: string; changes_return: boolean }
export interface HistoryImport { id: string; filename: string; appointments: number; patients: number; created_at: string; undone_at: string | null }
export interface HistoryResult {
  counts: { novo: number; repetido: number; problema: number; new_patients: number };
  rows: Array<{ line: number; status: "novo" | "repetido" | "problema"; reason: string | null; warnings: string[]; new_patient: boolean }>;
  imported?: number; patients_created?: number;
}

export const getReportTools = (p_clinic: string) => rpc<ReportTools>("ag_report_tools", { p_clinic });
export const saveReportMail = (p_clinic: string, p_enabled: boolean) => rpc<null>("ag_report_mail_save", { p_clinic, p_enabled });
export const getServiceTools = (p_clinic: string) => rpc<{ services: ServiceInfo[]; merges: ServiceMerge[] }>("ag_service_tools", { p_clinic });
export const previewMerge = (p_clinic: string, p_from: string, p_to: string) => rpc<MergePreview>("ag_service_merge", { p_clinic, p_from, p_to, p_apply: false });
export const applyMerge = (p_clinic: string, p_from: string, p_to: string) => rpc<{ appointments: number }>("ag_service_merge", { p_clinic, p_from, p_to, p_apply: true });
export const undoMerge = (p_clinic: string, p_merge: string) => rpc<{ restored: number; kept: number }>("ag_service_merge_undo", { p_clinic, p_merge });
export const getHistoryImports = (p_clinic: string) => rpc<HistoryImport[]>("ag_history_list", { p_clinic });
export const importHistory = (p_clinic: string, p_rows: unknown[], p_professional: string, p_filename: string, p_apply: boolean) =>
  rpc<HistoryResult>("ag_history_import", { p_clinic, p_rows, p_professional, p_filename, p_apply });
export const undoHistoryImport = (p_clinic: string, p_import: string) =>
  rpc<{ appointments: number; patients: number; kept_appointments: number; kept_patients: number }>("ag_history_import_undo", { p_clinic, p_import });
