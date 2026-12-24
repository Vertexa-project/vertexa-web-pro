// Plano de consulta e retorno (antes "relatório de retorno", Quadro #2660 · E5; #3428 C15): marcos que viram lembretes,
// formato do que é lido da ficha e mensagens da emissão. Regras PURAS; o conteúdo do plano fica em ./carePlan.
import type { CareKind } from "./careSchedule";
import { addDaysIso } from "./careSchedule";
import { isoDateBRText } from "./patientReminders";
import type { WeekBlock } from "./trainingBlocks";

/** `dueOn` = prazo do fechamento da consulta (não é salvo; o banco lê do atendimento). `on` = data escolhida por quem monta o plano. */
export interface ReportMilestone { kind: CareKind; weeks: number; dueOn?: string; on?: string }

/** Nomes dos marcos — ESPELHO do catálogo do servidor (private.return_report_marco_title): é o que a Recepção e o paciente enxergam. */
export const MARCO_TITLE: Record<CareKind, string> = {
  consult: "Consulta de retorno",
  exams: "Reavaliar exames",
  assessment: "Reavaliação de medidas",
  contact: "Conversa de acompanhamento",
};
export const MARCO_KINDS: CareKind[] = ["consult", "exams", "assessment", "contact"];
export const MAX_MILESTONES = 8;
export const MAX_WEEKS = 52;
export const DEFAULT_MILESTONES: ReportMilestone[] = [{ kind: "consult", weeks: 4 }, { kind: "exams", weeks: 6 }];

/** Data do marco = dia da emissão + semanas×7 (a conta que o servidor faz ao emitir). */
export const milestoneDueIso = (issuedIso: string, weeks: number): string => addDaysIso(issuedIso, Math.round(weeks) * 7);

export const weeksLabel = (w: number): string => (w === 1 ? "Em 1 semana" : `Em ${w} semanas`);

export const daysLabel = (fromIso: string, toIso: string): string => {
  const days = Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
  return days === 0 ? "Hoje" : days === 1 ? "Em 1 dia" : `Em ${days} dias`;
};

