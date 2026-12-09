import { pdf } from "@react-pdf/renderer";

import { getExamBlocks } from "@/lib/api/examRequest";
import type { DocFull } from "@/lib/api/clinicalDocs";
import { DOC_TYPE_LABEL } from "@/lib/domain/clinicalDocs";
import { examRequestFilename } from "@/lib/domain/examRequest";
import { ClinicalDocumentPdf } from "./ClinicalDocumentPdf";
import { ExamRequestPdf } from "./ExamRequestPdf";

export const clinicalDocFilename = (doc: Pick<DocFull, "doc_type" | "is_demo" | "signed_at">): string =>
  `${DOC_TYPE_LABEL[doc.doc_type].toLowerCase()}${doc.is_demo ? "-demonstracao" : ""}-${doc.signed_at.slice(0, 10)}`;

/** Pedido de exames emitido pelos modelos: PDF no formato da solicitação (um exame por página). Qualquer outro documento segue o PDF comum. */
async function examBlocksOf(doc: DocFull) {
  if (doc.doc_type !== "exames") return [];
  try { return await getExamBlocks(doc.id); } catch { return []; }
}

export async function buildClinicalDocumentPdf(doc: DocFull): Promise<Blob> {
  const blocks = await examBlocksOf(doc);
  return pdf(blocks.length ? <ExamRequestPdf doc={doc} blocks={blocks} /> : <ClinicalDocumentPdf doc={doc} />).toBlob();
}

/** Baixa o PDF no navegador (mesmo padrão dos demais PDFs). */
export async function downloadClinicalDocumentPdf(doc: DocFull): Promise<void> {
  const blob = await buildClinicalDocumentPdf(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `${doc.doc_type === "exames" ? examRequestFilename(doc.signed_at, doc.patient.name) : clinicalDocFilename(doc)}.pdf`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
