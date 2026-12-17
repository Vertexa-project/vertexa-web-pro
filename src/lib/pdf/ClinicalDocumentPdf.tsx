/** PDF do documento clínico (Entrega 9) na casca nova: papel branco, cabeçalho com a clínica, assinatura com o código do documento.
 *  Documento de demonstração leva a faixa «DEMONSTRAÇÃO · sem validade legal» em todas as páginas e marca d'água. */
import { Document, StyleSheet, View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import { DEMO_BADGE, DOC_TYPE_LABEL, dateTimeBR, formatCpf, isoDateBR } from "@/lib/domain/clinicalDocs";
import type { DocFull } from "@/lib/api/clinicalDocs";
import { cleanGenerated, docCode, fmtDateBR, joinPresent, present } from "./dataRules";
import { MetaStrip, PageShell, Note, Paragraphs, Section, Signature, Table, type ReportBrand } from "./primitives";
import { FONT, TOKENS } from "./theme";

const s = StyleSheet.create({
  // Faixa em fluxo (logo abaixo do cabeçalho): não cobre título nem conteúdo, empurra o resto para baixo.
  demo: { textAlign: "center", fontFamily: FONT.mono, fontSize: 7.4, letterSpacing: 0.6, lineHeight: 1.3, color: TOKENS.white, backgroundColor: TOKENS.inverse, paddingVertical: 5, borderRadius: 3, marginBottom: 4 },
  mark: { position: "absolute", top: 330, left: 20, width: 555, textAlign: "center", fontFamily: FONT.body, fontWeight: 300, fontSize: 52, color: TOKENS.line, opacity: 0.6, transform: "rotate(-30deg)" },
  body: { fontSize: 10, lineHeight: 1.55 },
});

export function ClinicalDocumentPdf({ doc, brand = null }: { doc: DocFull; brand?: ReportBrand | null }) {
  const isReceita = doc.doc_type === "receita";
  const hasItems = doc.items.length > 0;
  const title = doc.title || DOC_TYPE_LABEL[doc.doc_type];
  const code = docCode(doc.content_hash);
  const sign = fmtDateBR(doc.signed_at) ?? isoDateBR(doc.signed_at);
  const demo = cleanGenerated(DEMO_BADGE);
  return (
    <Document title={`${DOC_TYPE_LABEL[doc.doc_type]} · ${doc.patient.name}`} author={doc.clinic_name} creator="VERTEXA">
      <PageShell
        paper="white"
        brand={brand}
        header={{ clinicName: doc.clinic_name, specialty: doc.professional.specialty, code, typeLabel: DOC_TYPE_LABEL[doc.doc_type], dateLabel: sign }}
        footer={{ professional: doc.professional.name, registry: doc.professional.registry_number, emittedAt: `${dateTimeBR(doc.signed_at)}${doc.is_demo ? ` · ${demo}` : ""}`, clinicName: doc.clinic_name }}
      >
        {doc.is_demo ? <Text style={s.demo}>{demo}</Text> : null}
        {doc.is_demo ? <Text style={s.mark} fixed>DEMONSTRAÇÃO</Text> : null}
        <Section title={title} />
        {doc.invalidated ? <Note>{`Documento invalidado em ${dateTimeBR(doc.invalidated_at)}.`}</Note> : null}
        <MetaStrip
          paper="white"
          items={[
            { label: "Paciente", value: doc.patient.name },
            { label: "Nascimento", value: isoDateBR(doc.patient.birth_date) },
            { label: "CPF", value: doc.patient.cpf ? formatCpf(doc.patient.cpf) : "" },
            { label: "Endereço", value: doc.patient.address ?? "" },
          ]}
        />
        {hasItems ? (
          <View style={{ marginTop: 14 }}>
            <Table
              // O número do item numa coluna só dele (sem "1." colado ao nome: o ponto ficava solto quando o dígito não saía).
              columns={isReceita ? [{ key: "i", label: "", flex: 0.25 }, { key: "n", label: "Prescrição", flex: 3 }, { key: "d", label: "Dose e posologia", flex: 3 }, { key: "q", label: "Qtd.", align: "right" }] : [{ key: "i", label: "", flex: 0.25 }, { key: "n", label: "Itens solicitados", flex: 5 }]}
              rows={doc.items.map((it, i) => ({ i: String(i + 1), n: it.name, d: isReceita ? joinPresent([it.dose, it.posology]) ?? "" : "", q: isReceita ? it.quantity : "" }))}
            />
          </View>
        ) : null}
        {present(doc.content) ? <View style={{ marginTop: 4 }}><Paragraphs text={doc.content} style={s.body} gap={8} /></View> : null}
        <Signature
          name={doc.professional.name}
          registry={doc.professional.registry_number}
          specialty={doc.professional.specialty}
          code={code}
          signedAt={dateTimeBR(doc.signed_at)}
          notice={doc.is_demo ? "Assinatura de demonstração" : doc.sncr_number ? `SNCR ${doc.sncr_number}` : null}
        />
      </PageShell>
    </Document>
  );
}
