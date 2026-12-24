import { pdf } from "@react-pdf/renderer";

import { preloadPdfRenderer } from "@/components/patient/docimport/pdfRenderer";
import { downloadLibraryDoc, LIBRARY_CATEGORY, type BookletProfile, type LibraryDoc } from "@/lib/api/clinicLibrary";
import { docCode } from "./dataRules";
import { registerReportFonts } from "./fonts";
import { loadContext } from "./generatePlanPdf";
import { LibraryDocPdf, type LibraryPage } from "./LibraryDocPdf";
import { warmPdf } from "./warmPdf";

export const MAX_LIBRARY_PAGES = 60;
/** Abre o arquivo e conta as páginas; PDF com senha ou quebrado lança erro. */
export async function countPdfPages(file: Blob): Promise<number> {
  const pdfjs = await preloadPdfRenderer();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const n = doc.numPages;
  void doc.destroy();
  return n;
}
async function renderPages(file: Blob): Promise<LibraryPage[]> {
  const pdfjs = await preloadPdfRenderer();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const out: LibraryPage[] = [];
  for (let i = 1; i <= Math.min(doc.numPages, MAX_LIBRARY_PAGES); i++) {
    const page = await doc.getPage(i), base = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: 1400 / Math.max(base.width, base.height * 0.7) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    out.push({ src: canvas.toDataURL("image/jpeg", 0.86), w: canvas.width, h: canvas.height });
    canvas.width = 0; // libera a memória no celular
  }
  void doc.destroy();
  return out;
}
async function render(d: LibraryDoc, profile: BookletProfile | null): Promise<Blob> {
  registerReportFonts();
  const [ctx, pages] = await Promise.all([loadContext({ patientName: "", professionalName: profile?.professional ?? null }), downloadLibraryDoc(d.file_path).then(renderPages)]);
  return pdf(
    <LibraryDocPdf title={d.title} typeLabel={LIBRARY_CATEGORY[d.category]} clinicName={ctx.clinicName} brand={ctx.brand} profile={profile} pages={pages}
      code={docCode(`biblioteca|${d.id}`)} emittedAt={new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })} />,
  ).toBlob();
}

// Só o último documento escolhido fica pronto: a tela o monta na escolha, e o clique de envio não espera.
let last: { key: string; blob: Promise<Blob> } | null = null;
export function buildLibraryDocPdf(d: LibraryDoc, profile: BookletProfile | null): Promise<Blob> {
  const key = JSON.stringify([d.id, d.title, d.category, d.file_path, profile, new Date().toDateString()]);
  if (last?.key === key) return last.blob;
  const entry = { key, blob: render(d, profile) };
  last = entry;
  // falhou: a próxima tentativa monta de novo
  entry.blob.catch(() => { if (last === entry) last = null; });
  return entry.blob;
}
/** Janela aberta: carrega o leitor e o gerador de PDF antes da escolha. */
export function warmLibraryPdf(): void {
  void preloadPdfRenderer().catch(() => undefined);
  void warmPdf();
}
