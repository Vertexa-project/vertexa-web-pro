/** PDF dos documentos ao paciente (#2570 E7): cabeçalho com a marca da clínica (logo, nome, endereço e telefone da profissional), título, texto revisado,
 *  local e data, linha de assinatura com nome e registro. Sem faixa de demonstração: o documento é emitido pela própria clínica, sem assinatura digital. */
import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

import type { DocFull } from "@/lib/api/clinicalDocs";
import type { PdocHeader } from "@/lib/api/patientDocs";
import { dateTimeBR, isoDateBR } from "@/lib/domain/clinicalDocs";
import type { ReportBrand } from "./primitives";

export const PATIENT_DOC_NOTICE = "Documento emitido pelo Vertexa em nome da clínica e da profissional, sem assinatura digital.";
const ACCENT = "#111111";

const s = StyleSheet.create({
  page: { paddingTop: 40, paddingBottom: 64, paddingHorizontal: 48, fontSize: 11.5, fontFamily: "Helvetica", color: "#111", lineHeight: 1.55 },
  head: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  clinic: { fontSize: 14, fontWeight: 700 },
  meta: { fontSize: 9, color: "#444", lineHeight: 1.4 },
  rule: { height: 2, marginTop: 8, marginBottom: 26 },
  title: { fontSize: 15, fontWeight: 700, textAlign: "center", letterSpacing: 1, textTransform: "uppercase", marginBottom: 22 },
  body: { textAlign: "justify", marginBottom: 20 },
  inval: { color: "#b91c1c", fontWeight: 700, marginBottom: 10, textAlign: "center" },
  when: { marginTop: 8, marginBottom: 6 },
  sign: { marginTop: 56, alignItems: "center" },
  line: { width: 260, borderTopWidth: 0.8, borderTopColor: "#111", marginBottom: 3 },
  small: { fontSize: 9, color: "#444" },
  foot: { position: "absolute", bottom: 26, left: 48, right: 48, fontSize: 8, color: "#555", textAlign: "center" },
});

export function PatientDocumentPdf({ doc, header, brand }: { doc: DocFull; header: PdocHeader | null; brand: ReportBrand | null }) {
  const reg = [doc.professional.registry_number, doc.professional.specialty].filter(Boolean).join(" · ");
  const contact = [header?.professional_address, header?.professional_phone ? `Tel. ${header.professional_phone}` : ""].filter(Boolean).join(" · ");
  return (
    <Document title={`${doc.title} — ${doc.patient.name}`}>
      <Page size="A4" style={s.page}>
        <View style={s.head}>
          {brand?.logoUri ? <Image src={brand.logoUri} style={{ height: 38, maxWidth: 110, objectFit: "contain", marginRight: 12 }} /> : null}
          <View style={{ flex: 1 }}>
            <Text style={s.clinic}>{doc.clinic_name}</Text>
            {contact ? <Text style={s.meta}>{contact}</Text> : null}
          </View>
        </View>
        <View style={[s.rule, { backgroundColor: brand?.color || ACCENT }]} />
        <Text style={s.title}>{doc.title}</Text>
        {doc.invalidated ? <Text style={s.inval}>{`DOCUMENTO INVALIDADO em ${dateTimeBR(doc.invalidated_at)}`}</Text> : null}
        <Text style={s.body}>{doc.content}</Text>
        <Text style={s.when}>{`${header?.place ? `${header.place}, ` : ""}${isoDateBR(brtDate(doc.signed_at))}.`}</Text>
        <View style={s.sign} wrap={false}>
          <View style={s.line} />
          <Text>{doc.professional.name}</Text>
          {reg ? <Text style={s.small}>{reg}</Text> : null}
        </View>
        <Text style={s.foot} fixed>{`${PATIENT_DOC_NOTICE} · Emitido em ${dateTimeBR(doc.signed_at)} · Código ${doc.content_hash.slice(0, 16)}`}</Text>
      </Page>
    </Document>
  );
}

/** Data (yyyy-mm-dd) de um instante, no fuso de Brasília. */
function brtDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}
