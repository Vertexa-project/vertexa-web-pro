/**
 * Leitura de PDFs gerados, para os testes (Node): texto por página, cores de preenchimento e fontes usadas. Usa o pdfjs-dist (legacy),
 * o mesmo leitor que o painel usa para prévias, então enxerga o que um leitor de verdade enxerga (glifo sem mapeamento de texto, fonte padrão, etc.).
 */
import path from "node:path";
import { pathToFileURL } from "node:url";

type PdfJs = typeof import("pdfjs-dist");

let lib: Promise<PdfJs> | null = null;
const load = (): Promise<PdfJs> => (lib ??= import(/* @vite-ignore */ pathToFileURL(path.join(process.cwd(), "node_modules/pdfjs-dist/legacy/build/pdf.mjs")).href) as Promise<PdfJs>);

export interface PdfPageInfo {
  /** Linhas de texto como o leitor as vê (uma por item de texto). */
  lines: string[];
  /** Cores de preenchimento usadas, em #RRGGBB maiúsculo. */
  fills: Set<string>;
  /** Nomes das fontes (sem o prefixo do subconjunto) que desenharam texto. */
  fonts: Set<string>;
  /** Itens de texto com posição (pontos PDF, origem no canto de baixo à esquerda). */
  items: Array<{ str: string; x: number; y: number; w: number; h: number }>;
}

const hex = (n: number): string => Math.round(n).toString(16).padStart(2, "0").toUpperCase();

export async function inspectPdf(bytes: Uint8Array): Promise<PdfPageInfo[]> {
  const pdfjs = await load();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, standardFontDataUrl: `${path.join(process.cwd(), "node_modules/pdfjs-dist/standard_fonts")}/` }).promise;
  const pages: PdfPageInfo[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const ol = await page.getOperatorList();
    const fills = new Set<string>();
    const fonts = new Set<string>();
    const lines: string[] = [];
    let font: string | null = null;
    for (let i = 0; i < ol.fnArray.length; i++) {
      const fn = ol.fnArray[i];
      const a = ol.argsArray[i] as unknown[];
      if (fn === pdfjs.OPS.setFillRGBColor) fills.add(`#${hex(a[0] as number)}${hex(a[1] as number)}${hex(a[2] as number)}`);
      if (fn === pdfjs.OPS.setFont) font = a[0] as string;
      if (fn === pdfjs.OPS.showText) {
        let name = font ?? "";
        try { name = (page.commonObjs.get(font as string) as { name: string }).name; } catch { /* fonte ainda não resolvida */ }
        fonts.add(name.replace(/^[A-Z]{6}\+/, ""));
        lines.push((a[0] as Array<{ unicode?: string } | number>).map((g) => (typeof g === "object" ? g.unicode ?? "" : "")).join(""));
      }
    }
    const tc = await page.getTextContent();
    const items = tc.items.filter((it): it is typeof it & { str: string; transform: number[]; width: number; height: number } => "str" in it && it.str.trim() !== "").map((it) => ({ str: it.str, x: it.transform[4]!, y: it.transform[5]!, w: it.width, h: it.height }));
    pages.push({ lines, fills, fonts, items });
  }
  return pages;
}

/** Renderiza um elemento react-pdf em Node e devolve os bytes. */
export async function renderBytes(element: unknown): Promise<Uint8Array> {
  const { pdf } = await import("@react-pdf/renderer");
  const stream = await pdf(element as never).toBuffer();
  const chunks: Buffer[] = [];
  for await (const c of stream as unknown as AsyncIterable<Buffer>) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}
