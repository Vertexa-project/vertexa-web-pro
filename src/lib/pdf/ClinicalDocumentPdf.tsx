/** PDF do documento clínico (Entrega 9) na casca nova: papel branco, cabeçalho com a clínica, assinatura com o código do documento.
 *  Documento de demonstração leva a faixa «DEMONSTRAÇÃO · sem validade legal» em todas as páginas e marca d'água. */
import { Document, StyleSheet, View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import { DEMO_BADGE, DOC_TYPE_LABEL, dateTimeBR, formatCpf, isoDateBR } from "@/lib/domain/clinicalDocs";
import type { DocFull } from "@/lib/api/clinicalDocs";
import { brtDay, cleanGenerated, docCode, fmtDateBR, hashGroups, joinPresent, present } from "./dataRules";
import { PageShell, Note, Section, Signature, Table, type ReportBrand } from "./primitives";
import { BodyText, LabeledText, PatientPanels, PrescriptionCard, TextBox } from "./clinicalBlocks";
import { DocTitle } from "./EncounterReport";
import { FONT, SP, TOKENS } from "./theme";

const s = StyleSheet.create({
  // Faixa em fluxo (logo abaixo do cabeçalho): não cobre título nem conteúdo, empurra o resto para baixo.
  demo: { textAlign: "center", fontFamily: FONT.mono, fontSize: 7.4, letterSpacing: 0.6, lineHeight: 1.3, color: TOKENS.white, backgroundColor: TOKENS.inverse, paddingVertical: 5, borderRadius: 3, marginBottom: 4 },
  mark: { position: "absolute", top: 330, left: 20, width: 555, textAlign: "center", fontFamily: FONT.body, fontWeight: 300, fontSize: 52, color: TOKENS.line, opacity: 0.6, transform: "rotate(-30deg)" },
});

const TAG: Record<string, string> = { receita: "Prescrição", atestado: "Atestado médico", relatorio: "Relatório clínico", exames: "Solicitação de exames", declaracao: "Declaração" };

export function ClinicalDocumentPdf({ doc, brand = null }: { doc: DocFull; brand?: ReportBrand | null }) {
  const isReceita = doc.doc_type === "receita";
  const hasItems = doc.items.length > 0;
  const title = doc.title || DOC_TYPE_LABEL[doc.doc_type];
  const code = docCode(doc.content_hash);
  const sign = fmtDateBR(doc.signed_at) ?? isoDateBR(doc.signed_at);
  const demo = cleanGenerated(DEMO_BADGE);
  const day = brtDay(doc.signed_at);
  const cpf = doc.patient.cpf ? formatCpf(doc.patient.cpf) : "";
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
        <DocTitle tag={TAG[doc.doc_type] ?? DOC_TYPE_LABEL[doc.doc_type]} title={title} subtitle={joinPresent([cpf ? `CPF ${cpf}` : null, doc.patient.address])} code={code} />
        {doc.invalidated ? <View style={{ marginTop: 6 }}><Note>{`Documento invalidado em ${dateTimeBR(doc.invalidated_at)}.`}</Note></View> : null}
        <PatientPanels name={doc.patient.name} birthIso={doc.patient.birth_date} refIso={day} emission={isoDateBR(doc.signed_at)} />
        {hasItems && isReceita ? (
          <View>
            <Section index="Prescrição" title="Itens prescritos" desc={`${doc.items.length} ${doc.items.length === 1 ? "item" : "itens"}`} />
            {doc.items.map((it, i) => (
              <PrescriptionCard key={i} n={i + 1} name={it.name} detail={joinPresent([it.dose, it.posology])} quantity={it.quantity || null} />
            ))}
          </View>
        ) : null}
        {hasItems && !isReceita ? (
          <View style={{ marginTop: SP.lg }}>
            <Table columns={[{ key: "i", label: "", flex: 0.25 }, { key: "n", label: "Itens solicitados", flex: 5 }]} rows={doc.items.map((it, i) => ({ i: String(i + 1), n: it.name }))} />
          </View>
        ) : null}
        {present(doc.content) ? (
          isReceita ? (
            <View style={{ marginTop: SP.md }}>
              <Note>
                <Text>
                  <Text style={{ fontWeight: 600 }}>Orientações. </Text>
                  {doc.content.replace(/\s*\n\s*/g, " ").trim()}
                </Text>
              </Note>
            </View>
          ) : doc.doc_type === "relatorio" ? (
            <TextBox label="Relatório"><LabeledText text={doc.content} /></TextBox>
          ) : (
            <TextBox label={doc.is_demo ? "Modelo para teste de layout · sem validade legal" : null}><BodyText text={doc.content} /></TextBox>
          )
        ) : null}
        <Signature
          name={doc.professional.name}
          registry={doc.professional.registry_number}
          specialty={doc.professional.specialty}
          code={code}
          hash={hashGroups(doc.content_hash)}
          signedAt={dateTimeBR(doc.signed_at)}
          notice={doc.is_demo ? "Assinatura de demonstração" : doc.sncr_number ? `SNCR ${doc.sncr_number}` : null}
        />
      </PageShell>
    </Document>
  );
}
