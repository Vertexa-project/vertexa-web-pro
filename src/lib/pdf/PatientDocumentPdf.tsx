/** PDF dos documentos ao paciente (#2570 E7) na casca nova: cabeçalho com a marca da clínica (logo, nome, endereço e telefone da profissional),
 *  título, texto revisado, local e data, assinatura com o código do documento. Sem faixa de demonstração: o documento é emitido pela própria clínica,
 *  sem assinatura digital. */
import { Document, StyleSheet, View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import type { DocFull } from "@/lib/api/clinicalDocs";
import type { PdocHeader } from "@/lib/api/patientDocs";
import { dateTimeBR, isoDateBR } from "@/lib/domain/clinicalDocs";
import { docCode, fmtDateBR, joinPresent, present } from "./dataRules";
import { Note, PageShell, Paragraphs, Section, Signature, type ReportBrand } from "./primitives";
import { TOKENS } from "./theme";

export const PATIENT_DOC_NOTICE = "Documento emitido pelo Vertexa em nome da clínica e da profissional, sem assinatura digital.";

const s = StyleSheet.create({
  contact: { fontSize: 8.4, color: TOKENS.muted, marginTop: -6, marginBottom: 6 },
  body: { fontSize: 11, lineHeight: 1.6, textAlign: "justify" },
  when: { fontSize: 10, marginTop: 6 },
});

export function PatientDocumentPdf({ doc, header, brand }: { doc: DocFull; header: PdocHeader | null; brand: ReportBrand | null }) {
  const contact = joinPresent([header?.professional_address, header?.professional_phone ? `Tel. ${header.professional_phone}` : ""]);
  const code = docCode(doc.content_hash);
  const day = brtDate(doc.signed_at);
  return (
    <Document title={`${doc.title} · ${doc.patient.name}`} author={doc.clinic_name} creator="VERTEXA">
      <PageShell
        paper="white"
        brand={brand}
        header={{ clinicName: doc.clinic_name, specialty: doc.professional.specialty, code, typeLabel: "Declaração", dateLabel: fmtDateBR(day) ?? "" }}
        footer={{ professional: doc.professional.name, registry: doc.professional.registry_number, emittedAt: dateTimeBR(doc.signed_at), clinicName: doc.clinic_name }}
      >
        <Section title={doc.title} />
        {contact ? <Text style={s.contact}>{contact}</Text> : null}
        {doc.invalidated ? <Note>{`Documento invalidado em ${dateTimeBR(doc.invalidated_at)}.`}</Note> : null}
        <View style={{ marginTop: 6, marginBottom: 14 }}><Paragraphs text={doc.content} style={s.body} gap={8} /></View>
        <View wrap={false}>
          <Text style={s.when}>{`${present(header?.place) ? `${header?.place}, ` : ""}${isoDateBR(day)}.`}</Text>
          <Signature name={doc.professional.name} registry={doc.professional.registry_number} specialty={doc.professional.specialty} code={code} signedAt={dateTimeBR(doc.signed_at)} notice={PATIENT_DOC_NOTICE} />
        </View>
      </PageShell>
    </Document>
  );
}

/** Data (yyyy-mm-dd) de um instante, no fuso de Brasília. */
function brtDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}
