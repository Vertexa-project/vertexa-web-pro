// Aquece o gerador de PDF antes do clique (Quadro #3180, D235): o 1º relatório levava 8 s porque baixava o @react-pdf,
// as fontes Geist e a marca da clínica só no clique. Aqui um PDF mínimo de 1 página, com todos os pesos, carrega e
// interpreta as fontes uma vez por sessão; a marca fica em cache. Falha é silenciosa: o clique segue funcionando igual.
import { Document, Page, Text, pdf } from "@react-pdf/renderer";

import { registerReportFonts } from "./fonts";
import { loadReportBrand } from "./reportBrand";

let warming: Promise<void> | null = null;

export function warmPdfAssets(): Promise<void> {
  if (warming) return warming;
  registerReportFonts();
  warming = (async () => {
    try {
      const weights = [300, 400, 500, 600] as const;
      await Promise.all([
        pdf(
          <Document>
            <Page size="A4">
              {weights.map((w) => (
                <Text key={w} style={{ fontFamily: "Geist", fontWeight: w }}>Vertexa</Text>
              ))}
              <Text style={{ fontFamily: "GeistMono", fontWeight: 400 }}>VTX</Text>
              <Text style={{ fontFamily: "GeistMono", fontWeight: 500 }}>VTX</Text>
            </Page>
          </Document>,
        ).toBlob(),
        loadReportBrand(),
      ]);
    } catch {
      /* aquecimento é só ganho de tempo */
    }
  })();
  return warming;
}
