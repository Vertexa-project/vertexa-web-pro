/** Gera (no navegador) o PDF do resumo dos relatórios da agenda com a marca da clínica. */
import { pdf } from "@react-pdf/renderer";

import { AgendaReportPdf } from "./AgendaReportPdf";
import { registerReportFonts } from "./fonts";
import { loadContext } from "./generatePlanPdf";
import type { ReportList, ReportSummary } from "@/lib/domain/agendaReports";

export { warmPdf as warmAgendaReportPdf } from "./warmPdf";

export async function buildAgendaReportPdf(i: { summary: ReportSummary; unitName: string; professionalName: string; list?: ReportList | null; now?: Date }): Promise<Blob> {
  const ctx = await loadContext({ patientName: "Relatório da agenda", professionalName: null, now: i.now });
  registerReportFonts();
  return pdf(<AgendaReportPdf ctx={ctx} summary={i.summary} unitName={i.unitName} professionalName={i.professionalName} list={i.list} />).toBlob();
}
