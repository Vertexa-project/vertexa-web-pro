import { pdf } from "@react-pdf/renderer";

import { getExamBlocks, getExamLayout } from "@/lib/api/examRequest";
import type { DocFull } from "@/lib/api/clinicalDocs";
import { getPdocHeader } from "@/lib/api/patientDocs";
import { DOC_TYPE_LABEL, brDay } from "@/lib/domain/clinicalDocs";
import { examRequestFilename } from "@/lib/domain/examRequest";
import { ClinicalDocumentPdf } from "./ClinicalDocumentPdf";
import { ExamRequestPdf, type ExamLayout } from "./ExamRequestPdf";
import { PatientDocumentPdf } from "./PatientDocumentPdf";
import { registerReportFonts } from "./fonts";
import { loadReportBrand } from "./reportBrand";

const plain = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export const clinicalDocFilename = (doc: Pick<DocFull, "doc_type" | "is_demo" | "signed_at">): string =>
  `${plain(DOC_TYPE_LABEL[doc.doc_type])}${doc.is_demo ? "-demonstracao" : ""}-${brDay(doc.signed_at)}`;

/** Declaração ao paciente: nome do arquivo com o título e o paciente (ex.: declaracao-de-comparecimento-maria-silva-2026-12-03). */
export function patientDocFilename(doc: Pick<DocFull, "title" | "signed_at"> & { patient: { name: string } }): string {
  const slug = (t: string) => plain(t).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return [slug(doc.title) || "documento", slug(doc.patient.name), brDay(doc.signed_at)].filter(Boolean).join("-");
}

/** Pedido de exames emitido pelos modelos: PDF no formato da solicitação (um exame por página ou tudo junto). Qualquer outro documento segue o PDF comum. */
async function examBlocksOf(doc: DocFull) {
  if (doc.doc_type !== "exames") return [];
  try { return await getExamBlocks(doc.id); } catch { return []; }
}

export async function buildClinicalDocumentPdf(doc: DocFull, examLayout?: ExamLayout): Promise<Blob> {
  registerReportFonts();
  // Todos os documentos clínicos saem na cor (e no logo) da clínica; sem cadastro vale o laranja Vertexa.
  const brand = await loadReportBrand();
  if (doc.doc_type === "declaracao") {
    const header = await getPdocHeader(doc.id).catch(() => null);
    return pdf(<PatientDocumentPdf doc={doc} header={header} brand={brand} />).toBlob();
  }
  // sem escolha na hora, vale a forma guardada quando o pedido foi emitido
  const [blocks, saved] = await Promise.all([examBlocksOf(doc), examLayout || doc.doc_type !== "exames" ? null : getExamLayout(doc.id).catch(() => null)]);
  return pdf(blocks.length ? <ExamRequestPdf doc={doc} blocks={blocks} brand={brand} layout={examLayout ?? saved ?? "separate"} /> : <ClinicalDocumentPdf doc={doc} brand={brand} />).toBlob();
}

const fileNameOf = (doc: DocFull): string =>
  doc.doc_type === "exames" ? examRequestFilename(brDay(doc.signed_at), doc.patient.name) : doc.doc_type === "declaracao" ? patientDocFilename(doc) : clinicalDocFilename(doc);

/** Baixa o PDF no navegador (mesmo padrão dos demais PDFs). */
export async function downloadClinicalDocumentPdf(doc: DocFull, examLayout?: ExamLayout): Promise<void> {
  const blob = await buildClinicalDocumentPdf(doc, examLayout);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `${fileNameOf(doc)}.pdf`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Abre o PDF para imprimir. Em navegador que não deixa imprimir por dentro, abre o PDF em outra aba (e dali é só imprimir). */
export async function printClinicalDocumentPdf(doc: DocFull): Promise<void> {
  const blob = await buildClinicalDocumentPdf(doc);
  const url = URL.createObjectURL(blob);
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  const cleanup = () => { frame.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000); };
  frame.onload = () => {
    try { frame.contentWindow?.focus(); frame.contentWindow?.print(); setTimeout(cleanup, 60_000); }
    catch { window.open(url, "_blank", "noopener"); cleanup(); }
  };
  frame.src = url;
  document.body.appendChild(frame);
}
