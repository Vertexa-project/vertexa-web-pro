/** PDF "Imprimir atendimentos": vários atendimentos seguidos, com a marca da clínica (mesma casca dos outros relatórios). */
import { StyleSheet, View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import { joinPresent, present } from "./dataRules";
import { Document, ReportShell, SectionTitle, type ReportBrand } from "./primitives";
import { FONT, NEUTRAL, SP, STATUS } from "./theme";
import type { HistoryPrintData } from "./historyPrintModel";

const st = StyleSheet.create({
  demo: { backgroundColor: STATUS.warningTint, borderLeftWidth: 3, borderLeftColor: STATUS.warning, padding: SP.md, marginBottom: SP.md },
  demoText: { fontSize: 9, color: STATUS.warningText, fontFamily: FONT.display, fontWeight: 600 },
  entry: { marginBottom: SP.xl },
  entryHead: { backgroundColor: NEUTRAL.surfaceAlt, padding: SP.md, borderRadius: 4, marginBottom: SP.sm },
  entryDate: { fontFamily: FONT.display, fontWeight: 600, fontSize: 11.5, color: NEUTRAL.ink },
  entryMeta: { fontSize: 9, color: NEUTRAL.inkSoft, marginTop: 2 },
  sectionTitle: { fontFamily: FONT.display, fontWeight: 600, fontSize: 10, color: NEUTRAL.ink, marginTop: SP.md, marginBottom: 2 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: NEUTRAL.hair, paddingVertical: SP.sm },
  label: { width: 150, paddingRight: SP.md, fontSize: 8.5, color: NEUTRAL.inkSoft, fontFamily: FONT.display, fontWeight: 600 },
  value: { flex: 1, fontSize: 9.5, color: NEUTRAL.ink },
  line: { marginBottom: 2 },
  empty: { fontSize: 9, color: NEUTRAL.inkSoft, marginTop: SP.sm },
  addendum: { backgroundColor: NEUTRAL.surfaceAlt, padding: SP.md, marginTop: SP.sm, borderRadius: 4 },
  addMeta: { fontSize: 8, color: NEUTRAL.inkSoft, marginBottom: 2 },
});

export function HistoryPrintDoc({ data, brand }: { data: HistoryPrintData; brand?: ReportBrand | null }) {
  const n = data.entries.length;
  return (
    <Document title={`Atendimentos · ${data.patientName}`} author={data.clinicName} subject="Atendimentos do paciente" creator="VERTEXA">
      <ReportShell
        brand={brand}
        eyebrow="Atendimentos"
        patientName={data.patientName}
        subtitle={`${n} ${n === 1 ? "atendimento" : "atendimentos"} · ${data.periodText}`}
        identity={[
          { label: "Clínica", value: data.clinicName },
          { label: "Período", value: data.periodText },
          { label: "Atendimentos", value: String(n) },
          { label: "Emitido em", value: data.emittedAt },
        ]}
        clinicName={data.clinicName}
        emittedAt={data.emittedAt}
        footerLabel="Atendimentos"
      >
        {data.demoCount > 0 ? (
          <View style={st.demo}>
            <Text style={st.demoText}>
              DEMONSTRAÇÃO: {data.demoCount === 1 ? "1 atendimento é simulado" : `${data.demoCount} atendimentos são simulados`} (consulta fictícia), sem valor clínico.
            </Text>
          </View>
        ) : null}
        <SectionTitle title="Atendimentos" hint="do mais antigo ao mais recente" />
        {data.entries.map((e, i) => (
          <View key={i} style={st.entry}>
            <View style={st.entryHead} wrap={false}>
              <Text style={st.entryDate}>{e.startedAt}</Text>
              <Text style={st.entryMeta}>
                {present(e.professional) ? `Profissional: ${e.professional}` : ""}
                {e.model ? ` · ${e.model}` : ""}
                {e.finalizedAt ? ` · Finalizado em ${e.finalizedAt}` : ""}
                {e.demo ? " · DEMONSTRAÇÃO" : ""}
              </Text>
            </View>
            {e.sections.length === 0 ? <Text style={st.empty}>Nenhum campo do prontuário foi preenchido neste atendimento.</Text> : null}
            {e.sections.map((s) => (
              <View key={s.title}>
                <Text style={st.sectionTitle}>{s.title}</Text>
                {s.rows.map((r) => (
                  <View key={r.label} style={st.row} wrap={false}>
                    <Text style={st.label}>{r.label}</Text>
                    <View style={st.value}>
                      {r.lines.map((l, j) => (
                        <Text key={j} style={st.line}>
                          {r.lines.length > 1 ? `• ${l}` : l}
                        </Text>
                      ))}
                    </View>
                  </View>
                ))}
              </View>
            ))}
            {e.addenda.map((a, j) => (
              <View key={j} style={st.addendum} wrap={false}>
                <Text style={st.addMeta}>
                  {joinPresent(["Adendo", a.author, a.date])}
                </Text>
                <Text>{a.text}</Text>
              </View>
            ))}
          </View>
        ))}
      </ReportShell>
    </Document>
  );
}
