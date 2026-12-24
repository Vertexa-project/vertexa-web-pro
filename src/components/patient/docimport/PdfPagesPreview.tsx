// Prévia do PDF enviado, desenhada como imagem das páginas a partir do arquivo local (sem iframe).
// O iframe de PDF fica em branco no Chrome do Android e mostra só a 1ª página no iPhone; desenhar as páginas funciona em todos.
// pdf.js é carregado só quando a Conferência abre um PDF (não pesa no carregamento do app).
// Quadro #2680: `focus` leva o documento à página do item clicado e destaca o trecho lido (camada de texto do pdf.js).
import { useEffect, useRef, useState } from "react";
import { FileText, Loader2 } from "lucide-react";

import { findHighlight, type Rect } from "./pdfHighlight";
import { preloadPdfRenderer } from "./pdfRenderer";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const FIRST_PAGES = 3;
const RENDER_WIDTH = 900; // px do desenho; a imagem se ajusta à largura do cartão

type PdfDoc = Awaited<ReturnType<Awaited<ReturnType<typeof preloadPdfRenderer>>["getDocument"]>["promise"]>;

export interface PdfFocus {
  /** Página (1 = primeira) de onde o campo foi lido. */
  page: number;
  /** Trecho lido (o «trecho» da fonte). */
  quote: string;
  /** Muda a cada clique, para o clique no mesmo campo levar ao trecho de novo. */
  seq: number;
}

async function drawPage(doc: PdfDoc, n: number): Promise<string | null> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: RENDER_WIDTH / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas.toDataURL("image/png");
}

export function PdfPagesPreview({ bytes, totalHint, focus, className, maxPages = FIRST_PAGES, label = "Documento enviado" }: { /** Quantas páginas desenhar. */ maxPages?: number; label?: string; bytes: ArrayBuffer; totalHint?: string; focus?: PdfFocus | null; className?: string }) {
  const [pages, setPages] = useState<Record<number, string>>({});
  const [failed, setFailed] = useState(false);
  const [jump, setJump] = useState(false);
  const [hl, setHl] = useState<{ page: number; rects: Rect[]; seq: number } | null>(null);
  const docRef = useRef<PdfDoc | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const pending = useRef(new Set<number>());

  const ensure = async (n: number, alive: () => boolean): Promise<boolean> => {
    const doc = docRef.current;
    if (!doc || n < 1 || n > doc.numPages || pending.current.has(n)) return false;
    pending.current.add(n);
    const src = await drawPage(doc, n).catch(() => null);
    if (src && alive()) setPages((prev) => ({ ...prev, [n]: src })); // a 1ª página aparece sem esperar as outras
    return Boolean(src);
  };

  useEffect(() => {
    let alive = true;
    setPages({});
    setFailed(false);
    setHl(null);
    pending.current = new Set();
    (async () => {
      const pdfjs = await preloadPdfRenderer();
      const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
      if (!alive) { void doc.destroy(); return; }
      docRef.current = doc;
      let drawn = 0;
      for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) if (await ensure(n, () => alive)) drawn++;
      if (alive && drawn === 0) setFailed(true);
    })().catch(() => { if (alive) setFailed(true); });
    return () => {
      alive = false;
      const d = docRef.current;
      docRef.current = null;
      if (d) void d.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bytes]);

  // clique num campo: desenha a página dele (se ainda não está) e acha o trecho na camada de texto
  useEffect(() => {
    if (!focus) return;
    let alive = true;
    (async () => {
      const doc = docRef.current;
      if (!doc || focus.page < 1 || focus.page > doc.numPages) return;
      await ensure(focus.page, () => alive);
      const page = await doc.getPage(focus.page);
      if (typeof page.getTextContent !== "function") return;
      const base = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const items = (tc.items as Array<{ str?: string; transform?: number[]; width?: number; height?: number }>)
        .filter((i) => typeof i.str === "string" && Array.isArray(i.transform))
        .map((i) => ({ str: i.str as string, x: (i.transform as number[])[4], y: (i.transform as number[])[5], w: i.width ?? 0, h: i.height || Math.abs((i.transform as number[])[3]) || 8 }));
      if (alive) setHl({ page: focus.page, rects: findHighlight(items, focus.quote, base.width, base.height), seq: focus.seq });
    })().catch(() => { if (alive) setHl(null); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.page, focus?.quote, focus?.seq]);

  // leva a página (e o trecho) para a área visível, só dentro da própria rolagem do documento
  useEffect(() => {
    const c = box.current;
    if (!c || !focus) return;
    const wrap = c.querySelector<HTMLElement>(`[data-page="${focus.page}"]`);
    if (!wrap) return;
    // no celular o documento fica empilhado acima dos campos: fora da tela, oferece um atalho até ele (sem tirar a pessoa do campo)
    const r = c.getBoundingClientRect();
    const vh = window.innerHeight || document.documentElement.clientHeight;
    setJump(r.bottom < 80 || r.top > vh - 80);
    if (typeof c.scrollTo !== "function") return;
    const first = hl && hl.page === focus.page && hl.seq === focus.seq ? hl.rects[0] : null;
    const y = wrap.offsetTop + (first ? first.top * wrap.offsetHeight : 0) - c.clientHeight / 3;
    c.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
  }, [focus, hl, pages]);

  useEffect(() => {
    if (!jump) return;
    const t = window.setTimeout(() => setJump(false), 8000);
    return () => window.clearTimeout(t);
  }, [jump, focus?.seq]);

  const shown = Object.keys(pages).map(Number).sort((a, b) => a - b);
  if (failed && shown.length === 0) {
    return (
      <div className="flex h-40 flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted-foreground">
        <FileText className="h-6 w-6" aria-hidden />
        Não consegui mostrar o documento aqui.
      </div>
    );
  }
  if (shown.length === 0) {
    return (
      <div role="status" className="space-y-2 p-3" data-testid="pdf-preview-loading">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Preparando a prévia do documento…
        </p>
        <Skeleton className="h-48 w-full bg-white/60" />
      </div>
    );
  }
  return (
    <div ref={box} className={cn("relative space-y-2 overflow-y-auto bg-white", className ?? "max-h-72 lg:max-h-[480px]")} data-testid="pdf-preview">
      {shown.map((n) => (
        <div key={n} data-page={n} className="relative">
          <img src={pages[n]} alt={`${label}, página ${n}`} className="w-full" />
          {hl && hl.page === n ? hl.rects.map((r, i) => (
            <span key={`${hl.seq}-${i}`} data-testid="pdf-destaque" aria-hidden
              className="pointer-events-none absolute rounded-sm bg-primary/25 ring-1 ring-primary"
              style={{ left: `${r.left * 100}%`, top: `${r.top * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%` }} />
          )) : null}
        </div>
      ))}
      {totalHint ? <p className="px-2 pb-2 text-xs text-muted-foreground">{totalHint}</p> : null}
      {jump ? (
        <button type="button" data-testid="pdf-ver-trecho"
          className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-full bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-lg"
          onClick={() => { setJump(false); box.current?.scrollIntoView?.({ block: "start", behavior: "smooth" }); }}>
          Ver trecho no documento ↑
        </button>
      ) : null}
    </div>
  );
}
