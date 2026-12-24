/** PDF dos relatórios da agenda (Quadro #2570 · E6 e #3428 · C22): indicadores, gráficos de barras, quebras por local, serviço e período, e a lista de consultas quando é curta.
 *  Marca da clínica pelo mesmo ReportShell dos demais relatórios. Sem dado clínico. */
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
export const PDF_LIST_MAX = 300;

/** Linhas de texto que cabem numa página da lista e largura útil da folha, em pontos (com folga). */
const PAGE_LINES = 56;
const PAGE_WIDTH = 500;
const CHAR_WIDTH = 4.7;

/** Quantas linhas um texto ocupa numa coluna, quebrando só entre palavras. */
function linesOf(text: string, width: number): number {
  const max = Math.max(1, Math.floor(width / CHAR_WIDTH));
  return text.split("\n").reduce((sum, part) => {
    let lines = 1, used = 0;
    for (const w of part.split(" ")) {
      if (used > 0 && used + 1 + w.length > max) { lines += 1; used = w.length; } else used += (used > 0 ? 1 : 0) + w.length;
    }
    return sum + lines;
  }, 0);
}

/** Reparte a lista em páginas pela altura estimada de cada linha. */
export function listPages(columns: Column[], rows: Array<Record<string, string>>): Array<Array<Record<string, string>>> {
  const flex = columns.reduce((n, c) => n + (c.flex ?? 1), 0);
  const pages: Array<Array<Record<string, string>>> = [];
  let left = 0;
  for (const r of rows) {
    // 1 linha a mais pelo respiro da célula
    const need = 1 + Math.max(...columns.map((c) => linesOf(r[c.key] ?? "", (PAGE_WIDTH * (c.flex ?? 1)) / flex - 12)));
    if (pages.length === 0 || need > left) { pages.push([]); left = PAGE_LINES; }
    pages[pages.length - 1].push(r);
    left -= need;
  }
  return pages;
}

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

/** Linhas da lista de consultas do PDF: os mesmos dados da planilha, em menos colunas para caber na folha.
 *  Valor e pagamento só quando a pessoa vê valores. */
export function agendaListPdf(list: ReportList): { columns: Column[]; rows: Array<Record<string, string>> } {
  const v = list.can_values;
  const cols = listColumns(v);
  const columns: Column[] = [
    { key: "when", label: "Data", flex: 1.1 }, { key: "who", label: "Paciente", flex: 2 }, { key: "what", label: "Serviço e local", flex: 1.8 }, { key: "pro", label: "Profissional", flex: 1.5 },
    ...(v ? [{ key: "value", label: "Valor e pagamento", flex: 1.4 }] : []),
    { key: "status", label: "Status e origem", flex: 1.5 },
  ];
  const rows = list.rows.map((r) => {
    const get = Object.fromEntries(cols.map((c) => [c.header, c.value(r)])) as Record<string, string>;
    return {
      when: `${get["Data"]}\n${get["Hora"]}`, who: r.patient_name, what: `${r.service_name}\n${r.unit_name}`, pro: r.professional_name,
      ...(v ? { value: `${r.value_cents === null ? "sem valor" : moneyOrDash(r.value_cents)}\n${get["Pagamento"]}` } : {}),
      status: `${get["Status"]}\n${get["Origem"]}`,
    };
  });
  const flex = columns.reduce((n, c) => n + (c.flex ?? 1), 0);
  return { columns: columns.map((c) => ({ ...c, width: `${(((c.flex ?? 1) / flex) * 100).toFixed(3)}%` })), rows };
}

