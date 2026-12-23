/**
 * Orquestra o Relatório do Paciente (WP-REPORT A). O ÚNICO caminho para o pacote agregado é a RPC
 * export_patient_report (que autoriza + audita + retorna). A partir do JSON: monta o modelo, resolve
 * as fotos por URL assinada (bucket privado) → data URI, gera o Blob e dispara o download. Sem outra
 * fonte de dados; sem service_role.
 */
import { pdf } from "@react-pdf/renderer";

import { PatientReportDoc, type PatientReportPhotos } from "./PatientReport";
import { getActivityDates } from "@/lib/api/activityDays";
import { buildPatientReportModel } from "./patientReportModel";
import { registerReportFonts } from "./fonts";
import { urlToDataUri } from "./images";
import { loadReportBrand } from "./reportBrand";
import { cropOf, type Crop } from "@/lib/domain/photoFrame";
import { buildPairs, POSE_LABEL } from "@/lib/domain/photoPose";
import { exportPatientReport, type ReportExportInput, type ReportExportResponse } from "@/lib/api/report";
import { supabase } from "@/lib/supabase";
import { formatDate } from "@/lib/domain/format";
import { windowStart } from "@/lib/domain/reportPeriod";

const PROGRESS_PHOTOS_BUCKET = "progress-photos";
const SIGNED_URL_TTL_SECONDS = 600;

function slugify(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
      .toLowerCase() || "paciente"
  );
}

export function patientReportFilename(patientName: string, now: Date): string {
  const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return `relatorio-${slugify(patientName)}-${ymd}.pdf`;
}

/** Resolve a URL assinada de uma foto do bucket privado (fallback ao photo_url legado). */
async function resolvePhotoUriUncached(storagePath: string | null, photoUrl: string | null, crop: Crop | null): Promise<string | null> {
  if (storagePath) {
    try {
      const { data } = await supabase.storage.from(PROGRESS_PHOTOS_BUCKET).createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);
      const signed = data?.signedUrl ? await urlToDataUri(data.signedUrl, { crop }) : null;
      if (signed) return signed;
    } catch {
      /* cai para a URL legada */
    }
  }
  return urlToDataUri(photoUrl, { crop });
}

// Foto já reduzida para o PDF, por caminho (D236: baixar e reduzir as fotos levava ~1 s depois do clique). O pré-carregamento
// da ficha (prefetchReportPhotos) e a geração usam o mesmo cache; falha (null) sai do cache para a próxima tentativa buscar de novo.
const photoCache = new Map<string, { at: number; p: Promise<string | null> }>();
const PHOTO_CACHE_MS = 10 * 60_000;

function resolvePhotoUri(storagePath: string | null, photoUrl: string | null, crop: Crop | null = null): Promise<string | null> {
  const file = storagePath ?? photoUrl;
  if (!file) return Promise.resolve(null);
  const key = crop ? `${file}#${crop.x},${crop.y},${crop.zoom}` : file;
  const hit = photoCache.get(key);
  if (hit && Date.now() - hit.at < PHOTO_CACHE_MS) return hit.p;
  const p = resolvePhotoUriUncached(storagePath, photoUrl, crop).then((uri) => {
    if (!uri) photoCache.delete(key);
    return uri;
  });
  photoCache.set(key, { at: Date.now(), p });
  return p;
}

/**
 * Pré-carrega as fotos que o relatório completo dos últimos `days` dias vai usar (1º e último de cada posição), para o clique
 * não esperar o download. Só leitura das fotos do paciente (RLS); não chama o RPC auditado do relatório. Nunca lança.
 */
export async function prefetchReportPhotos(patientId: string, days = 90, now: Date = new Date()): Promise<void> {
  try {
    const since = windowStart(now, days).toISOString().slice(0, 10);
    const { data } = await supabase
      .from("progress_photos")
      .select("taken_at, pose, storage_path, photo_url, crop_x, crop_y, crop_zoom")
      .eq("patient_id", patientId)
      .gte("taken_at", since)
      .order("taken_at", { ascending: true })
      .limit(200);
    const rows = ((data ?? []) as Array<{ taken_at: string | null; pose: string | null; storage_path: string | null; photo_url: string | null; crop_x?: number | null; crop_y?: number | null; crop_zoom?: number | null }>).filter((r) => r.taken_at);
    const pairs = buildPairs(rows);
    await Promise.all(pairs.flatMap((pair) => [pair.before, pair.after].filter(Boolean).map((r) => resolvePhotoUri(r!.storage_path, r!.photo_url, cropOf(r)))));
  } catch {
    /* pré-carga é só ganho de tempo */
  }
}

