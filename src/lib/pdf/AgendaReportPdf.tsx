/** PDF do resumo dos relatórios da agenda (Quadro #2570 · E6): totais, taxas, ganhos (quando a pessoa vê valores) e quebras por local, serviço e dia.
 *  Marca da clínica pelo mesmo ReportShell dos demais relatórios. Traz também a lista de consultas do período (data, horário, paciente ou solicitante, local, serviço, situação; valor só com permissão). Sem dado clínico. */
import { StyleSheet, View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import { DataTable, Document, KpiRow, ReportShell, SectionTitle, useBrand, type Column } from "./primitives";
import type { PlanPdfContext } from "./PlanPdfs";
import { NEUTRAL, SP, TOKENS } from "./theme";
import { dateBRText, dayLabel, definitionsFor, frequencyRows, indicators, listColumns, moneyOrDash, monthLabel, periodRows, periodText, weekdayRows, type ReportList, type ReportSummary } from "@/lib/domain/agendaReports";
import { isoDateBRText } from "@/lib/domain/patientReminders";

const st = StyleSheet.create({
  note: { fontSize: 8.5, color: NEUTRAL.inkSoft, marginTop: SP.sm, lineHeight: 1.4 },
  bar: { flexDirection: "row", alignItems: "center", marginBottom: 3 },
  barName: { width: 150, fontSize: 8.5, paddingRight: 6 },
  barTrack: { flex: 1, height: 8, backgroundColor: TOKENS.track },
  barFill: { height: 8 },
  barValue: { width: 36, fontSize: 8.5, textAlign: "right" },
});

/** Acima disto a lista não entra no PDF (ele fica só com o resumo e diz onde ela está). */
export const PDF_LIST_MAX = 600;

/** Gráfico de barras deitadas: cada linha tem o nome e o número escritos. */
function Bars({ title, rows }: { title: string; rows: Array<{ name: string; total: number }> }) {
  const { brand } = useBrand();
  const max = Math.max(1, ...rows.map((r) => r.total));
  return (
    <>
      <SectionTitle title={title} />
      {rows.length === 0 ? <Text style={st.note}>sem registro</Text> : rows.map((r) => (
        <View key={r.name} style={st.bar} wrap={false}>
          <Text style={st.barName}>{r.name}</Text>
          <View style={st.barTrack}><View style={[st.barFill, { width: `${(r.total / max) * 100}%`, backgroundColor: brand }]} /></View>
          <Text style={st.barValue}>{String(r.total)}</Text>
        </View>
      ))}
    </>
  );
}

export interface AgendaReportPdfProps { ctx: PlanPdfContext; summary: ReportSummary; unitName: string; professionalName: string; list?: ReportList | null }

/** Linhas da lista de consultas do PDF. Mesmas colunas e textos do CSV/planilha; a coluna de valor só existe quando a pessoa vê valores. */
export function agendaListPdf(list: ReportList): { columns: Column[]; rows: Array<Record<string, string>> } {
  const cols = listColumns(list.can_values);
  const flex = list.can_values ? [1.2, 0.8, 1.8, 1.4, 1.2, 1.3, 1, 1.1, 1, 1.1] : [1.2, 0.8, 2, 1.5, 1.4, 1.5, 1.2, 1.2];
  const columns: Column[] = cols.map((c, i) => ({ key: `c${i}`, label: c.header === "Valor (R$)" ? "Valor" : c.header, flex: flex[i] ?? 1, align: c.header === "Valor (R$)" ? "right" as const : undefined }));
  const rows = list.rows.map((r) => Object.fromEntries(cols.map((c, i) => {
    const raw = c.value(r);
    return [`c${i}`, c.header === "Valor (R$)" ? moneyOrDash(r.value_cents) : raw == null || raw === "" ? "" : String(raw)];
  })));
  return { columns, rows };
}

export function AgendaReportPdf({ ctx, summary: s, unitName, professionalName, list }: AgendaReportPdfProps) {
  const v = s.can_values;
  const num = (n: number) => String(n);
  const unitCols: Column[] = [
    { key: "name", label: "Local", flex: 2 }, { key: "total", label: "Consultas", align: "right" }, { key: "real", label: "Realizadas", align: "right" }, { key: "falt", label: "Faltas", align: "right" }, { key: "canc", label: "Canceladas", align: "right" },
    ...(v ? [{ key: "earned", label: "Ganhos", align: "right" as const, flex: 1.3 }] : []),
  ];
  const svcCols: Column[] = [
    { key: "name", label: "Serviço", flex: 2 }, { key: "total", label: "Consultas", align: "right" }, { key: "real", label: "Realizadas", align: "right" }, { key: "falt", label: "Faltas", align: "right" }, { key: "canc", label: "Canceladas", align: "right" },
    ...(v ? [{ key: "earned", label: "Ganhos", align: "right" as const, flex: 1.3 }] : []),
  ];
  const days = periodRows(s.by_day);
  const dayCols: Column[] = [
    { key: "name", label: days.byMonth ? "Mês" : "Dia", flex: 2 }, { key: "total", label: "Consultas", align: "right" }, { key: "real", label: "Realizadas", align: "right" }, { key: "falt", label: "Faltas", align: "right" }, { key: "canc", label: "Canceladas", align: "right" },
    ...(v ? [{ key: "earned", label: "Ganhos", align: "right" as const, flex: 1.3 }] : []),
  ];
  const cards = indicators(s).map((i) => ({ label: i.label, value: i.value, sub: i.hint }));
  const serviceBars = s.by_service.map((r) => ({ name: r.name, total: r.total }));
  return (
    <Document title={`Relatório da agenda · ${periodText(s.from, s.to)}`} author={ctx.clinicName} subject="Relatório da agenda" creator="VERTEXA">
      <ReportShell
        brand={ctx.brand}
        eyebrow="Relatório da agenda"
        patientName="Consultas do período"
        subtitle={`Período: ${periodText(s.from, s.to)}`}
        identity={[{ label: "Local", value: unitName }, { label: "Profissional", value: professionalName }, { label: "Clínica", value: ctx.clinicName }]}
        clinicName={ctx.clinicName}
        emittedAt={isoDateBRText(ctx.emittedIso)}
        footerLabel="Relatório da agenda"
      >
        {Array.from({ length: Math.ceil(cards.length / 3) }, (_, n) => <KpiRow key={n} items={cards.slice(n * 3, n * 3 + 3)} />)}
        <Bars title="Consultas por serviço" rows={serviceBars} />
        <Bars title="Consultas por dia da semana" rows={weekdayRows(s)} />
        <Bars title="Frequência por paciente" rows={frequencyRows(s.indicators)} />
        <Bars title={days.byMonth ? "Consultas por mês" : "Consultas por dia"} rows={days.rows.map((r) => ({ name: days.byMonth ? monthLabel(r.day) : `${dayLabel(r.day)}`, total: r.total }))} />
        <SectionTitle title="Por local" />
        <DataTable columns={unitCols} rows={s.by_unit.map((r) => ({ name: r.name, total: num(r.total), real: num(r.realizada), falt: num(r.faltou), canc: num(r.cancelada_profissional + r.cancelada_paciente), earned: moneyOrDash(r.earned_cents) }))} />
        <SectionTitle title="Por serviço" />
        <DataTable columns={svcCols} rows={s.by_service.map((r) => ({ name: r.name, total: num(r.total), real: num(r.realizada), falt: num(r.faltou), canc: num(r.canceladas), earned: moneyOrDash(r.earned_cents) }))} />
        <SectionTitle title={days.byMonth ? "Por mês" : "Por dia"} />
        <DataTable columns={dayCols} rows={days.rows.map((r) => ({ name: days.byMonth ? monthLabel(r.day) : `${dayLabel(r.day)} (${dateBRText(r.day)})`, total: num(r.total), real: num(r.realizada), falt: num(r.faltou), canc: num(r.canceladas), earned: moneyOrDash(r.earned_cents) }))} />
        {list ? (() => {
          if (list.rows.length > PDF_LIST_MAX) return <Text style={st.note}>{`As ${list.rows.length.toLocaleString("pt-BR")} consultas, uma por linha, estão na planilha (Excel). Este PDF traz o resumo; para ter a lista nele, escolha um período com até ${PDF_LIST_MAX}.`}</Text>;
          const l = agendaListPdf(list);
          return (<>
            <SectionTitle title={`Consultas do período (${l.rows.length})`} />
            {l.rows.length ? <DataTable columns={l.columns} rows={l.rows} /> : <Text style={st.note}>Nenhuma consulta no período.</Text>}
            {list.truncated ? <Text style={st.note}>A lista foi cortada em 20.000 consultas. Escolha um período menor para ter todas.</Text> : null}
          </>);
        })() : null}
        {definitionsFor(v).map((d) => <Text key={d} style={st.note}>{d}</Text>)}
      </ReportShell>
    </Document>
  );
}
