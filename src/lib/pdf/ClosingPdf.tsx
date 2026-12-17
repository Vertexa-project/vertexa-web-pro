/** PDF do extrato do profissional e do fechamento do mês (Entrega 6) na casca nova: papel branco, tabelas finas, sem dado clínico. */
import { Document, StyleSheet, View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import { ACCEPTANCE_LABEL, negCents, NF_LABEL, STATEMENT_STATUS_LABEL, brDate, paymentText, periodLabel, withholdingName, type ClosingRow, type StatementItem } from "@/lib/domain/finClosing";
import { formatBRL } from "@/lib/domain/finance";
import type { ClosingTotals, StatementView } from "@/lib/api/finClosing";
import { docCode, fmtDateBR } from "./dataRules";
import { HeroBlock, MetaStrip, PageShell, Table, type ReportBrand } from "./primitives";
import { FONT, TOKENS } from "./theme";

const today = () => fmtDateBR(new Date().toISOString()) ?? "";
const s = StyleSheet.create({
  box: { marginTop: 12, backgroundColor: TOKENS.panel, borderRadius: 4, paddingVertical: 8, paddingHorizontal: 12 },
  line: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 },
  mono: { fontFamily: FONT.mono, fontSize: 8.6 },
  foot: { marginTop: 8, color: TOKENS.muted, fontSize: 8 },
});

export function ClosingPdf({ period, rows, totals, brand = null }: { period: string; rows: ClosingRow[]; totals: ClosingTotals; brand?: ReportBrand | null }) {
  const label = periodLabel(period);
  const money = (c: number) => formatBRL(c);
  const body = rows.map((r) => ({
    name: r.name, pct: money(r.pct_cents), fixed: money(r.fixed_exec_cents + r.fixed_monthly_cents), guar: money(r.guarantee_cents + r.commission_cents),
    fee: money(r.usage_fee_cents + r.adjustment_cents), gross: money(r.gross_cents), ret: money(negCents(r.withholding_cents)), net: money(r.net_cents),
    acc: ACCEPTANCE_LABEL[r.acceptance], nf: NF_LABEL[r.nf_status], pay: paymentText(r),
  }));
  const total = { name: "Total geral", pct: money(totals.pct_cents), fixed: money(totals.fixed_exec_cents + totals.fixed_monthly_cents), guar: money(totals.guarantee_cents + totals.commission_cents),
    fee: money(totals.usage_fee_cents + totals.adjustment_cents), gross: money(totals.gross_cents), ret: money(negCents(totals.withholding_cents)), net: money(totals.net_cents), acc: "", nf: "", pay: "" };
  return (
    <Document title={`Fechamento ${period}`} creator="VERTEXA">
      <PageShell paper="white" orientation="landscape" brand={brand} header={{ clinicName: brand?.clinicName || "Vertexa", code: docCode(`fechamento|${period}`), typeLabel: "Fechamento do repasse", dateLabel: today() }} footer={{ emittedAt: today(), clinicName: brand?.clinicName || "Vertexa" }}>
        <HeroBlock label="Fechamento do repasse" title={label} subtitle={`${rows.length} ${rows.length === 1 ? "profissional" : "profissionais"}`} />
        <View style={{ marginTop: 12 }}>
          <Table
            columns={[
              { key: "name", label: "Profissional", flex: 2 }, { key: "pct", label: "Percentual", align: "right", flex: 1.3 }, { key: "fixed", label: "Fixos", align: "right" },
              { key: "guar", label: "Garantia", align: "right" }, { key: "fee", label: "Ajustes", align: "right" }, { key: "gross", label: "Bruto", align: "right", flex: 1.3 },
              { key: "ret", label: "Retenções", align: "right", flex: 1.4 }, { key: "net", label: "Líquido", align: "right", flex: 1.3 }, { key: "acc", label: "Aceite", flex: 1.2 }, { key: "nf", label: "NF", flex: 1 }, { key: "pay", label: "Pagamento", flex: 1.6 },
            ]}
            rows={[...body, total]}
          />
        </View>
      </PageShell>
    </Document>
  );
}

export function StatementPdf({ v, items, brand = null }: { v: StatementView; items: StatementItem[]; brand?: ReportBrand | null }) {
  const r = v.row;
  const pay = `${paymentText(r)}${r.requires_invoice ? ` · NF: ${NF_LABEL[r.nf_status]}${r.invoice_number ? ` nº ${r.invoice_number}` : ""}` : ""}`;
  return (
    <Document title={`Extrato ${v.professional.name} ${v.closing.period}`} creator="VERTEXA">
      <PageShell paper="white" brand={brand} header={{ clinicName: brand?.clinicName || "Vertexa", code: docCode(`extrato|${v.professional.name}|${v.closing.period}`), typeLabel: "Extrato de repasse", dateLabel: today() }} footer={{ professional: v.professional.name, emittedAt: today(), clinicName: brand?.clinicName || "Vertexa" }}>
        <HeroBlock label="Extrato de repasse" title={v.professional.name} subtitle={`${periodLabel(v.closing.period)} · ${STATEMENT_STATUS_LABEL[r.status]}`} />
        <MetaStrip paper="white" items={[{ label: "Período", value: periodLabel(v.closing.period) }, { label: "Situação", value: STATEMENT_STATUS_LABEL[r.status] }, { label: "Aceite", value: ACCEPTANCE_LABEL[r.acceptance] }, { label: "Pagamento", value: pay }]} />
        <View style={{ marginTop: 12 }}>
          <Table
            columns={[{ key: "d", label: "Data" }, { key: "p", label: "Paciente", flex: 1.6 }, { key: "sv", label: "Serviço e papel", flex: 3 }, { key: "t", label: "Tipo", flex: 1.6 }, { key: "g", label: "Liquidado", align: "right" }, { key: "b", label: "Base", align: "right" }, { key: "rg", label: "Regra", align: "right" }, { key: "a", label: "Repasse", align: "right" }]}
            rows={items.map((i) => ({ d: brDate(i.date), p: i.patient ?? "", sv: [i.service, i.role].filter(Boolean).join(" · "), t: i.type, g: i.gross === null ? "" : formatBRL(i.gross), b: i.base === null ? "" : formatBRL(i.base), rg: i.pct === null ? "" : `${String(i.pct).replace(".", ",")}%`, a: formatBRL(i.amount) }))}
          />
        </View>
        <View style={s.box} wrap={false}>
          <View style={s.line}><Text>Total bruto</Text><Text style={s.mono}>{formatBRL(r.gross_cents)}</Text></View>
          {v.withholdings.map((w) => (
            <View key={`${w.rule_type}-${w.label ?? ""}`} style={s.line}><Text>{`Retenção ${withholdingName(w)} (${String(w.rate_pct).replace(".", ",")}%)`}</Text><Text style={s.mono}>{w.waived ? "dispensada" : formatBRL(negCents(w.amount_cents))}</Text></View>
          ))}
          <View style={s.line}><Text style={{ fontWeight: 500 }}>Líquido a pagar</Text><Text style={[s.mono, { fontWeight: 500 }]}>{formatBRL(r.net_cents)}</Text></View>
        </View>
      </PageShell>
    </Document>
  );
}
