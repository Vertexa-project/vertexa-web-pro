// Gera e baixa o relatório de análise: lê os dados, alinha o par de fotos escolhido e desenha a versão pedida.
import { pdf } from "@react-pdf/renderer";

import bodyBack from "@/assets/body/Body_back.png";
import bodyFront from "@/assets/body/Body_front.png";
import { listAnalysisPhotos, loadAnalysisInput, type AnalysisPhoto } from "@/lib/api/analysisReport";
import { DEFAULT_MARKS, type BodyMarks } from "@/lib/domain/analysis/align";
import { buildAnalysisModel } from "@/lib/domain/analysis/model";
import { clinicDay, type AnalysisPeriod } from "@/lib/domain/analysis/period";
import { choosePairs, type PairMode } from "@/lib/domain/analysis/photos";
import { cropOf } from "@/lib/domain/photoFrame";
import type { PhotoPose } from "@/lib/domain/photoPose";
import { registerReportFonts } from "../fonts";
import { resolvePhotoUri } from "../photoUri";
import { loadReportBrand } from "../reportBrand";
import { alignPhoto } from "./alignPhoto";
import type { PhotoShot, PhotoView } from "./blocks";
import { TechnicalReport } from "./TechnicalReport";
import { VisualReport } from "./VisualReport";

export type Version = "visual" | "tecnica";
export interface AnalysisRequest {
  patientId: string;
  version: Version;
  period: AnalysisPeriod;
  pairMode: PairMode;
  views: PhotoPose[];
  /** Marcas de cabeça e pés por id da foto. */
  marks: Record<string, BodyMarks>;
}

/** Arquivo do próprio app (avatar) como data URI, sem reduzir. */
async function assetUri(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function shot(photo: AnalysisPhoto | null, marks: AnalysisRequest["marks"]): Promise<PhotoShot | null> {
  if (!photo) return null;
  const uri = await resolvePhotoUri(photo.storage_path, photo.photo_url, cropOf(photo));
  return { uri: uri ? await alignPhoto(uri, marks[photo.id] ?? DEFAULT_MARKS) : null, date: clinicDay(photo.taken_at) };
}

export async function downloadAnalysisReport(req: AnalysisRequest, today: string = clinicDay(new Date())): Promise<void> {
  registerReportFonts();
  const brandP = loadReportBrand();
  const [input, photos, front, back, brand] = await Promise.all([
    brandP.then((b) => loadAnalysisInput(req.patientId, req.period, today, b?.clinicName ?? null)),
    listAnalysisPhotos(req.patientId, req.period.from, req.period.to),
    assetUri(bodyFront),
    assetUri(bodyBack),
    brandP,
  ]);
  const pairs = choosePairs(photos, req.pairMode, req.views);
  const views: PhotoView[] = await Promise.all(pairs.map(async (p) => {
    const [before, after] = await Promise.all([shot(p.before, req.marks), shot(p.after, req.marks)]);
    return { label: p.label, before, after };
  }));
  const reference = views.find((v) => v.before && v.after);
  const model = buildAnalysisModel(input, { before: reference?.before?.date ?? null, after: reference?.after?.date ?? null });
  const Report = req.version === "visual" ? VisualReport : TechnicalReport;
  const blob = await pdf(<Report model={model} photos={views} images={{ front, back }} brand={brand} />).toBlob();

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const slug = model.patientName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/(^-|-$)/g, "").toLowerCase() || "paciente";
  a.download = `analise-${req.version}-${slug}-${today}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
