/** Gera (no navegador) o PDF do resumo dos relatórios da agenda com a marca da clínica. */
import { Document, Page, Text, pdf } from "@react-pdf/renderer";

import { AgendaReportPdf } from "./AgendaReportPdf";
import { registerReportFonts } from "./fonts";
import { loadContext, warmPlanPdfContext } from "./generatePlanPdf";
import type { ReportList, ReportSummary } from "@/lib/domain/agendaReports";

let warmed: Promise<void> | null = null;
/** Deixa pronto o que o primeiro PDF espera (marca, logo, fontes e o desenhista), para o clique só desenhar. Uma vez por visita. */
export function warmAgendaReportPdf(): Promise<void> {
  warmed ??= (async () => {
    await warmPlanPdfContext();
    await pdf(
      <Document><Page>
        {[300, 400, 500, 600].map((w) => <Text key={w} style={{ fontFamily: "Geist", fontWeight: w }}>a</Text>)}
        {[400, 500].map((w) => <Text key={w} style={{ fontFamily: "GeistMono", fontWeight: w }}>a</Text>)}
      </Page></Document>,
    ).toBlob();
  })().catch(() => { warmed = null; });
  return warmed;
}

export async function buildAgendaReportPdf(i: { summary: ReportSummary; unitName: string; professionalName: string; list?: ReportList | null; now?: Date }): Promise<Blob> {
  const ctx = await loadContext({ patientName: "Relatório da agenda", professionalName: null, now: i.now });
  registerReportFonts();
  return pdf(<AgendaReportPdf ctx={ctx} summary={i.summary} unitName={i.unitName} professionalName={i.professionalName} list={i.list} />).toBlob();
}
