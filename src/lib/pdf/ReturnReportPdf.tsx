/** PDF do relatório de retorno (Quadro #2660 · E5), no molde do "Plano Clínico Guiado": ponto de partida, exames, condutas, treino,
 *  alimentação, suplementação e próximos passos, com a marca da clínica e o cronograma "daqui a X semanas" com as datas já calculadas. */
import { StyleSheet, View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import { DataTable, Document, ReportShell, SectionTitle } from "./primitives";
import type { PlanPdfContext } from "./PlanPdfs";
import { FONT, NEUTRAL, SP } from "./theme";
import { milestoneRows, sectionIsEmpty, type ReportMilestone, type ReportSection, type ReturnReportContent } from "@/lib/domain/returnReport";
import { isoDateBRText } from "@/lib/domain/patientReminders";

const st = StyleSheet.create({
  lead: { fontSize: 9, color: NEUTRAL.inkSoft, marginBottom: SP.sm },
  para: { fontSize: 10, color: NEUTRAL.ink, lineHeight: 1.45, marginBottom: 5 },
  bullet: { flexDirection: "row", marginBottom: 3 },
  dot: { width: 10, fontSize: 10, color: NEUTRAL.inkSoft },
  item: { flex: 1, fontSize: 10, color: NEUTRAL.ink, lineHeight: 1.4 },
  when: { fontSize: 9.5, color: NEUTRAL.ink, fontFamily: FONT.display, fontWeight: 600 },
  note: { fontSize: 8.5, color: NEUTRAL.inkSoft, marginTop: SP.md },
});

const paragraphs = (t: string): string[] => t.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);

function Section({ s }: { s: ReportSection }) {
  const items = s.items.map((i) => i.trim()).filter(Boolean);
  const body = (
    <View>
      <SectionTitle title={s.title} />
      <Text style={st.lead}>{s.lead}</Text>
      {paragraphs(s.text).map((p, i) => <Text key={i} style={st.para}>{p}</Text>)}
      {items.map((it, i) => (
        <View key={i} style={st.bullet} wrap={false}>
          <Text style={st.dot}>•</Text>
          <Text style={st.item}>{it}</Text>
        </View>
      ))}
    </View>
  );
  // Seção curta não parte entre páginas; a longa corre normalmente.
  return items.length <= 10 && s.text.length < 900 ? <View wrap={false}>{body}</View> : body;
}

export interface ReturnReportPdfProps {
  ctx: PlanPdfContext;
  content: ReturnReportContent;
  milestones: ReportMilestone[];
  professionalRegistry?: string | null;
}

export function ReturnReportPdf({ ctx, content, milestones, professionalRegistry }: ReturnReportPdfProps) {
  const sections = content.sections.filter((s) => s.include && (s.key === "proximos" || !sectionIsEmpty(s)));
  const rows = milestoneRows(milestones, ctx.emittedIso);
  const proximos = sections.find((s) => s.key === "proximos");
  const others = sections.filter((s) => s.key !== "proximos");
  const period = content.periodFrom ? `Período: ${isoDateBRText(content.periodFrom)} a ${isoDateBRText(ctx.emittedIso)}` : `Emitido em ${isoDateBRText(ctx.emittedIso)}`;
  return (
    <Document title={`Relatório de retorno · ${ctx.patientName}`} author={ctx.clinicName} subject="Relatório de retorno" creator="VERTEXA">
      <ReportShell
        brand={ctx.brand}
        eyebrow="Relatório de retorno"
        patientName={ctx.patientName}
        subtitle={period}
        identity={[
          { label: "Profissional", value: ctx.professionalName ?? "" },
          { label: "Clínica", value: ctx.clinicName },
          { label: "Emitido em", value: isoDateBRText(ctx.emittedIso) },
          { label: "Próximo marco", value: rows[0] ? `${rows[0].what} · ${rows[0].date}` : "" },
        ]}
        clinicName={ctx.clinicName}
        emittedAt={isoDateBRText(ctx.emittedIso)}
        footerLabel="Relatório de retorno"
      >
        {others.map((s) => <Section key={s.key} s={s} />)}
        {proximos || rows.length ? (
          <View wrap={false}>
            <SectionTitle title="Seus próximos passos" />
            <Text style={st.lead}>{proximos?.lead ?? "O que vem pela frente."}</Text>
            {proximos ? paragraphs(proximos.text).map((p, i) => <Text key={i} style={st.para}>{p}</Text>) : null}
            {proximos ? proximos.items.map((i) => i.trim()).filter(Boolean).map((it, i) => (
              <View key={i} style={st.bullet} wrap={false}><Text style={st.dot}>•</Text><Text style={st.item}>{it}</Text></View>
            )) : null}
            {rows.length ? (
              <DataTable
                columns={[{ key: "w", label: "Quando", flex: 1.2 }, { key: "d", label: "Data", flex: 1.1 }, { key: "o", label: "O que fazer", flex: 3 }]}
                rows={rows.map((r) => ({ w: <Text style={st.when}>{r.when}</Text>, d: r.date, o: r.what }))}
              />
            ) : null}
            {rows.length ? <Text style={st.note}>Você receberá um lembrete no aplicativo antes de cada data. Se precisar remarcar, fale com a sua equipe.</Text> : null}
          </View>
        ) : null}
        <Text style={st.note}>
          {[ctx.professionalName, professionalRegistry].filter(Boolean).join(" · ")}
          {ctx.professionalName ? ". " : ""}Plano de acompanhamento individual e confidencial; não substitui pedidos e receitas emitidos separadamente.
        </Text>
      </ReportShell>
    </Document>
  );
}
