/** PDF dos relatórios de estoque (Entrega 8) na casca nova: tabela fina em papel branco, paisagem, sem dado clínico. */
import { Document, View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import type { ReportColumn, Row } from "@/lib/domain/stockReports";
import { docCode, fmtDateBR, present } from "./dataRules";
import { HeroBlock, PageShell, Table, type ReportBrand } from "./primitives";
import { FONT, TOKENS } from "./theme";

export function StockReportPdf({ title, subtitle, columns, rows, totals, brand = null }: { title: string; subtitle: string; columns: ReportColumn[]; rows: Row[]; totals: string[]; brand?: ReportBrand | null }) {
  const today = fmtDateBR(new Date().toISOString()) ?? "";
  return (
    <Document title={title} creator="VERTEXA">
      <PageShell paper="white" orientation="landscape" brand={brand} header={{ clinicName: brand?.clinicName || "Vertexa", code: docCode(`estoque|${title}|${subtitle}`), typeLabel: "Estoque", dateLabel: today }} footer={{ emittedAt: today, clinicName: brand?.clinicName || "Vertexa" }}>
        <HeroBlock label="Relatório de estoque" title={title} subtitle={subtitle} />
        <View style={{ marginTop: 12 }}>
          <Table
            columns={columns.map((c, i) => ({ key: `c${i}`, label: c.header, align: c.right ? ("right" as const) : ("left" as const) }))}
            rows={rows.map((r) => Object.fromEntries(columns.map((c, i) => [`c${i}`, c.text(r)])))}
          />
        </View>
        {totals.filter(present).map((t) => <Text key={t} style={{ marginTop: 8, fontFamily: FONT.mono, fontSize: 8.6, color: TOKENS.inverse }}>{t}</Text>)}
      </PageShell>
    </Document>
  );
}
