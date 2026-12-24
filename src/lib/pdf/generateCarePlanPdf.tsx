/** Gera (no navegador) o PDF do plano de consulta e retorno com a marca da clínica. */
import { pdf } from "@react-pdf/renderer";

import { CarePlanPdf } from "./CarePlanPdf";
import { registerReportFonts } from "./fonts";
import { loadContext } from "./generatePlanPdf";
import type { PrintedSection } from "@/lib/domain/carePlan/types";
import type { ReportMilestone } from "@/lib/domain/returnReport";

export interface CarePlanPdfInput {
  patientName: string;
  professionalName: string | null;
  professionalRegistry?: string | null;
  sections: PrintedSection[];
  milestones: ReportMilestone[];
  now?: Date;
}

export async function buildCarePlanPdf(i: CarePlanPdfInput): Promise<Blob> {
  const ctx = await loadContext({ patientName: i.patientName, professionalName: i.professionalName, now: i.now });
  registerReportFonts();
  return pdf(<CarePlanPdf ctx={ctx} sections={i.sections} milestones={i.milestones} professionalRegistry={i.professionalRegistry} />).toBlob();
}