/**
 * Um par antes/depois POR POSIÇÃO (frente, lado, costas): a mais antiga × a mais recente DA MESMA posição
 * no período — nunca frente × costas. Fotos antigas sem posição formam o grupo "Sem posição" (comportamento
 * anterior). Só rotula por posição quando há alguma foto classificada.
 */
/** O relatório (RPC) não traz o enquadramento: lê das próprias fotos, por arquivo. */
async function loadCrops(patientId: string | null | undefined): Promise<Map<string, Crop>> {
  const out = new Map<string, Crop>();
  if (!patientId) return out;
  try {
    const { data } = await supabase.from("progress_photos").select("storage_path, photo_url, crop_x, crop_y, crop_zoom").eq("patient_id", patientId).not("crop_zoom", "is", null);
    for (const r of (data ?? []) as Array<{ storage_path: string | null; photo_url: string | null; crop_x: number; crop_y: number; crop_zoom: number }>) {
      const file = r.storage_path ?? r.photo_url;
      const crop = cropOf(r);
      if (file && crop) out.set(file, crop);
    }
  } catch {
    /* sem o enquadramento a foto sai inteira */
  }
  return out;
}

async function buildPhotoPairs(model: ReturnType<typeof buildPatientReportModel>, cropsP: Promise<Map<string, Crop>>): Promise<PatientReportPhotos | null> {
  const dated = model.photos.filter((p) => p.takenAt).map((p) => ({ ...p, taken_at: p.takenAt }));
  const pairs = buildPairs(dated);
  if (pairs.length === 0) return null;
  const labelled = pairs.some((p) => p.pose !== "none");
  const crops = await cropsP;
  const cropFor = (p: { storagePath: string | null; photoUrl: string | null }) => crops.get(p.storagePath ?? p.photoUrl ?? "") ?? null;
  const out = await Promise.all(
    pairs.map(async (pair) => {
      const [beforeUri, afterUri] = await Promise.all([
        pair.before ? resolvePhotoUri(pair.before.storagePath, pair.before.photoUrl, cropFor(pair.before)) : Promise.resolve(null),
        resolvePhotoUri(pair.after.storagePath, pair.after.photoUrl, cropFor(pair.after)),
      ]);
      return {
        label: labelled ? POSE_LABEL[pair.pose] : null,
        before: { uri: beforeUri, caption: pair.before ? formatDate(pair.before.takenAt as string) : "" },
        after: { uri: afterUri, caption: formatDate(pair.after.takenAt as string) },
      };
    }),
  );
  return out;
}

/** Leituras que não dependem do pacote da RPC (só do paciente e do início do período): podem sair junto com ela. */
interface ReportSideReads {
  activity: Promise<string[] | undefined>;
  crops: Promise<Map<string, Crop>>;
}
function startSideReads(patientId: string | null | undefined, from: string): ReportSideReads {
  // Cobertura do VRI da mesma fonte e da mesma janela do Relatório de Pontos: atividade no app desde o início do período.
  const since = /^\d{4}-\d{2}-\d{2}/.test(from) ? new Date(`${from.slice(0, 10)}T00:00:00-03:00`).toISOString() : null;
  return { activity: patientId ? getActivityDates(patientId, since) : Promise.resolve(undefined), crops: loadCrops(patientId) };
}

export async function generatePatientReportBlob(rpc: ReportExportResponse, now: Date, reads: ReportSideReads = startSideReads(rpc.meta.patient_id, String(rpc.meta.from))): Promise<{ blob: Blob; patientName: string }> {
  // Leituras independentes em paralelo (D235: o relatório passava de 3 s): atividade, fotos e marca. As fotos só dependem do RPC.
  registerReportFonts();
  const [activity, photos, brand] = await Promise.all([
    reads.activity,
    buildPhotoPairs(buildPatientReportModel(rpc, now, undefined), reads.crops),
    loadReportBrand(),
  ]);
  const model = buildPatientReportModel(rpc, now, activity);
  const blob = await pdf(<PatientReportDoc model={model} photos={photos} brand={brand} />).toBlob();
  return { blob, patientName: model.patientName };
}

/** Fluxo completo: RPC (autoriza+audita) → modelo → PDF → download. Erros propagam ao chamador. */
export async function downloadPatientReport(input: ReportExportInput, now: Date = new Date()): Promise<void> {
  // As duas leituras auxiliares saem junto com a RPC (nenhuma das duas lança): eram ~0,2 s em fila depois dela (D282).
  const reads = startSideReads(input.patientId, input.from);
  const rpc = await exportPatientReport(input);
  const { blob, patientName } = await generatePatientReportBlob(rpc, now, reads);
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = patientReportFilename(patientName, now);
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}
