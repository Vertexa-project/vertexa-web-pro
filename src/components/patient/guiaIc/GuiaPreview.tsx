// Prévia do PDF do guia ao lado do editor (Quadro #3183): é o PDF de verdade (o mesmo do botão Baixar), desenhado página a página com o pdf.js,
// sem iframe (que não funciona no celular). Refaz com um pequeno atraso depois de cada edição; abrir o editor nunca espera por ela.
import { FileText, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { preloadPdfRenderer } from "@/components/patient/docimport/pdfRenderer";
import type { Biblioteca, GuiaDoc } from "../../../../supabase/functions/_shared/guiaIc/types";

const WIDTH = 760; // px do desenho; a imagem se ajusta à largura da coluna
const DEBOUNCE_MS = 900;

type PdfDoc = Awaited<ReturnType<Awaited<ReturnType<typeof preloadPdfRenderer>>["getDocument"]>["promise"]>;

async function drawPage(doc: PdfDoc, n: number): Promise<string | null> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: WIDTH / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas.toDataURL("image/jpeg", 0.82);
}

export interface GuiaPreviewProps {
  doc: GuiaDoc;
  lib: Biblioteca;
  docId: string;
  version: number;
  /** Troca de aba no celular: a coluna da prévia pode ter ficado escondida. */
  active?: unknown;
}

export function GuiaPreview({ doc, lib, docId, version }: GuiaPreviewProps) {
  const [pages, setPages] = useState<string[]>([]);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const run = useRef(0);

  useEffect(() => {
    const mine = ++run.current;
    const alive = () => run.current === mine;
    setBusy(true);
    const t = window.setTimeout(() => {
      (async () => {
        const [{ buildGuiaIcPdf }, pdfjs] = await Promise.all([import("@/lib/pdf/guiaIc/generateGuiaIcPdf"), preloadPdfRenderer()]);
        const blob = await buildGuiaIcPdf({ doc, lib, docId, version });
        if (!alive()) return;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const pdfDoc = await pdfjs.getDocument({ data: bytes }).promise;
        const out: string[] = [];
        for (let n = 1; n <= pdfDoc.numPages; n++) {
          const src = await drawPage(pdfDoc, n);
          if (!alive()) { void pdfDoc.destroy(); return; }
          if (src) out.push(src);
          // a 1ª página aparece sem esperar as outras; as seguintes entram conforme ficam prontas
          if (n === 1 || n % 4 === 0 || n === pdfDoc.numPages) setPages([...out]);
        }
        void pdfDoc.destroy();
        setFailed(out.length === 0);
        setBusy(false);
      })().catch(() => { if (alive()) { setFailed(true); setBusy(false); } });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [doc, lib, docId, version]);

  if (failed && pages.length === 0) {
    return (
      <div role="alert" className="flex h-40 flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted-foreground">
        <FileText className="h-6 w-6" aria-hidden />
        Não consegui montar a prévia. O PDF ainda pode ser baixado.
      </div>
    );
  }
  return (
    <div data-testid="guia-preview" className="space-y-2">
      <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
        {busy ? "Atualizando a prévia…" : `Prévia do PDF · ${pages.length} páginas`}
      </p>
      {pages.map((src, i) => (
        <img key={i} src={src} alt={`Página ${i + 1} do guia`} className="w-full rounded-md bg-white shadow-sm ring-1 ring-black/10" loading="lazy" />
      ))}
    </div>
  );
}
