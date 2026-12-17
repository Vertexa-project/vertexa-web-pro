/**
 * PDF do atendimento finalizado (prontuário), no modelo 07 do cliente (Quadro #3180): papel branco, título com número do documento,
 * painéis de atendimento (duração), início, finalizado e profissional, seções numeradas e assinatura com o código do documento.
 */
import { View } from "@react-pdf/renderer";

import { Text } from "./pdfText";
import { docCode, present } from "./dataRules";
import { Document, Mosaic, Note, Panel, ReportShell, Signature, type ReportBrand } from "./primitives";
import { MonoLabel } from "./blocks";
import { minutesBetween, RecordSections } from "./recordBlocks";
import { FONT, RADIUS, SP, TOKENS, TYPE } from "./theme";
import type { EncounterPdfData } from "@/lib/clinical/pdfModel";
import { useBrand } from "./primitives";

const L = (x: object): never => ({ lineHeight: 1.3, ...x }) as never;

/** Etiqueta mono + título 30 pt + subtítulo + número do documento (cabeçalho do documento clínico, no lugar do bloco laranja). */
export function DocTitle({ tag, title, subtitle, code }: { tag: string; title: string; subtitle?: string | null; code: string }) {
  return (
    <View style={{ marginTop: SP.md }}>
      <View style={{ alignSelf: "flex-start", backgroundColor: TOKENS.panel, borderRadius: RADIUS.sm, paddingVertical: 3, paddingHorizontal: 7 }}>
        <Text style={L({ fontFamily: FONT.mono, fontSize: 6.6, letterSpacing: 6.6 * 0.08, textTransform: "uppercase", color: TOKENS.inverse })}>{tag}</Text>
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: SP.sm }}>
        <View style={{ flex: 1 }}>
          <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: TYPE.name, lineHeight: 1.05, letterSpacing: -TYPE.name * 0.03 })}>{title}</Text>
          {present(subtitle) ? <Text style={L({ fontSize: 8.6, color: TOKENS.muted, marginTop: 3 })}>{subtitle}</Text> : null}
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <MonoLabel>Nº</MonoLabel>
          <Text style={L({ fontFamily: FONT.mono, fontSize: 8, letterSpacing: 0.6 })}>{code.replace(/^VTX-/, "")}</Text>
        </View>
      </View>
    </View>
  );
}

function DurationPanels({ data }: { data: EncounterPdfData }) {
  const min = minutesBetween(data.startedAt, data.finalizedAt);
  const split = (s: string | null): [string, string] => {
    const m = /^(\d{2}\/\d{2}\/\d{4})\D*(\d{2}:\d{2})?/.exec(s ?? "");
    return [m?.[1] ?? s ?? "", m?.[2] ?? ""];
  };
  const [d0, t0] = split(data.startedAt);
  const [d1, t1] = split(data.finalizedAt);
  const reg = data.professional.find((p) => /registro|crm/i.test(p.label))?.value ?? "";
  return (
    <View style={{ marginTop: SP.lg }}>
      <Mosaic cols={4}>
        <Panel tone="hero" label="Atendimento">
          <View style={{ marginTop: SP.sm }}>
            <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: 24, color: TOKENS.white })}>{min != null ? `${min} min` : d0}</Text>
          </View>
        </Panel>
        <Panel tone="gray" label="Início">
          <Text style={L({ fontFamily: FONT.mono, fontSize: 8.8, marginTop: 4 })}>{d0}</Text>
          {t0 ? <Text style={L({ fontFamily: FONT.mono, fontSize: 7.4, color: TOKENS.muted })}>{t0}</Text> : null}
        </Panel>
        {data.finalizedAt ? (
          <Panel tone="gray" label="Finalizado">
            <Text style={L({ fontFamily: FONT.mono, fontSize: 8.8, marginTop: 4 })}>{d1}</Text>
            {t1 ? <Text style={L({ fontFamily: FONT.mono, fontSize: 7.4, color: TOKENS.muted })}>{t1}</Text> : null}
          </Panel>
        ) : null}
        <Panel tone="gray" label="Profissional">
          <Text style={L({ fontSize: 9, fontWeight: 500, marginTop: 4 })}>{data.professionalName}</Text>
          {present(reg) ? <Text style={L({ fontFamily: FONT.mono, fontSize: 7, color: TOKENS.muted })}>{reg}</Text> : null}
        </Panel>
      </Mosaic>
    </View>
  );
}

function Addenda({ data }: { data: EncounterPdfData }) {
  const brand = useBrand();
  if (data.addenda.length === 0) return null;
  return (
    <View style={{ marginTop: SP.lg }}>
      <MonoLabel>Adendos · correções posteriores à finalização</MonoLabel>
      {data.addenda.map((a, i) => (
        <View key={i} style={{ backgroundColor: brand.brandSoft, borderRadius: RADIUS.md, padding: 10, marginTop: 3 }} wrap={false}>
          <Text style={L({ fontSize: 7.8, color: TOKENS.muted })}>{[a.author, a.date].filter(present).join(" · ")}</Text>
          <Text style={L({ fontSize: 9, marginTop: 2 })}>{a.text}</Text>
        </View>
      ))}
    </View>
  );
}

export function EncounterReportDoc({ data, brand }: { data: EncounterPdfData; brand?: ReportBrand | null }) {
  const code = docCode(["Prontuário", data.patientName, data.startedAt, data.clinicName].join("|"));
  const reg = data.professional.filter((p) => p.label !== "Nome" && present(p.value)).map((p) => p.value).join(" · ");
  return (
    <Document title={`Prontuário · ${data.patientName}`} author={data.clinicName} subject="Prontuário do atendimento" creator="VERTEXA">
      <ReportShell
        brand={brand}
        paper="white"
        hero={false}
        eyebrow="Prontuário"
        patientName={data.patientName}
        identity={[]}
        clinicName={data.clinicName}
        emittedAt={data.emittedAt}
        professional={data.professionalName}
        registry={reg || null}
        code={code}
        footerLabel="Prontuário"
      >
        <DocTitle tag="Prontuário do atendimento" title="Prontuário" subtitle={data.patientName} code={code} />
        {data.demo ? (
          <View style={{ marginTop: SP.md }}>
            <Note>DEMONSTRAÇÃO: conteúdo simulado (consulta fictícia), sem valor clínico.</Note>
          </View>
        ) : null}
        <DurationPanels data={data} />
        <RecordSections sections={data.sections} />
        <Addenda data={data} />
        <Signature name={data.professionalName} registry={reg || null} code={code} signedAt={data.finalizedAt ?? data.emittedAt} notice={`Atendimento de ${data.startedAt}`} />
      </ReportShell>
    </Document>
  );
}
