/** PDF "Imprimir atendimentos": vários atendimentos seguidos, no mesmo padrão do prontuário do cliente (Quadro #3180): papel branco, título
 *  com número do documento, painéis-resumo e, por atendimento, cabeçalho com data, profissional e modelo seguido das seções numeradas. */
import { View } from "@react-pdf/renderer";

import { Text } from "./pdfText";
import { docCode, joinPresent, present } from "./dataRules";
import { Document, Mosaic, Note, Panel, ReportShell, type ReportBrand } from "./primitives";
import { MonoLabel } from "./blocks";
import { DocTitle } from "./EncounterReport";
import { RecordSections } from "./recordBlocks";
import { FONT, RADIUS, SP, TOKENS } from "./theme";
import { useBrand } from "./primitives";
import type { HistoryPrintData } from "./historyPrintModel";

const L = (x: object): never => ({ lineHeight: 1.3, ...x }) as never;

function EntryHead({ n, e }: { n: number; e: HistoryPrintData["entries"][number] }) {
  const brand = useBrand();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: TOKENS.panel, borderRadius: RADIUS.md, paddingVertical: 8, paddingHorizontal: 12 }} wrap={false} minPresenceAhead={90}>
      <View>
        <Text style={L({ fontFamily: FONT.mono, fontSize: 7, color: brand.brandInk })}>{`ATENDIMENTO ${String(n).padStart(2, "0")}`}</Text>
        <Text style={L({ fontSize: 11.5, marginTop: 2 })}>{e.startedAt}</Text>
        <Text style={L({ fontSize: 8.2, color: TOKENS.muted })}>{joinPresent([present(e.professional) ? `Profissional: ${e.professional}` : null, e.model, e.finalizedAt ? `Finalizado em ${e.finalizedAt}` : null, e.demo ? "DEMONSTRAÇÃO" : null])}</Text>
      </View>
    </View>
  );
}

export function HistoryPrintDoc({ data, brand }: { data: HistoryPrintData; brand?: ReportBrand | null }) {
  const n = data.entries.length;
  const code = docCode(["Atendimentos", data.patientName, data.periodText, data.emittedAt, data.clinicName].join("|"));
  return (
    <Document title={`Atendimentos · ${data.patientName}`} author={data.clinicName} subject="Atendimentos do paciente" creator="VERTEXA">
      <ReportShell
        brand={brand}
        paper="white"
        hero={false}
        eyebrow="Atendimentos"
        patientName={data.patientName}
        identity={[]}
        clinicName={data.clinicName}
        emittedAt={data.emittedAt}
        code={code}
        footerLabel="Atendimentos"
      >
        <DocTitle tag="Histórico de atendimentos" title="Atendimentos" subtitle={data.patientName} code={code} />
        <View style={{ marginTop: SP.lg }}>
          <Mosaic cols={3}>
            <Panel tone="hero" label="Atendimentos">
              <View style={{ marginTop: SP.sm }}>
                <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: 24, color: TOKENS.white })}>{String(n)}</Text>
              </View>
            </Panel>
            <Panel tone="gray" label="Período">
              <Text style={L({ fontSize: 9, fontWeight: 500, marginTop: 4 })}>{data.periodText}</Text>
            </Panel>
            <Panel tone="gray" label="Emitido em">
              <Text style={L({ fontFamily: FONT.mono, fontSize: 8.8, marginTop: 4 })}>{data.emittedAt}</Text>
            </Panel>
          </Mosaic>
        </View>
        {data.demoCount > 0 ? (
          <View style={{ marginTop: SP.md }}>
            <Note>{`DEMONSTRAÇÃO: ${data.demoCount === 1 ? "1 atendimento é simulado" : `${data.demoCount} atendimentos são simulados`} (consulta fictícia), sem valor clínico.`}</Note>
          </View>
        ) : null}
        <View style={{ marginTop: SP.md }}>
          <MonoLabel>Do mais antigo ao mais recente</MonoLabel>
        </View>
        {data.entries.map((e, i) => (
          <View key={i} style={{ marginTop: SP.lg }}>
            <EntryHead n={i + 1} e={e} />
            {e.sections.length === 0 ? <Text style={L({ fontSize: 9, color: TOKENS.muted, marginTop: SP.sm })}>Nenhum campo do prontuário foi preenchido neste atendimento.</Text> : <RecordSections sections={e.sections} />}
            {e.addenda.map((a, j) => (
              <View key={j} style={{ marginTop: 3 }} wrap={false}>
                <Note>{`${joinPresent(["Adendo", a.author, a.date]) ?? ""}: ${a.text}`}</Note>
              </View>
            ))}
          </View>
        ))}
      </ReportShell>
    </Document>
  );
}
