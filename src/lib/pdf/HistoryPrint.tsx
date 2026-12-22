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

/** Linhas de prontuário por bloco de páginas. O react-pdf refaz o layout de TUDO o que falta a cada quebra de página: num bloco só, o tempo cresce
 *  com o quadrado do tamanho (20 páginas levavam ~10 s). Em blocos, cresce em linha reta; atendimentos curtos continuam na mesma página. */
const ROWS_PER_GROUP = 40;
export function groupEntries(entries: HistoryPrintData["entries"]): Array<Array<{ e: HistoryPrintData["entries"][number]; n: number }>> {
  const out: Array<Array<{ e: HistoryPrintData["entries"][number]; n: number }>> = [[]];
  let rows = 0;
  entries.forEach((e, i) => {
    const size = 2 + e.addenda.length + e.sections.reduce((t, x) => t + 1 + x.rows.length, 0);
    if (rows > 0 && rows + size > ROWS_PER_GROUP) {
      out.push([]);
      rows = 0;
    }
    out[out.length - 1]!.push({ e, n: i + 1 });
    rows += size;
  });
  return out;
}

export function HistoryPrintDoc({ data, brand }: { data: HistoryPrintData; brand?: ReportBrand | null }) {
  const n = data.entries.length;
  const code = docCode(["Atendimentos", data.patientName, data.periodText, data.emittedAt, data.clinicName].join("|"));
  const groups = groupEntries(data.entries);
  const shell = { brand, paper: "white" as const, hero: false, eyebrow: "Atendimentos", patientName: data.patientName, identity: [], clinicName: data.clinicName, emittedAt: data.emittedAt, code, footerLabel: "Atendimentos" };
  const cover = (
    <>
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
    </>
  );
  return (
    <Document title={`Atendimentos · ${data.patientName}`} author={data.clinicName} subject="Atendimentos do paciente" creator="VERTEXA">
      {groups.map((g, gi) => (
        <ReportShell key={gi} {...shell}>
          {gi === 0 ? cover : null}
          {g.map(({ e, n: k }) => (
            <View key={k} style={{ marginTop: SP.lg }}>
              <EntryHead n={k} e={e} />
              {e.sections.length === 0 ? <Text style={L({ fontSize: 9, color: TOKENS.muted, marginTop: SP.sm })}>Nenhum campo do prontuário foi preenchido neste atendimento.</Text> : <RecordSections sections={e.sections} />}
              {e.addenda.map((a, j) => (
                <View key={j} style={{ marginTop: 3 }} wrap={false}>
                  <Note>{`${joinPresent(["Adendo", a.author, a.date]) ?? ""}: ${a.text}`}</Note>
                </View>
              ))}
            </View>
          ))}
        </ReportShell>
      ))}
    </Document>
  );
}
