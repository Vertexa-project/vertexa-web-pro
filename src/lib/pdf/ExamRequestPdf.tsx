/** PDF do pedido de exames (#2660 E3) na casca nova: «Solicitação de exame», clínica, data de emissão, profissional com registro, paciente e,
 *  por exame, o que solicita, a justificativa clínica, CID-10 e orientações. Na saída: uma folha por exame ou tudo junto. Sem assinatura digital. */
import { Document, StyleSheet, View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import type { DocFull } from "@/lib/api/clinicalDocs";
import type { IssuedExamBlock } from "@/lib/domain/examRequest";
import { dateTimeBR, isoDateBR } from "@/lib/domain/clinicalDocs";
import { brtDay, docCode, fmtDateBR, hashGroups, present } from "./dataRules";
import { PageShell, Signature, useBrand, type ReportBrand } from "./primitives";
import { MonoLabel } from "./blocks";
import { PatientPanels, TextBox } from "./clinicalBlocks";
import { DocTitle } from "./EncounterReport";
import { FONT, RADIUS, SP, TOKENS } from "./theme";

export const EXAM_PDF_NOTICE = "Documento emitido pelo Vertexa, sem assinatura digital. Para valer como pedido assinado, emita pelo CFM/Memed.";

// Espaçamento enxuto: um pedido de tamanho normal cabe com a assinatura na 1ª página.
const s = StyleSheet.create({
  body: { fontSize: 9.4, lineHeight: 1.45 },
});

/** Últimas orientações que vão junto da assinatura quando o conteúdo não cabe: a assinatura nunca fica sozinha numa página. */
const TAIL_WITH_SIGNATURE = 2;

function Bullet({ text }: { text: string }) {
  const brand = useBrand();
  return (
    <View style={{ flexDirection: "row", marginTop: 3 }} wrap={false}>
      <View style={{ width: 4, height: 4, backgroundColor: brand.brand, marginRight: 7, marginTop: 4 }} />
      <Text style={[s.body, { flex: 1 }]}>{text}</Text>
    </View>
  );
}

export type ExamLayout = "separate" | "together";

/** Exame curto vai inteiro para a mesma folha; o que passa disso pode quebrar entre linhas (senão não caberia em folha nenhuma). */
const KEEP_WHOLE_CHARS = 1400;
const fitsWhole = (b: IssuedExamBlock): boolean => b.requests.length + b.justification.length + b.orientations.join("").length + b.orientations.length * 80 <= KEEP_WHOLE_CHARS;

/** O que é solicitado, justificativa + CID e orientações (menos as que descem junto da assinatura). */
function ExamContent({ b, held }: { b: IssuedExamBlock; held: number }) {
  return (
    <>
      {present(b.requests) ? (
        <TextBox label="Exame solicitado">
          <Text style={[s.body, { fontSize: 10 }]}>{b.requests}</Text>
        </TextBox>
      ) : null}
      {present(b.justification) || b.cids.length > 0 ? (
        <View style={{ flexDirection: "row", marginTop: 3 }} wrap={false}>
          {present(b.justification) ? (
            <View style={{ flex: 1, backgroundColor: TOKENS.panel, borderRadius: RADIUS.md, padding: 13 }}>
              <MonoLabel>Justificativa clínica</MonoLabel>
              <Text style={[s.body, { marginTop: 5 }]}>{b.justification}</Text>
            </View>
          ) : null}
          {b.cids.length > 0 ? (
            <View style={{ width: 140, marginLeft: present(b.justification) ? 3 : 0, backgroundColor: TOKENS.inverse, borderRadius: RADIUS.md, padding: 13 }}>
              <MonoLabel color={TOKENS.white}>CID-10</MonoLabel>
              {b.cids.map((c, k) => (
                <View key={k} style={{ marginTop: k === 0 ? 5 : 6 }}>
                  <Text style={{ fontFamily: FONT.mono, fontSize: 15, lineHeight: 1.1, color: TOKENS.white }}>{c.code}</Text>
                  {present(c.label) ? <Text style={{ fontSize: 7.4, lineHeight: 1.3, color: TOKENS.white }}>{c.label}</Text> : null}
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
      {b.orientations.length ? (
        <View style={{ marginTop: SP.lg }}>
          <MonoLabel>Orientações para realização</MonoLabel>
          {b.orientations.slice(0, Math.max(0, b.orientations.length - held)).map((o, k) => (
            <Bullet key={k} text={o} />
          ))}
        </View>
      ) : null}
    </>
  );
}

export function ExamRequestPdf({ doc, blocks, brand = null, layout = "separate" }: { doc: DocFull; blocks: IssuedExamBlock[]; brand?: ReportBrand | null; layout?: ExamLayout }) {
  const code = docCode(doc.content_hash);
  const day = brtDay(doc.signed_at);
  const header = { clinicName: doc.clinic_name, specialty: doc.professional.specialty, code, typeLabel: "Solicitação de exame", dateLabel: fmtDateBR(doc.signed_at) ?? isoDateBR(doc.signed_at) };
  const footer = (part: string) => ({ professional: doc.professional.name, registry: doc.professional.registry_number, emittedAt: `${dateTimeBR(doc.signed_at)}${part}`, clinicName: doc.clinic_name });
  const patient = <PatientPanels name={doc.patient.name} birthIso={doc.patient.birth_date} refIso={day} emission={isoDateBR(doc.signed_at)} />;
  // Fim do pedido: últimas orientações + assinatura num bloco só (não quebra; se não couber, vai tudo junto para a página seguinte).
  const ending = (last: IssuedExamBlock) => (
    <View wrap={false}>
      {last.orientations.slice(Math.max(0, last.orientations.length - TAIL_WITH_SIGNATURE)).map((o, k) => (
        <Bullet key={k} text={o} />
      ))}
      <Signature compact name={doc.professional.name} registry={doc.professional.registry_number} specialty={doc.professional.specialty} code={code} hash={hashGroups(doc.content_hash)} signedAt={dateTimeBR(doc.signed_at)} notice={EXAM_PDF_NOTICE} />
    </View>
  );
  const last = blocks[blocks.length - 1];
  return (
    <Document title={`Pedido de exames · ${doc.patient.name}`} author={doc.clinic_name} creator="VERTEXA">
      {layout === "together" && blocks.length > 1 && last ? (
        <PageShell paper="white" brand={brand} header={header} footer={footer("")}>
          <DocTitle tag="Solicitação de exame" title="Pedido de exames" subtitle={null} code={code} />
          {patient}
          {blocks.map((b, i) => (
            <View key={b.position} wrap={!fitsWhole(b)} style={{ marginTop: SP.lg }}>
              <Text style={{ fontSize: 12, marginBottom: 3 }} minPresenceAhead={90}>{`${i + 1}. ${b.title}`}</Text>
              <ExamContent b={b} held={i === blocks.length - 1 ? TAIL_WITH_SIGNATURE : 0} />
            </View>
          ))}
          {ending(last)}
        </PageShell>
      ) : blocks.map((b, i) => {
        const part = blocks.length > 1 ? ` · Parte ${i + 1} de ${blocks.length}` : "";
        return (
          <PageShell key={b.position} paper="white" brand={brand} header={header} footer={footer(part)}>
            <DocTitle tag={`Solicitação de exame${part}`} title={b.title} subtitle={null} code={code} />
            {patient}
            <ExamContent b={b} held={TAIL_WITH_SIGNATURE} />
            {ending(b)}
          </PageShell>
        );
      })}
    </Document>
  );
}
