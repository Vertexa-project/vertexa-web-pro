/** PDF do pedido de exames (#2660 E3), no formato que a médica já usa: «SOLICITAÇÃO DE EXAME», clínica, data de emissão, profissional com registro,
 *  paciente e, por exame, o que solicita, a justificativa clínica, CID-10 e orientações. Um exame por página. Sem assinatura digital. */
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

import type { DocFull } from "@/lib/api/clinicalDocs";
import { cidLine, type IssuedExamBlock } from "@/lib/domain/examRequest";
import { dateTimeBR, isoDateBR } from "@/lib/domain/clinicalDocs";

export const EXAM_PDF_NOTICE = "Documento emitido pelo Vertexa, sem assinatura digital. Para valer como pedido assinado, emita pelo CFM/Memed.";

const s = StyleSheet.create({
  page: { paddingTop: 40, paddingBottom: 64, paddingHorizontal: 44, fontSize: 10.5, fontFamily: "Helvetica", color: "#111", lineHeight: 1.4 },
  title: { fontSize: 15, fontWeight: 700, textAlign: "center", letterSpacing: 1, marginBottom: 14 },
  row: { flexDirection: "row", justifyContent: "space-between", marginBottom: 6 },
  clinic: { fontSize: 11.5, fontWeight: 700, flexGrow: 1, paddingRight: 8 },
  right: { textAlign: "right" },
  lbl: { color: "#555" },
  box: { borderTopWidth: 0.7, borderBottomWidth: 0.7, borderColor: "#999", paddingVertical: 8, marginTop: 6, marginBottom: 14 },
  exam: { fontSize: 12, fontWeight: 700, marginBottom: 4 },
  body: { marginBottom: 10 },
  h: { fontWeight: 700, marginTop: 4, marginBottom: 2 },
  bullet: { flexDirection: "row", marginBottom: 2 },
  dot: { width: 12 },
  foot: { position: "absolute", bottom: 24, left: 44, right: 44, fontSize: 8, color: "#555", textAlign: "center" },
  sign: { marginTop: 18, fontSize: 10 },
});

export function ExamRequestPdf({ doc, blocks }: { doc: DocFull; blocks: IssuedExamBlock[] }) {
  const reg = [doc.professional.registry_number, doc.professional.specialty].filter(Boolean).join(" · ");
  return (
    <Document title={`Pedido de exames — ${doc.patient.name}`}>
      {blocks.map((b, i) => (
        <Page key={b.position} size="A4" style={s.page}>
          <View fixed>
            <Text style={s.title}>SOLICITAÇÃO DE EXAME</Text>
            <View style={s.row}>
              <Text style={s.clinic}>{doc.clinic_name}</Text>
              <Text style={s.right}>{`Data de emissão: ${isoDateBR(doc.signed_at)}`}</Text>
            </View>
            <View style={s.box}>
              <View style={s.row}>
                <Text>{`Dr(a). ${doc.professional.name}`}</Text>
                <Text style={s.right}>{reg}</Text>
              </View>
              <Text>{`Paciente: ${doc.patient.name}`}</Text>
            </View>
          </View>

          <Text style={s.exam}>{b.title}</Text>
          <Text style={s.body}>{b.requests}</Text>
          <Text style={s.h}>Justificativa clínica</Text>
          <Text style={s.body}>{b.justification}</Text>
          {b.cids.length ? (<><Text style={s.h}>CID-10</Text><Text style={s.body}>{cidLine(b.cids)}</Text></>) : null}
          {b.orientations.length ? (
            <View>
              <Text style={s.h}>Orientações para realização</Text>
              {b.orientations.map((o, k) => (<View key={k} style={s.bullet} wrap={false}><Text style={s.dot}>•</Text><Text style={{ flex: 1 }}>{o}</Text></View>))}
            </View>
          ) : null}
          <View style={s.sign} wrap={false}>
            <Text>{doc.professional.name}</Text>
            <Text style={s.lbl}>{reg}</Text>
          </View>

          <View style={s.foot} fixed>
            <Text>{EXAM_PDF_NOTICE}</Text>
            <Text>{`Emitido em ${dateTimeBR(doc.signed_at)} · Código ${doc.content_hash.slice(0, 16)} ${blocks.length > 1 ? ` · Parte ${i + 1} de ${blocks.length}` : ""}`}</Text>
          </View>
        </Page>
      ))}
    </Document>
  );
}
