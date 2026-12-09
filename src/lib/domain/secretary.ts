// Secretária no Hoje (Quadro #2114 · E6) — regras PURAS das três filas: Exames pendentes, Retornos a marcar e Tarefas.
// Os dados vêm da RPC secretary_queue (uma chamada). Aqui ficam contagem parcial de exames ("3 de 5"), ordenação e texto de prazo.
import { daysUntil, isoDateBRText, whenText } from "./patientReminders";

export type ExamItemStatus = "pending" | "received" | "dismissed";

export interface ExamPendingItem { id: string; name: string }
export interface ExamQueueRow {
  key: string;
  /** order = pedido com itens; reminder = lembrete de exame do A2 (conta como 0 de 1). */
  source: "order" | "reminder";
  order_id?: string | null;
  reminder_id?: string | null;
  patient_id: string;
  patient_name: string;
  title: string | null;
  due_on: string | null;
  total: number;
  delivered: number;
  pending: ExamPendingItem[];
}
export interface ReturnQueueRow {
  key: string;
  /** reminder = lembrete de retorno aberto; gap = última consulta há mais que o intervalo e nada marcado. */
  source: "reminder" | "gap";
  reminder_id: string | null;
  patient_id: string;
  patient_name: string;
  due_on: string | null;
  last_visit_on: string | null;
  /** Aviso de um marco do relatório de retorno: nome do marco ("Reavaliar exames") e id para "Marcar feito". */
  title?: string | null;
  milestone_id?: string | null;
  /** Tipo do marco: "exams" só a equipe clínica conclui (mesma regra da fila Cronograma). */
  milestone_kind?: string | null;
}
export interface TaskQueueRow {
  id: string;
  title: string;
  due_on: string | null;
  patient_id: string | null;
  patient_name: string | null;
  created_at: string;
}
/** Marco do cronograma (E7) do dia ou atrasado. Sem dado clínico: só nome, título, tipo, prazo e a contagem do pedido de exames. */
export interface CareQueueRow {
  id: string;
  patient_id: string;
  patient_name: string;
  title: string;
  kind: "contact" | "consult" | "exams" | "assessment";
  day_offset: number;
  due_on: string;
  exam_order_id: string | null;
  exam_total: number | null;
  exam_delivered: number | null;
}
export interface SecretaryQueue {
  /** false = recepção/financeiro/estoque: só dado não clínico (sem ficha). */
  clinical: boolean;
  today: string;
  return_days: number;
  exams: ExamQueueRow[];
  returns: ReturnQueueRow[];
  tasks: TaskQueueRow[];
  care: CareQueueRow[];
}

/** Intervalo de retorno padrão (dias) até a clínica poder configurar. */
export const DEFAULT_RETURN_DAYS = 30;

export interface ExamProgress { total: number; delivered: number; pending: number; complete: boolean }

/**
 * Contagem parcial do pedido: dispensado não conta no total; só `received` conta como entregue.
 * O pedido só está completo quando NÃO resta item pendente (anexo não encerra: quem marca é a pessoa).
 */
export function examProgress(items: Array<{ status: ExamItemStatus }>): ExamProgress {
  const counted = items.filter((i) => i.status !== "dismissed");
  const delivered = counted.filter((i) => i.status === "received").length;
  const pending = counted.length - delivered;
  return { total: counted.length, delivered, pending, complete: pending === 0 };
}

/** "3 de 5 entregues" · "0 de 1 entregue". */
export function examProgressText(delivered: number, total: number): string {
  return `${delivered} de ${total} ${total === 1 ? "entregue" : "entregues"}`;
}
/** "faltam 2" / "falta 1". */
export function examMissingText(pending: number): string {
  return pending === 1 ? "falta 1" : `faltam ${pending}`;
}

/** Ordem da fila: atrasado (mais antigo primeiro) → hoje → futuro (mais próximo primeiro) → sem prazo; empate pelo nome. Não muda a lista original. */
export function sortQueue<T extends { due_on: string | null; patient_name?: string | null; title?: string | null }>(rows: T[], today: string): T[] {
  const rank = (r: T): number => (r.due_on == null ? Number.POSITIVE_INFINITY : daysUntil(r.due_on, today));
  return [...rows].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra < rb ? -1 : 1;
    return (a.patient_name ?? a.title ?? "").localeCompare(b.patient_name ?? b.title ?? "", "pt-BR");
  });
}

export interface DueInfo { overdue: boolean; today: boolean; text: string }

/** "atrasado há 2 dias" · "hoje" · "amanhã" · "em 5 dias" — com a data pt-BR quando há prazo. */
export function dueInfo(due: string | null, today: string): DueInfo {
  if (!due) return { overdue: false, today: false, text: "sem prazo" };
  const d = daysUntil(due, today);
  const when = d < 0 ? `atrasado ${whenText(d)}` : whenText(d);
  return { overdue: d < 0, today: d === 0, text: `${when} · ${isoDateBRText(due)}` };
}

/** Título de uma linha de exame: o nome do exame (lembrete) ou o do pedido; os itens que faltam vão na linha de baixo. */
export function examLineTitle(r: Pick<ExamQueueRow, "title" | "pending" | "source">): string {
  if (r.source === "reminder") return r.pending[0]?.name ?? "Exame";
  return r.title?.trim() || "Pedido de exames";
}

/** Texto "o que falta" (sem dado clínico além do nome do exame): "Hemograma, TSH". Limita para caber em 390 px. */
export function pendingNames(pending: ExamPendingItem[], max = 4): string {
  const names = pending.map((p) => p.name);
  return names.length <= max ? names.join(", ") : `${names.slice(0, max).join(", ")} e mais ${names.length - max}`;
}

/** Normaliza o retorno da RPC (nunca confia em array ausente). */
export function normalizeQueue(raw: unknown): SecretaryQueue {
  const r = (raw ?? {}) as Partial<SecretaryQueue>;
  return {
    clinical: r.clinical === true,
    today: typeof r.today === "string" ? r.today : "",
    return_days: typeof r.return_days === "number" ? r.return_days : DEFAULT_RETURN_DAYS,
    exams: Array.isArray(r.exams) ? r.exams : [],
    returns: Array.isArray(r.returns) ? r.returns : [],
    tasks: Array.isArray(r.tasks) ? r.tasks : [],
    care: Array.isArray(r.care) ? r.care : [],
  };
}

/** Prévia legível do prazo entendido na frase ("amanhã · 02/12/2026"). */
export function previewDue(dueOn: string | null, label: string | null): string {
  return dueOn ? `${label ?? ""}${label ? " · " : ""}${isoDateBRText(dueOn)}` : "sem prazo";
}
