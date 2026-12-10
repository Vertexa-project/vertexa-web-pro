import { supabase } from "@/lib/supabase";
import type { ReportFilters, ReportList, ReportSummary } from "@/lib/domain/agendaReports";

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
const args = (clinicId: string, f: ReportFilters) => ({ p_clinic: clinicId, p_from: f.from, p_to: f.to, p_unit: f.unitId, p_professional: f.professionalId });

/** Uma chamada agregada: totais, taxas, ganhos e quebras por local, serviço e dia. O servidor decide quem vê e se há valores. */
export const getAgendaReport = (clinicId: string, f: ReportFilters) => rpc<ReportSummary>("ag_report_summary", args(clinicId, f));
/** Lista de consultas do período (só nome do paciente, data, local, serviço, situação e valor) — buscada só ao exportar. */
export const getAgendaReportList = (clinicId: string, f: ReportFilters) => rpc<ReportList>("ag_report_list", args(clinicId, f));
