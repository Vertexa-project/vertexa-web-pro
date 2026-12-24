import { pdf } from "@react-pdf/renderer";

import { MonthSummaryPdf } from "./MonthSummaryPdf";
import { registerReportFonts } from "./fonts";
import { loadReportBrand } from "./reportBrand";
import type { MonthSummary } from "@/lib/domain/monthSummary";

export async function downloadMonthSummaryPdf(data: MonthSummary): Promise<void> {
  registerReportFonts();
  const blob = await pdf(<MonthSummaryPdf data={data} brand={await loadReportBrand()} />).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `resumo-mensal-${data.period}.pdf`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
