/**
 * Orquestra a geração do Relatório de Evolução no CLIENT: monta o modelo a partir dos dados
 * já carregados (hooks/react-query), filtra pelo período, pré-baixa as fotos (→ data URI),
 * gera o Blob com @react-pdf e dispara o download. Sem backend, sem service_role.
 */
import { pdf } from "@react-pdf/renderer";

import { windowStart } from "@/lib/domain/reportPeriod";

import { EvolutionReportDoc, type EvolutionReportData } from "./EvolutionReport";
import { getRecordDates } from "@/lib/api/activityDays";
import { brtDay, recordCoverage } from "./dataRules";
import { registerReportFonts } from "./fonts";
import { urlToDataUri } from "./images";
import { loadReportBrand } from "./reportBrand";
import { summarizeWeight } from "@/lib/domain/bodyMetrics";
import { formatDate } from "@/lib/domain/format";
import { cropOf } from "@/lib/domain/photoFrame";
import { buildPairs, POSE_LABEL } from "@/lib/domain/photoPose";
import type { AdherenceSnapshot, BodyAssessment, PatientDetail, ProfessionalType, ProgressPhoto, WeightPoint } from "@/types/db";

export interface EvolutionReportInput {
  patient: PatientDetail;
  weightSeries: WeightPoint[];
  assessments: BodyAssessment[];
  /** Fotos já enriquecidas com `display_url` (signed URL ou fallback legado) pela camada de leitura. */
  photos: Array<ProgressPhoto & { display_url?: string | null }>;
  adherence: AdherenceSnapshot | null;
  professional: { fullName: string | null; type: ProfessionalType | null } | null;
  clinicName: string | null;
  /** Janela em dias a partir de hoje. null = todo o período. Default de chamada: 90. */
  periodDays: number | null;
  /** Instantes de atividade do paciente no app: base da cobertura do VRI (dias com registro). Sem eles, só os dias de peso contam. */
  recordDates?: string[];
  /** "Agora" injetável (testes/determinismo). Default: new Date(). */
  now?: Date;
}

const fmtShort = (d: Date) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;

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

export function evolutionReportFilename(patientName: string, now: Date): string {
  const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return `evolucao-${slugify(patientName)}-${ymd}.pdf`;
}

// Leituras do relatório guardadas na sessão: a tela aquece quando fica ociosa e o clique só monta o PDF.
const photoUris = new Map<string, Promise<string | null>>();
const MAX_PHOTO_URIS = 24;
type ReportPhoto = EvolutionReportInput["photos"][number];

function photoUri(p: ReportPhoto): Promise<string | null> {
  const load = () => urlToDataUri(p.display_url ?? p.photo_url, { crop: cropOf(p) });
  if (!p.storage_path) return load();
  const key = JSON.stringify([p.storage_path, cropOf(p)]); // a URL assinada muda a cada leitura; o arquivo, não
  const hit = photoUris.get(key);
  if (hit) return hit;
  if (photoUris.size >= MAX_PHOTO_URIS) photoUris.clear();
  const uri = load().then((r) => {
    if (!r) photoUris.delete(key); // falha não fica guardada
    return r;
  });
  photoUris.set(key, uri);
  return uri;
}

let recordRead: { key: string; at: number; dates: Promise<string[]> } | null = null;
function recordDatesFor(patientId: string, since: string | null): Promise<string[]> {
  const key = `${patientId}|${since?.slice(0, 10) ?? "tudo"}`;
  if (recordRead?.key === key && Date.now() - recordRead.at < 60_000) return recordRead.dates;
  recordRead = { key, at: Date.now(), dates: getRecordDates(patientId, since) };
  return recordRead.dates;
}

const sinceOf = (input: EvolutionReportInput, now: Date) => (input.periodDays != null ? windowStart(now, input.periodDays).toISOString() : null);

/** Aquece o que o clique vai usar (dias com registro, marca e fotos). Só leitura; nunca lança. */
export async function prefetchEvolutionReport(input: EvolutionReportInput): Promise<void> {
  const now = input.now ?? new Date();
  try {
    await Promise.all([recordDatesFor(input.patient.id, sinceOf(input, now)), buildEvolutionReportData({ ...input, now })]);
  } catch {
    /* é só ganho de tempo */
  }
}

