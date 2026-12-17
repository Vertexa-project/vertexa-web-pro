/** PDF do pedido de exames (#2660 E3) na casca nova: «Solicitação de exame», clínica, data de emissão, profissional com registro, paciente e,
 *  por exame, o que solicita, a justificativa clínica, CID-10 e orientações. Um exame por página. Sem assinatura digital. */
import { Document, StyleSheet, View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import type { DocFull } from "@/lib/api/clinicalDocs";
import type { IssuedExamBlock } from "@/lib/domain/examRequest";
import { dateTimeBR, isoDateBR } from "@/lib/domain/clinicalDocs";
import { docCode, fmtDateBR, present } from "./dataRules";
import { MetaStrip, PageShell, Section, Signature, type ReportBrand } from "./primitives";
import { FONT, TOKENS } from "./theme";

export const EXAM_PDF_NOTICE = "Documento emitido pelo Vertexa, sem assinatura digital. Para valer como pedido assinado, emita pelo CFM/Memed.";

// Espaçamento enxuto: um pedido de tamanho normal cabe com a assinatura na 1ª página.
const s = StyleSheet.create({
  h: { fontFamily: FONT.mono, fontSize: 7.2, letterSpacing: 0.6, textTransform: "uppercase", color: TOKENS.muted, marginTop: 8, marginBottom: 2 },
  body: { fontSize: 9.4, lineHeight: 1.4 },
  bullet: { flexDirection: "row", marginBottom: 1 },
  dot: { width: 10, fontSize: 9.4 },
});

/** Últimas orientações que vão junto da assinatura quando o conteúdo não cabe: a assinatura nunca fica sozinha numa página. */
const TAIL_WITH_SIGNATURE = 2;

export function ExamRequestPdf({ doc, blocks, brand = null }: { doc: DocFull; blocks: IssuedExamBlock[]; brand?: ReportBrand | null }) {
  const code = docCode(doc.content_hash);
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
          {b.cids.length ? (<><Text style={s.h}>CID-10</Text><Text style={s.body}>{b.cids.map((c) => (present(c.label) ? `${c.code} · ${c.label}` : c.code)).join("; ")}</Text></>) : null}
          {b.orientations.length ? (
            <View>
              <Text style={s.h}>Orientações para realização</Text>
              {b.orientations.slice(0, Math.max(0, b.orientations.length - TAIL_WITH_SIGNATURE)).map((o, k) => (<View key={k} style={s.bullet} wrap={false}><Text style={s.dot}>·</Text><Text style={[s.body, { flex: 1 }]}>{o}</Text></View>))}
            </View>
          ) : null}
          {/* Fim do pedido: últimas orientações + assinatura num bloco só (não quebra; se não couber, vai tudo junto para a página seguinte). */}
          <View wrap={false}>
            {b.orientations.slice(Math.max(0, b.orientations.length - TAIL_WITH_SIGNATURE)).map((o, k) => (<View key={k} style={s.bullet}><Text style={s.dot}>·</Text><Text style={[s.body, { flex: 1 }]}>{o}</Text></View>))}
            <Signature compact name={doc.professional.name} registry={doc.professional.registry_number} specialty={doc.professional.specialty} code={code} signedAt={dateTimeBR(doc.signed_at)} notice={EXAM_PDF_NOTICE} />
          </View>
        </PageShell>
      ))}
    </Document>
  );
}
