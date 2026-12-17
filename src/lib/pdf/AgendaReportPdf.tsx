/** PDF do resumo dos relatórios da agenda (Quadro #2570 · E6): totais, taxas, ganhos (quando a pessoa vê valores) e quebras por local, serviço e dia.
 *  Marca da clínica pelo mesmo ReportShell dos demais relatórios. Traz também a lista de consultas do período (data, horário, paciente ou solicitante, local, serviço, situação; valor só com permissão). Sem dado clínico. */
import { StyleSheet } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import { DataTable, Document, KpiRow, ReportShell, SectionTitle, type Column } from "./primitives";
import type { PlanPdfContext } from "./PlanPdfs";
import { NEUTRAL, SP } from "./theme";
import { DEFINITIONS, canceledCount, dateBRText, dayLabel, listColumns, moneyOrDash, periodText, rateText, type ReportList, type ReportSummary } from "@/lib/domain/agendaReports";
import { isoDateBRText } from "@/lib/domain/patientReminders";

const st = StyleSheet.create({ note: { fontSize: 8.5, color: NEUTRAL.inkSoft, marginTop: SP.sm, lineHeight: 1.4 } });

export interface AgendaReportPdfProps { ctx: PlanPdfContext; summary: ReportSummary; unitName: string; professionalName: string; list?: ReportList | null }

/** Linhas da lista de consultas do PDF. Mesmas colunas e textos do CSV/planilha; a coluna de valor só existe quando a pessoa vê valores. */
export function agendaListPdf(list: ReportList): { columns: Column[]; rows: Array<Record<string, string>> } {
  const cols = listColumns(list.can_values);
  const flex = [1.1, 0.7, 2, 1.5, 1.5, 1.2, 1];
  const columns: Column[] = cols.map((c, i) => ({ key: `c${i}`, label: c.header === "Valor (R$)" ? "Valor" : c.header, flex: flex[i] ?? 1, align: c.header === "Valor (R$)" ? "right" as const : undefined }));
  const rows = list.rows.map((r) => Object.fromEntries(cols.map((c, i) => {
    const raw = c.value(r);
    return [`c${i}`, c.header === "Valor (R$)" ? moneyOrDash(r.value_cents) : raw == null || raw === "" ? "" : String(raw)];
  })));
  return { columns, rows };
}

export function AgendaReportPdf({ ctx, summary: s, unitName, professionalName, list }: AgendaReportPdfProps) {
  const t = s.totals; const v = s.can_values;
  const num = (n: number) => String(n);
  const unitCols: Column[] = [
    { key: "name", label: "Local", flex: 2 }, { key: "total", label: "Consultas", align: "right" }, { key: "real", label: "Realizadas", align: "right" }, { key: "falt", label: "Faltas", align: "right" }, { key: "canc", label: "Canceladas", align: "right" },
    ...(v ? [{ key: "earned", label: "Ganhos", align: "right" as const, flex: 1.3 }] : []),
  ];
  const svcCols: Column[] = [
    { key: "name", label: "Serviço", flex: 2 }, { key: "total", label: "Consultas", align: "right" }, { key: "real", label: "Realizadas", align: "right" }, { key: "falt", label: "Faltas", align: "right" }, { key: "canc", label: "Canceladas", align: "right" },
    ...(v ? [{ key: "earned", label: "Ganhos", align: "right" as const, flex: 1.3 }] : []),
  ];
  const dayCols: Column[] = [
    { key: "name", label: "Dia", flex: 2 }, { key: "total", label: "Consultas", align: "right" }, { key: "real", label: "Realizadas", align: "right" }, { key: "falt", label: "Faltas", align: "right" }, { key: "canc", label: "Canceladas", align: "right" },
    ...(v ? [{ key: "earned", label: "Ganhos", align: "right" as const, flex: 1.3 }] : []),
  ];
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
        <KpiRow items={[{ label: "Consultas", value: num(t.total) }, { label: "Realizadas", value: num(t.realizada) }, { label: "Faltas", value: num(t.faltou), sub: `Taxa de falta ${rateText(t.no_show_rate)}` }, { label: "Canceladas", value: num(canceledCount(t)), sub: `${t.cancelada_profissional} pela profissional · ${t.cancelada_paciente} pelo paciente` }]} />
        {v ? <KpiRow items={[{ label: "Ganhos estimados", value: moneyOrDash(t.earned_cents), sub: "consultas realizadas" }, { label: "Previsto", value: moneyOrDash(t.forecast_cents), sub: `${t.a_vir} consulta(s) a acontecer` }, { label: "Taxa de cancelamento", value: rateText(t.cancel_rate) }]} /> : null}
        <SectionTitle title="Por local" />
        <DataTable columns={unitCols} rows={s.by_unit.map((r) => ({ name: r.name, total: num(r.total), real: num(r.realizada), falt: num(r.faltou), canc: num(r.cancelada_profissional + r.cancelada_paciente), earned: moneyOrDash(r.earned_cents) }))} />
        <SectionTitle title="Por serviço" />
        <DataTable columns={svcCols} rows={s.by_service.map((r) => ({ name: r.name, total: num(r.total), real: num(r.realizada), falt: num(r.faltou), canc: num(r.canceladas), earned: moneyOrDash(r.earned_cents) }))} />
        <SectionTitle title="Por dia" />
        <DataTable columns={dayCols} rows={s.by_day.map((r) => ({ name: `${dayLabel(r.day)} (${dateBRText(r.day)})`, total: num(r.total), real: num(r.realizada), falt: num(r.faltou), canc: num(r.canceladas), earned: moneyOrDash(r.earned_cents) }))} />
        {list ? (() => { const l = agendaListPdf(list); return (<>
          <SectionTitle title={`Consultas do período (${l.rows.length})`} />
          {l.rows.length ? <DataTable columns={l.columns} rows={l.rows} /> : <Text style={st.note}>Nenhuma consulta no período.</Text>}
          {list.truncated ? <Text style={st.note}>A lista foi cortada em 20.000 consultas. Escolha um período menor para ter todas.</Text> : null}
        </>); })() : null}
        {DEFINITIONS.filter((d) => v || !/^(Ganhos|Previsto)/.test(d)).map((d) => <Text key={d} style={st.note}>{d}</Text>)}
      </ReportShell>
    </Document>
  );
}
