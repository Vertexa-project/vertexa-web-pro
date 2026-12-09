import { pdf } from "@react-pdf/renderer";

import { HistoryPrintDoc } from "./HistoryPrint";
import { registerReportFonts } from "./fonts";
import { historyPrintFilename, type HistoryPrintData } from "./historyPrintModel";
import { loadReportBrand } from "./reportBrand";

export async function generateHistoryPrintBlob(data: HistoryPrintData): Promise<Blob> {
  registerReportFonts();
  const brand = await loadReportBrand();
  return pdf(<HistoryPrintDoc data={data} brand={brand} />).toBlob();
}

/** Gera e baixa o PDF (100% no navegador, como os outros relatórios). */
export async function downloadHistoryPrint(data: HistoryPrintData): Promise<void> {
  const blob = await generateHistoryPrintBlob(data);
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = historyPrintFilename(data.patientName);
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}
