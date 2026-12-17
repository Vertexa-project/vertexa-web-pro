/** PDF dos documentos ao paciente (#2570 E7) na casca nova: cabeçalho com a marca da clínica (logo, nome, endereço e telefone da profissional),
 *  título, texto revisado, local e data, assinatura com o código do documento. Sem faixa de demonstração: o documento é emitido pela própria clínica,
 *  sem assinatura digital. */
import { Document, View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import type { DocFull } from "@/lib/api/clinicalDocs";
import type { PdocHeader } from "@/lib/api/patientDocs";
import { dateTimeBR, isoDateBR } from "@/lib/domain/clinicalDocs";
import { docCode, fmtDateBR, hashGroups, joinPresent, present } from "./dataRules";
import { Mosaic, Note, PageShell, Panel, Signature, type ReportBrand } from "./primitives";
import { BodyText, PatientPanels, TextBox } from "./clinicalBlocks";
import { DocTitle } from "./EncounterReport";
import { FONT, SP, TOKENS } from "./theme";

export const PATIENT_DOC_NOTICE = "Documento emitido pelo Vertexa em nome da clínica e da profissional, sem assinatura digital.";

export function PatientDocumentPdf({ doc, header, brand }: { doc: DocFull; header: PdocHeader | null; brand: ReportBrand | null }) {
  const contact = joinPresent([header?.professional_address, header?.professional_phone ? `Tel. ${header.professional_phone}` : ""]);
  const code = docCode(doc.content_hash);
  const day = brtDate(doc.signed_at);
  const ev = header?.event_start ? brtDate(header.event_start) : null;
  const hm = (iso: string | null | undefined): string | null => {
    if (!iso) return null;
    const p = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
    return p;
  };
  const from = hm(header?.event_start);
  const to = hm(header?.event_end);
  const when = from ? (to ? `${from} às ${to}` : from) : null;
  return (
    <Document title={`${doc.title} · ${doc.patient.name}`} author={doc.clinic_name} creator="VERTEXA">
      <PageShell
        paper="white"
        brand={brand}
        header={{ clinicName: doc.clinic_name, specialty: doc.professional.specialty, code, typeLabel: "Declaração", dateLabel: fmtDateBR(day) ?? "" }}
        footer={{ professional: doc.professional.name, registry: doc.professional.registry_number, emittedAt: dateTimeBR(doc.signed_at), clinicName: doc.clinic_name }}
      >
        <DocTitle tag="Declaração" title={doc.title} subtitle={contact} code={code} />
        {doc.invalidated ? <View style={{ marginTop: 6 }}><Note>{`Documento invalidado em ${dateTimeBR(doc.invalidated_at)}.`}</Note></View> : null}
        <PatientPanels name={doc.patient.name} birthIso={doc.patient.birth_date} refIso={day} emission={isoDateBR(day)} />
        {ev || when || present(header?.place) ? (
          <View style={{ marginTop: 3 }}>
            <Mosaic cols={[ev, when, header?.place].filter(present).length}>
              {ev ? (
                <Panel tone="hero" label="Data">
                  <Text style={{ fontFamily: FONT.body, fontWeight: 300, fontSize: 20, lineHeight: 1.1, color: TOKENS.white, marginTop: 3 }}>{isoDateBR(ev)}</Text>
                </Panel>
              ) : null}
              {when ? (
                <Panel tone="gray" label="Horário">
                  <Text style={{ fontFamily: FONT.mono, fontSize: 11, lineHeight: 1.3, marginTop: 4 }}>{when}</Text>
                </Panel>
              ) : null}
              {present(header?.place) ? (
                <Panel tone="gray" label="Local">
                  <Text style={{ fontSize: 9.6, fontWeight: 500, lineHeight: 1.3, marginTop: 4 }}>{header?.place ?? ""}</Text>
                </Panel>
              ) : null}
            </Mosaic>
          </View>
        ) : null}
        <TextBox label={null}>
          <BodyText text={doc.content} size={11} justify />
        </TextBox>
        <View wrap={false}>
          <Text style={{ fontSize: 10, lineHeight: 1.4, marginTop: SP.md }}>{`${present(header?.place) ? `${header?.place}, ` : ""}${isoDateBR(day)}.`}</Text>
          <Signature name={doc.professional.name} registry={doc.professional.registry_number} specialty={doc.professional.specialty} code={code} hash={hashGroups(doc.content_hash)} signedAt={dateTimeBR(doc.signed_at)} notice={PATIENT_DOC_NOTICE} />
        </View>
      </PageShell>
    </Document>
  );
}

/** Data (yyyy-mm-dd) de um instante, no fuso de Brasília. */
function brtDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}