export function AgendaReportPdf({ ctx, summary: s, unitName, professionalName, list }: AgendaReportPdfProps) {
  const v = s.can_values;
  const num = (n: number) => String(n);
  const unitCols: Column[] = [
    { key: "name", label: "Local", flex: 2 }, { key: "total", label: "Consultas", align: "right" }, { key: "next", label: "Por vir", align: "right", flex: 0.8 }, { key: "real", label: "Realizadas", align: "right" }, { key: "falt", label: "Faltas", align: "right" }, { key: "canc", label: "Canceladas", align: "right" },
    ...(v ? [{ key: "earned", label: "Realizadas (R$)", align: "right" as const, flex: 1.3 }] : []),
  ];
  const svcCols: Column[] = [
    { key: "name", label: "Serviço", flex: 2 }, { key: "total", label: "Consultas", align: "right" }, { key: "next", label: "Por vir", align: "right", flex: 0.8 }, { key: "real", label: "Realizadas", align: "right" }, { key: "falt", label: "Faltas", align: "right" }, { key: "canc", label: "Canceladas", align: "right" },
    ...(v ? [{ key: "earned", label: "Realizadas (R$)", align: "right" as const, flex: 1.3 }] : []),
  ];
  const days = periodRows(s.by_day);
  const dayCols: Column[] = [
    { key: "name", label: days.byMonth ? "Mês" : "Dia", flex: 2 }, { key: "total", label: "Consultas", align: "right" }, { key: "next", label: "Por vir", align: "right", flex: 0.8 }, { key: "real", label: "Realizadas", align: "right" }, { key: "falt", label: "Faltas", align: "right" }, { key: "canc", label: "Canceladas", align: "right" },
    ...(v ? [{ key: "earned", label: "Realizadas (R$)", align: "right" as const, flex: 1.3 }] : []),
  ];
  const cards = indicators(s).map((i) => ({ label: i.label, value: i.value, sub: i.hint }));
  const serviceBars = s.by_service.map((r) => ({ name: r.name, total: r.consultas })).filter((r) => r.total > 0);
  const shell = { brand: ctx.brand, eyebrow: "Relatório da agenda", patientName: "Consultas do período", clinicName: ctx.clinicName, emittedAt: isoDateBRText(ctx.emittedIso), footerLabel: "Relatório da agenda" };
  // A lista vai em páginas próprias, um bloco por página: numa página só, a paginação refaz a conta do que sobra a cada
  // quebra e 200 linhas passavam de 5 s. De quebra, o cabeçalho das colunas se repete em todas.
  const table = list && list.rows.length > 0 && list.rows.length <= PDF_LIST_MAX ? agendaListPdf(list) : null;
  const pages = table ? listPages(table.columns, table.rows) : [];
  return (
    <Document title={`Relatório da agenda · ${periodText(s.from, s.to)}`} author={ctx.clinicName} subject="Relatório da agenda" creator="VERTEXA">
      <ReportShell
        {...shell}
        subtitle={`Período: ${periodText(s.from, s.to)}`}
        identity={[{ label: "Local", value: unitName }, { label: "Profissional", value: professionalName }, { label: "Clínica", value: ctx.clinicName }]}
      >
        {Array.from({ length: Math.ceil(cards.length / 3) }, (_, n) => <KpiRow key={n} items={cards.slice(n * 3, n * 3 + 3)} />)}
        <Bars title="Consultas por serviço" rows={serviceBars} />
        <Bars title="Consultas por dia da semana" rows={weekdayRows(s)} />
        <Bars title="Frequência por paciente" rows={frequencyRows(s.indicators)} />
        <Bars title={days.byMonth ? "Consultas por mês" : "Consultas por dia"} rows={days.rows.map((r) => ({ name: days.byMonth ? monthLabel(r.day) : `${dayLabel(r.day)}`, total: r.consultas })).filter((r) => r.total > 0)} />
        <SectionTitle title="Por local" />
        <DataTable repeatHeader columns={unitCols} rows={s.by_unit.map((r) => ({ name: r.name, total: num(r.consultas), next: num(r.a_vir), real: num(r.realizada), falt: num(r.faltou), canc: num(r.cancelada_profissional + r.cancelada_paciente), earned: moneyOrDash(r.earned_cents) }))} />
        <SectionTitle title="Por serviço" />
        <DataTable repeatHeader columns={svcCols} rows={s.by_service.map((r) => ({ name: r.name, total: num(r.consultas), next: num(r.a_vir), real: num(r.realizada), falt: num(r.faltou), canc: num(r.canceladas), earned: moneyOrDash(r.earned_cents) }))} />
        <SectionTitle title={days.byMonth ? "Por mês" : "Por dia"} />
        <DataTable repeatHeader columns={dayCols} rows={days.rows.map((r) => ({ name: days.byMonth ? monthLabel(r.day) : `${dayLabel(r.day)} (${dateBRText(r.day)})`, total: num(r.consultas), next: num(r.a_vir), real: num(r.realizada), falt: num(r.faltou), canc: num(r.canceladas), earned: moneyOrDash(r.earned_cents) }))} />
        {list && list.rows.length > PDF_LIST_MAX ? <Text style={st.note}>{`As ${list.rows.length.toLocaleString("pt-BR")} consultas, uma por linha, estão na planilha (Excel). Este PDF traz o resumo; para ter a lista nele, escolha um período com até ${PDF_LIST_MAX} consultas.`}</Text> : null}
        {list && list.rows.length === 0 ? <Text style={st.note}>Nenhuma consulta no período.</Text> : null}
        {definitionsFor(v).map((d) => <Text key={d} style={st.note}>{d}</Text>)}
      </ReportShell>
      {pages.map((rows, n) => (
        <ReportShell key={n} {...shell} hero={false} identity={[]}>
          <SectionTitle title={n === 0 ? `Agendamentos do período (${table?.rows.length ?? 0})` : "Agendamentos do período (continuação)"} />
          <DataTable columns={table?.columns ?? []} rows={rows} />
        </ReportShell>
      ))}
    </Document>
  );
}
