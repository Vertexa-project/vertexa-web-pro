/**
 * Orquestra a geração do Relatório de Pontos / VRI no CLIENT: monta o modelo a partir dos
 * dados já carregados (hooks/react-query), filtra o resumo de peso pelo período, gera o Blob
 * com @react-pdf e dispara o download. Sem backend, sem service_role.
 *
 * O VRI é LIDO do snapshot (a web nunca recalcula — PENDÊNCIA #3). Sem métricas de EXECUÇÃO
 * de treino (S-EXEC não existe): só dados REAIS. Campos ausentes degradam com elegância.
 */
import { pdf } from "@react-pdf/renderer";

import { PointsReportDoc, type PointsReportData } from "./PointsReport";
import { getRecordDates } from "@/lib/api/activityDays";
import { brtDay, recordCoverage } from "./dataRules";
import { registerReportFonts } from "./fonts";
import { loadReportBrand } from "./reportBrand";
import { summarizeWeight } from "@/lib/domain/bodyMetrics";
import { formatDate } from "@/lib/domain/format";
import type { AdherenceSnapshot, PatientDetail, ProfessionalType, WeightPoint } from "@/types/db";

export interface PointsReportInput {
  patient: PatientDetail;
  weightSeries: WeightPoint[];
  adherence: AdherenceSnapshot | null;
  professional: { fullName: string | null; type: ProfessionalType | null } | null;
  clinicName: string | null;
  /** Janela em dias a partir de hoje (resumo de peso). null = todo o período. */
  periodDays: number | null;
  /** Instantes de qualquer registro do paciente no app (atividade): base da cobertura do VRI (dias com registro). Sem eles, só os dias de peso contam. */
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

export function pointsReportFilename(patientName: string, now: Date): string {
  const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return `pontos-${slugify(patientName)}-${ymd}.pdf`;
}

/**
 * Recado motivacional derivado do NÍVEL do VRI (copy, não é métrica inventada). Tom
 * celebrativo quando alto; construtivo/acolhedor quando baixo. Focado no retorno.
 */
function motivationalMessage(level: string | null | undefined): string {
  switch ((level ?? "").toLowerCase()) {
    case "alta":
      return "Parabéns! Seu VRI está alto e a consistência aparece nos seus números. Continue nesse ritmo até o retorno, você está no caminho certo.";
    case "moderada":
      return "Bom progresso! Com mais alguns registros e treinos ao longo da semana você alcança o próximo nível. Conte com a sua equipe no retorno para ajustar o plano.";
    case "baixa":
      return "Vamos retomar o ritmo juntos. Pequenos passos diários fazem diferença. Use o retorno para reencaixar o plano na sua rotina.";
    case "risco":
      return "Que bom ter você por aqui! Bora recomeçar com metas simples e possíveis. No retorno, ajustamos tudo para caber no seu dia a dia.";
    default:
      return "Cada registro conta. Traga suas dúvidas no retorno. Juntos vamos montar o próximo passo da sua jornada.";
  }
}

/** Monta o modelo do relatório de pontos (síncrono — não há imagens a pré-baixar). */
export function buildPointsReportData(input: PointsReportInput): PointsReportData {
  const now = input.now ?? new Date();
  const from = input.periodDays != null ? new Date(now.getTime() - input.periodDays * 24 * 60 * 60 * 1000) : null;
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

  const weightSummary = summarizeWeight(input.weightSeries, input.patient);
  const weightPoints = input.weightSeries.filter((p) => inPeriod(p.date));
  const a = input.adherence;
  const periodLabel = from ? `${fmtShort(from)} – ${fmtShort(now)}` : "Todo o período";

  // Cobertura real do VRI: dias distintos com registro (atividade no app e pesagens) dentro do período. "Todo o período" começa no 1º registro.
  const allRecords = [...(input.recordDates ?? []), ...input.weightSeries.map((p) => p.date)];
  const toDay = brtDay(now.toISOString());
  const fromDay = from ? brtDay(from.toISOString()) : [...allRecords].map((d) => brtDay(d)).filter(Boolean).sort()[0] ?? toDay;
  const cov = recordCoverage(allRecords, fromDay, toDay);

  return {
    patientName: input.patient.profile?.full_name ?? "Paciente",
    goal: input.patient.goal,
    professionalName: input.professional?.fullName ?? null,
    professionalType: input.professional?.type ?? null,
    clinicName: input.clinicName?.trim() || "Clínica",
    periodLabel,
    emittedAt: formatDate(now),
    vri: a
      ? {
          score: a.score,
          level: a.level,
          status: a.status,
          streak: a.streak,
          weeklyRate: a.weekly_completion_rate,
          calculatedAt: a.calculated_at,
          coverage: { daysWith: cov.daysWith, days: cov.days },
        }
      : null,
    positiveFactors: a?.positive_factors ?? [],
    riskFactors: a?.risk_factors ?? [],
    startWeight: weightSummary.start,
    currentWeight: weightSummary.current,
    targetWeight: input.patient.target_weight,
    weightPoints,
    motivationalMessage: motivationalMessage(a?.level),
  };
}

/** Gera o Blob do PDF a partir do modelo já montado. */
export async function generatePointsReportBlob(data: PointsReportData): Promise<Blob> {
  registerReportFonts();
  const brand = data.brand !== undefined ? data.brand : await loadReportBrand();
  return pdf(<PointsReportDoc data={{ ...data, brand }} />).toBlob();
}

/** Fluxo completo: monta → gera → dispara download no navegador. */
export async function downloadPointsReport(input: PointsReportInput): Promise<void> {
  const now = input.now ?? new Date();
  const since = input.periodDays != null ? new Date(now.getTime() - input.periodDays * 24 * 60 * 60 * 1000).toISOString() : null;
  const recordDates = input.recordDates ?? (await getRecordDates(input.patient.id, since));
  const data = buildPointsReportData({ ...input, recordDates, now });
  const blob = await generatePointsReportBlob(data);
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = pointsReportFilename(data.patientName, now);
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}