/** A primeira "Consulta de retorno" é a do fechamento: parte do prazo dele, se ainda não passou. */
export function applyClosingReturn(ms: ReportMilestone[], dueOn: string | null | undefined, todayIso: string): ReportMilestone[] {
  const at = dueOn && dueOn >= todayIso ? ms.findIndex((m) => m.kind === "consult") : -1;
  return ms.map((m, i) => {
    if (i !== at) return { ...m };
    const approx = Math.round((Date.parse(`${dueOn}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / (7 * 86_400_000));
    return { kind: m.kind, weeks: Math.min(MAX_WEEKS, Math.max(1, approx)), dueOn: dueOn! };
  });
}

export interface MilestoneRow { when: string; date: string; what: string; dueIso: string }
/** Linhas do cronograma do PDF/tela, em ordem de data. */
export function milestoneRows(ms: ReportMilestone[], issuedIso: string): MilestoneRow[] {
  return [...ms]
    .map((m) => ({ m, due: m.dueOn ?? m.on ?? milestoneDueIso(issuedIso, m.weeks) }))
    .sort((a, b) => a.due.localeCompare(b.due) || a.m.kind.localeCompare(b.m.kind))
    .map(({ m, due }) => ({ when: m.dueOn ?? m.on ? daysLabel(issuedIso, (m.dueOn ?? m.on)!) : weeksLabel(m.weeks), date: isoDateBRText(due), what: MARCO_TITLE[m.kind], dueIso: due }));
}

// ───────────────────────── fonte dos dados (o que já está registrado)
export interface ExamItemInput { name: string; status: string; orderDate: string | null }
export interface ExamDocInput { id: string; title: string; date: string | null }
export interface SupplementInput { name: string; dose: string | null; timeLabel: string | null; kind: "supplement" | "medication" | null; startsOn: string | null; endsOn: string | null; notes: string | null }
export interface MealInput { name: string | null; time: string | null; items: string[]; calories: number | null; partial_calories?: number | null }
export interface WorkoutDayInput { id?: string; letter: string | null; name: string; exercises: number }

export interface ReturnReportSource {
  patientName: string;
  goal: string | null;
  weightKg: number | null;
  targetKg: number | null;
  heightCm: number | null;
  /** Mais antigo → mais novo, só dentro do período. */
  weights: Array<{ kg: number; at: string }>;
  exams: ExamItemInput[];
  examDocs: ExamDocInput[];
  /** Fatos do prontuário por tema (mesmo recorte do resumo por IA): Achados, Hipóteses, Plano e condutas, Medicações. */
  facts: Partial<Record<"Achados" | "Hipóteses" | "Plano e condutas" | "Medicações" | "Exames pedidos", string[]>>;
  workout: { title: string; days: WorkoutDayInput[]; weekBlocks: WeekBlock[] } | null;
  nutrition: { title: string; meals: MealInput[] } | null;
  supplements: SupplementInput[];
  periodFrom: string | null;
  /** Só as hipóteses do fechamento marcadas "visível ao paciente" (Quadro #3428). */
  visibleHypotheses?: string[];
  /** Atendimento de demonstração: a anotação simulada não entra; o fechamento preenchido à mão, sim. */
  demoEncounter?: boolean;
  /** Condutas do fechamento estruturado. */
  closingConducts?: string[];
  /** Prazo de retorno do fechamento do atendimento usado. */
  closingReturn?: { encounterId: string; dueOn: string } | null;
  /** Linhas de hipótese do prontuário que rascunhos antigos traziam: saem do rascunho salvo. */
  hiddenHypotheses?: string[];
}


export const MILESTONE_ERRORS = {
  tooMany: `No máximo ${MAX_MILESTONES} marcos.`,
  weeks: (kind: CareKind) => `Semanas do marco "${MARCO_TITLE[kind]}": use de 1 a ${MAX_WEEKS}.`,
  past: (kind: CareKind) => `A data do marco "${MARCO_TITLE[kind]}" já passou.`,
};
export function milestoneErrors(ms: ReportMilestone[], todayIso: string): string[] {
  const out: string[] = [];
  if (ms.length > MAX_MILESTONES) out.push(MILESTONE_ERRORS.tooMany);
  for (const m of ms) {
    if (!Number.isInteger(m.weeks) || m.weeks < 1 || m.weeks > MAX_WEEKS) out.push(MILESTONE_ERRORS.weeks(m.kind));
    else if (m.on && !m.dueOn && m.on < todayIso) out.push(MILESTONE_ERRORS.past(m.kind));
  }
  return out;
}

/** Data escolhida → marco com as semanas aproximadas (o banco guarda as duas). */
export function milestoneOn(m: ReportMilestone, on: string, todayIso: string): ReportMilestone {
  if (!on) return { kind: m.kind, weeks: m.weeks };
  const weeks = Math.round((Date.parse(`${on}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / (7 * 86_400_000));
  return { kind: m.kind, weeks: Math.min(MAX_WEEKS, Math.max(1, weeks)), on };
}

export const normalizeMilestones = (ms: ReportMilestone[]): ReportMilestone[] =>
  ms.map((m) => ({ kind: m.kind, weeks: Math.round(m.weeks), ...(m.dueOn ? { dueOn: m.dueOn } : {}), ...(m.on ? { on: m.on } : {}) })).sort((a, b) => a.weeks - b.weeks);

export function normalizeSavedMilestones(raw: unknown): ReportMilestone[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m): m is { kind: CareKind; weeks: number; on?: unknown } => !!m && MARCO_KINDS.includes((m as { kind: CareKind }).kind) && Number.isFinite(Number((m as { weeks: unknown }).weeks)))
    .map((m) => ({ kind: m.kind, weeks: Number(m.weeks), ...(typeof m.on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(m.on) ? { on: m.on } : {}) }))
    .slice(0, MAX_MILESTONES);
}

export function returnReportTitle(issuedIso: string): string {
  return `Plano de consulta e retorno · ${isoDateBRText(issuedIso)}`;
}
export function returnReportFileName(patientName: string, issuedIso: string): string {
  const slug = patientName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/(^-|-$)/g, "").toLowerCase() || "paciente";
  return `plano-retorno-${slug}-${issuedIso}.pdf`;
}

/** Mensagem para quem emite quando o banco recusa. */
export function returnReportErrorMessage(err: unknown): string {
  const m = (err as { message?: string; code?: string } | null) ?? {};
  if (/hidden hypothesis/i.test(m.message ?? "")) return "Há uma hipótese oculta no texto do plano. Tire o trecho ou marque a hipótese como visível na consulta.";
  if (/past milestone/i.test(m.message ?? "")) return "Um dos marcos tem data que já passou. Ajuste a data.";
  if (m.code === "42501" || /forbidden/i.test(m.message ?? "")) return "Só quem acompanha o paciente aprova o plano.";
  if (/already issued/i.test(m.message ?? "")) return "Este plano já foi aprovado. Abra a tela de novo para começar outra versão.";
  return "Não foi possível concluir. Tente novamente.";
}

/** Pesagem mais recente de uma série em ordem de data (asc); null sem peso válido. O "Peso atual" do retorno usa a série inteira (D236). */
export function latestWeightKg(series: ReadonlyArray<{ weight: number | string | null }>): number | null {
  for (let i = series.length - 1; i >= 0; i--) {
    const kg = Number(series[i]!.weight);
    if (Number.isFinite(kg) && kg > 0) return kg;
  }
  return null;
}
