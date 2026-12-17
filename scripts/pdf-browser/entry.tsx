/**
 * Entrada do laboratório do navegador (Quadro #3180, D230): gera os PDFs com o MESMO pipeline do build do site (Vite/Rollup, manualChunks,
 * minificação, fontes servidas por URL) num Chrome headless. Quem chama é scripts/pdf-browser/run.cjs e prove.cjs (Playwright).
 * ?meal=1 registra antes os assets do plano compartilhável (estado que uma sessão real pode ter: fonte VxGeist e fonte de emoji).
 */
import { pdf } from "@react-pdf/renderer";

import { ClinicalDocumentPdf } from "../../src/lib/pdf/ClinicalDocumentPdf";
import { ExamRequestPdf } from "../../src/lib/pdf/ExamRequestPdf";
import { registerReportFonts } from "../../src/lib/pdf/fonts";
import { urlToDataUri } from "../../src/lib/pdf/images";
import { PointsReportDoc } from "../../src/lib/pdf/PointsReport";
import { PREVIEW_DOCS } from "../../src/lib/pdf/preview/documents";
import * as F from "../../src/lib/pdf/preview/fixtures";
import { registerMealShareAssets } from "../../src/lib/pdf/mealShare/registerAssets";

type Item = { name: string; dose?: string; posology?: string; quantity?: string };
export interface LabApi {
  ready: boolean;
  names: () => string[];
  /** kind: "preview" {name} | "exam" {justification, requests?} | "points" {message} | "receita" {items, demo?} -> PDF em base64 */
  render: (kind: string, args: Record<string, unknown>) => Promise<string>;
  /** Foto: gera uma imagem no canvas, serve como blob e passa por urlToDataUri (o caminho das fotos dos relatórios). */
  photo: (mime: string, asType: string, size: number) => Promise<{ head: string; length: number } | null>;
}
declare global { interface Window { lab: LabApi } }

const brand = () => ({ logoUri: null, color: F.BRAND_COLOR });
const toBase64 = async (el: unknown): Promise<string> => {
  if (new URLSearchParams(location.search).get("meal")) registerMealShareAssets();
  registerReportFonts();
  const blob = await pdf(el as never).toBlob();
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
};

window.lab = {
  ready: true,
  names: () => PREVIEW_DOCS.map((d) => d.name),
  render: async (kind, a) => {
    if (kind === "preview") {
      const d = PREVIEW_DOCS.find((x) => x.name.includes(String(a.name)));
      if (!d) throw new Error("sem documento " + a.name);
      return toBase64(d.element());
    }
    if (kind === "exam") {
      const block = { ...F.EXAM_BLOCKS[0]!, requests: String(a.requests ?? F.EXAM_BLOCKS[0]!.requests), justification: String(a.justification), cids: [{ code: "E66.9", label: "Obesidade não especificada" }] };
      return toBase64(<ExamRequestPdf doc={F.DOC_EXAMES} blocks={[block]} brand={brand()} />);
    }
    if (kind === "points") return toBase64(<PointsReportDoc data={{ ...F.pointsData(), motivationalMessage: String(a.message), brand: brand() }} />);
    if (kind === "receita") {
      const doc = { ...F.DOC_RECEITA, is_demo: Boolean(a.demo), items: (a.items as Item[]) ?? [] } as never;
      return toBase64(<ClinicalDocumentPdf doc={doc} brand={brand()} />);
    }
    throw new Error("tipo desconhecido " + kind);
  },
  photo: async (mime, asType, size) => {
    const c = document.createElement("canvas");
    c.width = size;
    c.height = Math.round(size * 0.75);
    const g = c.getContext("2d")!;
    const grad = g.createLinearGradient(0, 0, c.width, c.height);
    grad.addColorStop(0, "#c0c0c0");
    grad.addColorStop(1, "#303030");
    g.fillStyle = grad;
    g.fillRect(0, 0, c.width, c.height);
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, mime, 0.95));
    if (!blob) return null;
    const url = URL.createObjectURL(new Blob([blob], { type: asType }));
    const uri = await urlToDataUri(url);
    URL.revokeObjectURL(url);
    return uri ? { head: uri.slice(0, 24), length: uri.length } : null;
  },
};
