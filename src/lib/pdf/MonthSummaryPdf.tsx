/** PDF do resumo mensal da clínica (Quadro #3428, E10 C23): totais e uma linha por profissional, com o mês anterior. Sem paciente. */
import { Document, StyleSheet, View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import { formatBRL } from "@/lib/domain/finance";
import { periodLabel } from "@/lib/domain/finClosing";
import { clinicCosts, clinicOccupancy, NOT_PRORATED, occupancy, DONE_HINT, OCCUPANCY_HINT, occupancyVariation, proResult, variation, visibleProfessionals, type MonthSummary } from "@/lib/domain/monthSummary";
import { docCode, fmtDateBR } from "./dataRules";
import { HeroBlock, PageShell, Table, type ReportBrand } from "./primitives";
import { TOKENS } from "./theme";

const s = StyleSheet.create({
  block: { marginTop: 10 },
  stack: { alignSelf: "stretch", alignItems: "flex-end" },
  cell: { fontSize: 9, lineHeight: 1.2, color: TOKENS.inverse, textAlign: "right" },
  note: { fontSize: 7, lineHeight: 1.2, color: TOKENS.muted, textAlign: "right" },
  foot: { marginTop: 8, color: TOKENS.muted, fontSize: 7.5, lineHeight: 1.3 },
});

/** Na célula estreita a comparação sai curta (o subtítulo já diz com que mês). */
const short = (note: string) => (note === "igual ao mês anterior" ? "igual" : note === "sem valor no mês anterior" ? "antes: zero" : note.replace(" que no mês anterior", ""));
const two = (value: string, note: string) => (
  <View style={s.stack}>
    <Text style={s.cell}>{value}</Text>
    {note ? <Text style={s.note}>{short(note)}</Text> : null}
  </View>
);
const pct = (v: number | null) => (v === null ? "sem horário" : `${v}%`);

const groups = <T,>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

export function MonthSummaryPdf({ data, brand = null }: { data: MonthSummary; brand?: ReportBrand | null }) {
  const today = fmtDateBR(new Date().toISOString()) ?? "";
  const label = periodLabel(data.period);
  const clinicName = brand?.clinicName || "Vertexa";
  const c = data.clinic?.current;
  const p = data.clinic?.previous;
  const occ = clinicOccupancy(data.professionals.map((x) => x.current));
  const occBefore = clinicOccupancy(data.professionals.map((x) => x.previous));
  const money = (a: number, b: number) => two(formatBRL(a), variation(a, b));
  const totals = c && p ? [
    { k: "Recebido", now: formatBRL(c.received_cents), before: formatBRL(p.received_cents), v: variation(c.received_cents, p.received_cents) },
    { k: "Custos (taxas, imposto, material e produtos)", now: formatBRL(clinicCosts(c)), before: formatBRL(clinicCosts(p)), v: variation(clinicCosts(c), clinicCosts(p)) },
    { k: "Repasse", now: formatBRL(c.repasse_cents), before: formatBRL(p.repasse_cents), v: variation(c.repasse_cents, p.repasse_cents) },
    { k: "Resultado", now: formatBRL(c.margin_cents), before: formatBRL(p.margin_cents), v: variation(c.margin_cents, p.margin_cents) },
    { k: "Consultas realizadas", now: String(c.consultas), before: String(p.consultas), v: variation(c.consultas, p.consultas) },
    { k: "Ocupação", now: pct(occ), before: pct(occBefore), v: occupancyVariation(occ, occBefore) },
  ] : [];
  return (
    <Document title={`Resumo mensal ${data.period}`} creator="VERTEXA">
      <PageShell paper="white" orientation="landscape" brand={brand} header={{ clinicName, code: docCode(`resumo|${data.period}`), typeLabel: "Resumo mensal", dateLabel: today }} footer={{ emittedAt: today, clinicName }}>
        <HeroBlock label="Resumo mensal da clínica" title={label} subtitle={`Comparado com ${periodLabel(data.previous_period).toLowerCase()}${data.period === data.today.slice(0, 7) ? " · mês em andamento" : ""}`} />
        <View style={s.block}>
          <Table
            columns={[{ key: "k", label: "Clínica", flex: 3 }, { key: "now", label: label, align: "right", flex: 1.4 }, { key: "before", label: "Mês anterior", align: "right", flex: 1.4 }, { key: "v", label: "Variação", align: "right", flex: 2 }]}
            rows={totals.map((t) => ({ ...t, v: short(t.v) }))}
          />
        </View>
        {/* em grupos: o cabeçalho da tabela nunca fica separado das linhas na virada de página */}
        {groups(visibleProfessionals(data), 4).map((group, i) => (
          <View key={i} style={s.block} wrap={false}>
            <Table
              columns={[
                { key: "name", label: "Profissional", flex: 2 }, { key: "n", label: "Realizadas", align: "right" }, { key: "o", label: "Ocupação", align: "right", flex: 1.3 },
                { key: "rev", label: "Receita gerada", align: "right", flex: 1.4 }, { key: "mat", label: "Material", align: "right", flex: 1.2 },
                { key: "rep", label: "Repasse", align: "right", flex: 1.4 }, { key: "res", label: "Sobra para a clínica", align: "right", flex: 1.4 },
              ]}
              rows={group.map((r) => ({
                name: r.name,
                n: two(String(r.current.consultas ?? 0), variation(r.current.consultas ?? 0, r.previous.consultas ?? 0)),
                o: two(pct(occupancy(r.current)), occupancyVariation(occupancy(r.current), occupancy(r.previous))),
                rev: money(r.current.revenue_cents ?? 0, r.previous.revenue_cents ?? 0),
                mat: money(r.current.material_cents ?? 0, r.previous.material_cents ?? 0),
                rep: money(r.current.repasse_cents ?? 0, r.previous.repasse_cents ?? 0),
                res: money(proResult(r.current), proResult(r.previous)),
              }))}
            />
          </View>
        ))}
        <Text style={s.foot}>{`${NOT_PRORATED} ${DONE_HINT.replace("›", ">")} ${OCCUPANCY_HINT} Antes do fechamento do mês, o repasse é a soma dos lançamentos até agora.`}</Text>
      </PageShell>
    </Document>
  );
}
