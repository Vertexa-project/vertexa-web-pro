import { Document, Page, Text, pdf } from "@react-pdf/renderer";

import { warmPlanPdfContext } from "./generatePlanPdf";

let warmed: Promise<void> | null = null;
/** Deixa pronto o que o primeiro PDF espera (marca, logo, fontes e o desenhista), para o clique só desenhar. Uma vez por visita. */
export function warmPdf(): Promise<void> {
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