/** Monta o modelo do relatório (assíncrono por causa do pré-fetch das fotos). */
export async function buildEvolutionReportData(input: EvolutionReportInput): Promise<EvolutionReportData> {
  const now = input.now ?? new Date();
  const from = input.periodDays != null ? windowStart(now, input.periodDays) : null;
  // Período por DIA (hora de Brasília), como o relatório completo: a pesagem do 1º dia do período entra.
  const fromKey = from ? brtDay(from.toISOString()) : null;
  const toKey = brtDay(new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString());
  const inPeriod = (iso: string | null | undefined): boolean => {
    if (!iso) return false;
    const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : brtDay(iso);
    if (!d) return false;
    if (!fromKey) return true;
    return d >= fromKey && d <= toKey;
  };

  // Fonte única do peso: série COMPLETA (não só o período) — igual às telas.
  const weightSummary = summarizeWeight(input.weightSeries, input.patient);
  const weightPoints = input.weightSeries.filter((p) => inPeriod(p.date));
  const assessments = input.assessments.filter((a) => inPeriod(a.assessed_at)); // já vem asc

  // Fotos do período: um par antes/depois POR POSIÇÃO (a mais antiga × a mais recente da MESMA posição).
  // Sob bucket privado (P1), a foto vem por signed URL (display_url); fallback ao photo_url legado só p/ linhas
  // antigas sem storage_path. Falha de fetch → null → placeholder no PDF.
  const inPeriodPhotos = input.photos.filter((p) => inPeriod(p.taken_at));
  const pairs = buildPairs(inPeriodPhotos);
  const labelled = pairs.some((p) => p.pose !== "none");
  const photos: EvolutionReportData["photos"] =
    pairs.length === 0
      ? null
      : await Promise.all(
          pairs.map(async (pair) => {
            const [beforeUri, afterUri] = await Promise.all([
              pair.before ? photoUri(pair.before) : Promise.resolve(null),
              photoUri(pair.after),
            ]);
            return {
              label: labelled ? POSE_LABEL[pair.pose] : null,
              beforeUri,
              beforeCaption: pair.before ? formatDate(pair.before.taken_at) : "",
              afterUri,
              afterCaption: formatDate(pair.after.taken_at),
            };
          }),
        );

  const periodLabel = from ? `${fmtShort(from)} – ${fmtShort(now)}` : "Todo o período";

  // Cobertura real do VRI: dias distintos com registro (atividade no app, pesagens e avaliações) no período. "Todo o período" começa no 1º registro.
  const allRecords = [...(input.recordDates ?? []), ...input.weightSeries.map((p) => p.date), ...input.assessments.map((a) => a.assessed_at).filter((d): d is string => Boolean(d))];
  const toDay = brtDay(now.toISOString());
  const fromDay = from ? brtDay(from.toISOString()) : [...allRecords].map((d) => brtDay(d)).filter(Boolean).sort()[0] ?? toDay;
  const cov = recordCoverage(allRecords, fromDay, toDay);

  return {
    patientName: input.patient.profile?.full_name ?? "Paciente",
    goal: input.patient.goal,
    sex: input.patient.sex,
    heightCm: input.patient.height_cm,
    professionalName: input.professional?.fullName ?? null,
    professionalType: input.professional?.type ?? null,
    clinicName: input.clinicName?.trim() || "Clínica",
    brand: await loadReportBrand(),
    periodLabel,
    emittedAt: formatDate(now),
    startWeight: weightSummary.start,
    currentWeight: weightSummary.current,
    targetWeight: input.patient.target_weight,
    adherence: input.adherence
      ? {
          score: input.adherence.score,
          level: input.adherence.level,
          streak: input.adherence.streak,
          weeklyRate: input.adherence.weekly_completion_rate,
          calculatedAt: input.adherence.calculated_at,
          coverage: { daysWith: cov.daysWith, days: cov.days },
        }
      : null,
    weightPoints,
    assessments,
    photos,
  };
}

/** Gera o Blob do PDF a partir do modelo já montado. */
export async function generateEvolutionReportBlob(data: EvolutionReportData): Promise<Blob> {
  registerReportFonts();
  return pdf(<EvolutionReportDoc data={data} />).toBlob();
}

/** Fluxo completo: monta → gera → dispara download no navegador. */
export async function downloadEvolutionReport(input: EvolutionReportInput): Promise<void> {
  const now = input.now ?? new Date();
  const dates = input.recordDates ?? recordDatesFor(input.patient.id, sinceOf(input, now));
  await Promise.all([dates, prefetchEvolutionReport({ ...input, now })]); // leituras em paralelo
  const data = await buildEvolutionReportData({ ...input, recordDates: await dates, now });
  const blob = await generateEvolutionReportBlob(data);
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = evolutionReportFilename(data.patientName, now);
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    // pequeno atraso não é necessário: o click síncrono já iniciou o download.
    URL.revokeObjectURL(url);
  }
}
