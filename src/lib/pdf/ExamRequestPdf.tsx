/** PDF do pedido de exames (#2660 E3) na casca nova: «Solicitação de exame», clínica, data de emissão, profissional com registro, paciente e,
 *  por exame, o que solicita, a justificativa clínica, CID-10 e orientações. Um exame por página. Sem assinatura digital. */
import { Document, StyleSheet, View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import type { DocFull } from "@/lib/api/clinicalDocs";
import { cidLine, type IssuedExamBlock } from "@/lib/domain/examRequest";
import { dateTimeBR, isoDateBR } from "@/lib/domain/clinicalDocs";
import { docCode, fmtDateBR, present } from "./dataRules";
import { MetaStrip, PageShell, Section, Signature } from "./primitives";
import { FONT, TOKENS } from "./theme";

export const EXAM_PDF_NOTICE = "Documento emitido pelo Vertexa, sem assinatura digital. Para valer como pedido assinado, emita pelo CFM/Memed.";

const s = StyleSheet.create({
  h: { fontFamily: FONT.mono, fontSize: 7.2, letterSpacing: 0.6, textTransform: "uppercase", color: TOKENS.muted, marginTop: 10, marginBottom: 3 },
  body: { fontSize: 10, lineHeight: 1.5 },
  bullet: { flexDirection: "row", marginBottom: 2 },
  dot: { width: 12, fontSize: 10 },
});

export function ExamRequestPdf({ doc, blocks }: { doc: DocFull; blocks: IssuedExamBlock[] }) {
  const code = docCode(doc.content_hash);
  return (
    <Document title={`Pedido de exames · ${doc.patient.name}`} author={doc.clinic_name} creator="VERTEXA">
      {blocks.map((b, i) => (
        <PageShell
          key={b.position}
          paper="white"
          header={{ clinicName: doc.clinic_name, specialty: doc.professional.specialty, code, typeLabel: "Solicitação de exame", dateLabel: fmtDateBR(doc.signed_at) ?? isoDateBR(doc.signed_at) }}
          footer={{ professional: doc.professional.name, registry: doc.professional.registry_number, emittedAt: `${dateTimeBR(doc.signed_at)}${blocks.length > 1 ? ` · Parte ${i + 1} de ${blocks.length}` : ""}`, clinicName: doc.clinic_name }}
        >
          <MetaStrip
            paper="white"
            items={[
              { label: "Paciente", value: doc.patient.name },
              { label: "Profissional", value: doc.professional.name },
              { label: "Registro", value: doc.professional.registry_number ?? "" },
              { label: "Emissão", value: isoDateBR(doc.signed_at) },
            ]}
          />
          <Section title={b.title} />
          {present(b.requests) ? <Text style={s.body}>{b.requests}</Text> : null}
          {present(b.justification) ? (<><Text style={s.h}>Justificativa clínica</Text><Text style={s.body}>{b.justification}</Text></>) : null}
          {b.cids.length ? (<><Text style={s.h}>CID-10</Text><Text style={s.body}>{cidLine(b.cids)}</Text></>) : null}
          {b.orientations.length ? (
            <View>
              <Text style={s.h}>Orientações para realização</Text>
              {b.orientations.map((o, k) => (<View key={k} style={s.bullet} wrap={false}><Text style={s.dot}>·</Text><Text style={[s.body, { flex: 1 }]}>{o}</Text></View>))}
            </View>
          ) : null}
          <Signature name={doc.professional.name} registry={doc.professional.registry_number} specialty={doc.professional.specialty} code={code} signedAt={dateTimeBR(doc.signed_at)} notice={EXAM_PDF_NOTICE} />
        </PageShell>
      ))}
    </Document>
  );
}
