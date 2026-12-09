/** Gera (no navegador) o PDF do relatório de retorno com a marca da clínica. */
import { pdf } from "@react-pdf/renderer";

import { loadContext } from "./generatePlanPdf";
import { registerReportFonts } from "./fonts";
import { ReturnReportPdf } from "./ReturnReportPdf";
import type { ReportMilestone, ReturnReportContent } from "@/lib/domain/returnReport";

export interface ReturnReportPdfInput {
  patientName: string;
  professionalName: string | null;
  professionalRegistry?: string | null;
  content: ReturnReportContent;
  milestones: ReportMilestone[];
  now?: Date;
}

export async function buildReturnReportPdf(i: ReturnReportPdfInput): Promise<Blob> {
  const ctx = await loadContext({ patientName: i.patientName, professionalName: i.professionalName, now: i.now });
  registerReportFonts();
  return pdf(<ReturnReportPdf ctx={ctx} content={i.content} milestones={i.milestones} professionalRegistry={i.professionalRegistry} />).toBlob();
}
