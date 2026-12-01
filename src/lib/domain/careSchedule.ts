// Cronograma individual (Quadro #2114 · E7) — regras PURAS: geração de marcos a partir da data de início, estado de cada marco,
// pausa/retomada com deslocamento de datas, alta e conclusão automática pelo exame. O servidor (RPCs) é a fonte de verdade;
// estas funções espelham as regras para prévia na tela e para os testes.
import { daysUntil } from "./patientReminders";

export type CareKind = "contact" | "consult" | "exams" | "assessment";
export type MilestoneStatus = "planned" | "done" | "skipped" | "cancelled";
export type ScheduleStatus = "active" | "paused" | "discharged";

export interface TemplateStep { day: number; title: string; kind: CareKind; exams: string[] }

/** Modelo de fábrica (igual ao do banco): D0 início · D15 checagem · D30 reavaliação + exames · D45 checagem · D60 consulta de retorno. */
export const DEFAULT_TEMPLATE: TemplateStep[] = [
  { day: 0, title: "Início do acompanhamento", kind: "contact", exams: [] },
  { day: 15, title: "Checagem dos 15 dias", kind: "contact", exams: [] },
  { day: 30, title: "Reavaliação e exames", kind: "exams", exams: [] },
  { day: 45, title: "Checagem dos 45 dias", kind: "contact", exams: [] },
  { day: 60, title: "Consulta de retorno", kind: "consult", exams: [] },
];

export const KIND_LABEL: Record<CareKind, string> = { contact: "Contato", consult: "Consulta", exams: "Exames", assessment: "Avaliação" };
export const MAX_TEMPLATE_STEPS = 12;
/** Marcos que já nasceriam com mais de N dias de atraso (cronograma criado depois do início) entram como pulados. */
export const BACKLOG_SKIP_DAYS = 7;

export interface Milestone {
  id: string;
  day_offset: number;
  title: string;
  kind: CareKind;
  due_on: string;
  original_due_on: string;
  status: MilestoneStatus;
  done_at: string | null;
  auto_done: boolean;
  note: string | null;
  exam_order_id: string | null;
  exam_total: number | null;
  exam_delivered: number | null;
  /** Só para quem tem acesso clínico (a recepção recebe lista vazia). */
  exam_names: string[];
}
export interface ScheduleHead { id: string; status: ScheduleStatus; start_date: string; paused_on: string | null; paused_days_total: number; discharged_on: string | null }
export interface CareScheduleView { clinical: boolean; today: string; schedule: ScheduleHead | null; milestones: Milestone[] }

