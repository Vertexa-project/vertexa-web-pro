/** PDF do pedido de exames (#2660 E3) na casca nova: «Solicitação de exame», clínica, data de emissão, profissional com registro, paciente e,
 *  por exame, o que solicita, a justificativa clínica, CID-10 e orientações. Um exame por página. Sem assinatura digital. */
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

export function ExamRequestPdf({ doc, blocks, brand = null }: { doc: DocFull; blocks: IssuedExamBlock[]; brand?: ReportBrand | null }) {
  const code = docCode(doc.content_hash);
  const day = brtDay(doc.signed_at);
  return (
    <Document title={`Pedido de exames · ${doc.patient.name}`} author={doc.clinic_name} creator="VERTEXA">
      {blocks.map((b, i) => (
        <PageShell
          key={b.position}
          paper="white"
          brand={brand}
          header={{ clinicName: doc.clinic_name, specialty: doc.professional.specialty, code, typeLabel: "Solicitação de exame", dateLabel: fmtDateBR(doc.signed_at) ?? isoDateBR(doc.signed_at) }}
          footer={{ professional: doc.professional.name, registry: doc.professional.registry_number, emittedAt: `${dateTimeBR(doc.signed_at)}${blocks.length > 1 ? ` · Parte ${i + 1} de ${blocks.length}` : ""}`, clinicName: doc.clinic_name }}
        >
          <DocTitle tag={`Solicitação de exame${blocks.length > 1 ? ` · Parte ${i + 1} de ${blocks.length}` : ""}`} title={b.title} subtitle={null} code={code} />
          <PatientPanels name={doc.patient.name} birthIso={doc.patient.birth_date} refIso={day} emission={isoDateBR(doc.signed_at)} />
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
              {b.orientations.slice(0, Math.max(0, b.orientations.length - TAIL_WITH_SIGNATURE)).map((o, k) => (
                <Bullet key={k} text={o} />
              ))}
            </View>
          ) : null}
          {/* Fim do pedido: últimas orientações + assinatura num bloco só (não quebra; se não couber, vai tudo junto para a página seguinte). */}
          <View wrap={false}>
            {b.orientations.slice(Math.max(0, b.orientations.length - TAIL_WITH_SIGNATURE)).map((o, k) => (
              <Bullet key={k} text={o} />
            ))}
            <Signature compact name={doc.professional.name} registry={doc.professional.registry_number} specialty={doc.professional.specialty} code={code} hash={hashGroups(doc.content_hash)} signedAt={dateTimeBR(doc.signed_at)} notice={EXAM_PDF_NOTICE} />
          </View>
        </PageShell>
      ))}
    </Document>
  );
}