/** yyyy-mm-dd + n dias (aritmética de calendário, sem fuso). */
export function addDaysIso(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export interface GeneratedMilestone { day: number; title: string; kind: CareKind; exams: string[]; due_on: string; status: "planned" | "skipped" }

/** Marcos do cronograma a partir da data de início: due = início + dia; os muito atrasados na criação nascem pulados. Ordena por dia. */
export function generateMilestones(startIso: string, steps: TemplateStep[], todayIso: string): GeneratedMilestone[] {
  return [...steps]
    .sort((a, b) => a.day - b.day)
    .map((s) => {
      const due_on = addDaysIso(startIso, s.day);
      return { day: s.day, title: s.title, kind: s.kind, exams: s.exams, due_on, status: daysUntil(due_on, todayIso) < -BACKLOG_SKIP_DAYS ? "skipped" : "planned" };
    });
}

export type MilestoneState = "cancelled" | "done" | "skipped" | "frozen" | "overdue" | "today" | "upcoming";
export const STATE_LABEL: Record<MilestoneState, string> = {
  cancelled: "Cancelado", done: "Feito", skipped: "Pulado", frozen: "Congelado", overdue: "Atrasado", today: "Hoje", upcoming: "Previsto",
};

/** Estado exibido do marco: feito/pulado/cancelado vêm do status; planejado vira congelado (cronograma em pausa), atrasado, hoje ou previsto. */
export function milestoneState(m: Pick<Milestone, "status" | "due_on">, today: string, schedule: ScheduleStatus): MilestoneState {
  if (m.status === "cancelled") return "cancelled";
  if (m.status === "done") return "done";
  if (m.status === "skipped") return "skipped";
  if (schedule === "paused") return "frozen";
  const d = daysUntil(m.due_on, today);
  return d < 0 ? "overdue" : d === 0 ? "today" : "upcoming";
}

/** Dias que a retomada vai deslocar (hoje − dia da pausa; nunca negativo). */
export function pausedDays(pausedOn: string | null, today: string): number {
  return pausedOn ? Math.max(daysUntil(today, pausedOn), 0) : 0;
}

/** Retomada: marcos planejados com data >= dia da pausa andam pelo tempo pausado; o que já estava atrasado antes da pausa fica. */
export function resumeMilestones<T extends Pick<Milestone, "status" | "due_on">>(ms: T[], pausedOn: string, today: string): T[] {
  const days = pausedDays(pausedOn, today);
  return ms.map((m) => (m.status === "planned" && daysUntil(m.due_on, pausedOn) >= 0 ? { ...m, due_on: addDaysIso(m.due_on, days) } : m));
}

/** Alta: os marcos planejados são cancelados; feitos e pulados ficam como histórico. */
export function dischargeMilestones<T extends Pick<Milestone, "status">>(ms: T[]): T[] {
  return ms.map((m) => (m.status === "planned" ? { ...m, status: "cancelled" as const } : m));
}

/** Pedido de exames completo = nenhum item pendente (total conta só os não dispensados; recebido conta como entregue). */
export function examAutoClose(total: number | null, delivered: number | null): boolean {
  return total != null && delivered != null && delivered >= total;
}

/**
 * Efeito da mudança de um item de exame no marco ligado ao pedido: completo → feito sozinho; reaberto → volta a planejado
 * (só se tinha fechado sozinho; marco concluído à mão não é reaberto).
 */
export function applyExamProgress<T extends Pick<Milestone, "status" | "auto_done" | "exam_order_id">>(m: T, orderId: string, total: number, delivered: number): T {
  if (m.exam_order_id !== orderId) return m;
  if (examAutoClose(total, delivered)) return m.status === "planned" ? { ...m, status: "done" as const, auto_done: true } : m;
  return m.status === "done" && m.auto_done ? { ...m, status: "planned" as const, auto_done: false } : m;
}

/** Texto do marco de exames na ficha/Hoje. */
export function examMilestoneText(m: Pick<Milestone, "exam_order_id" | "exam_total" | "exam_delivered" | "status" | "auto_done">): string | null {
  if (m.status === "done" && m.auto_done) return "Fechado sozinho: todos os exames chegaram";
  if (m.status !== "planned") return null;
  if (!m.exam_order_id) return "Pedido de exames ainda não gerado";
  const t = m.exam_total ?? 0;
  const d = m.exam_delivered ?? 0;
  return `${d} de ${t} ${t === 1 ? "entregue" : "entregues"} · fecha sozinho quando chegarem todos`;
}

export function dayLabel(day: number): string { return `D${day}`; }

/** Modelo editável: valida antes de enviar (o servidor valida de novo). */
export function validateTemplate(steps: TemplateStep[]): string | null {
  if (steps.length > MAX_TEMPLATE_STEPS) return `No máximo ${MAX_TEMPLATE_STEPS} marcos.`;
  for (const s of steps) {
    if (!Number.isInteger(s.day) || s.day < 0 || s.day > 365) return "O dia de cada marco vai de 0 a 365.";
    if (!s.title.trim()) return "Todo marco precisa de um título.";
    if (s.title.trim().length > 80) return "O título tem até 80 caracteres.";
  }
  return null;
}

/** Normaliza o retorno da RPC (nunca confia em campo ausente). */
export function normalizeCareSchedule(raw: unknown): CareScheduleView {
  const r = (raw ?? {}) as Partial<CareScheduleView>;
  return {
    clinical: r.clinical === true,
    today: typeof r.today === "string" ? r.today : "",
    schedule: r.schedule && typeof r.schedule === "object" ? (r.schedule as ScheduleHead) : null,
    milestones: Array.isArray(r.milestones) ? r.milestones.map((m) => ({ ...m, exam_names: Array.isArray(m.exam_names) ? m.exam_names : [] })) : [],
  };
}

export function normalizeTemplate(raw: unknown): { custom: boolean; steps: TemplateStep[] } {
  const r = (raw ?? {}) as { custom?: boolean; steps?: Array<Partial<TemplateStep>> };
  const steps = Array.isArray(r.steps) ? r.steps.map((s) => ({ day: Number(s.day ?? 0), title: String(s.title ?? ""), kind: (s.kind ?? "contact") as CareKind, exams: Array.isArray(s.exams) ? s.exams : [] })) : DEFAULT_TEMPLATE;
  return { custom: r.custom === true, steps };
}
