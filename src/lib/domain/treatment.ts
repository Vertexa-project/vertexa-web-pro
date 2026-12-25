// Medicamentos do paciente (Quadro #2055 · E6): conciliação (relato x prescrição) e agenda de aplicações.
// Regras puras: rótulos para leigo, formatação, validação e mensagens de erro das RPCs med_*. O estado "atrasada" vem calculado do banco (America/Sao_Paulo).

export type MedKind = "medication" | "supplement";
export type MedItemStatus = "active" | "suspended" | "ended";
export type MedAppState = "planned" | "late" | "done" | "cancelled" | "rescheduled";
export type MedInterval = "once" | "weekly" | "monthly" | "every_n_days";
export type MedPlace = "clinic" | "home";
export type StatementSource = "patient" | "anamnese" | "documento" | "receita" | "profissional";
export type ReconcileAction = "start" | "keep" | "change" | "suspend" | "discard";

export interface MedVersion {
  id: string; version: number; dose: number | null; unit: string | null; route: string | null; frequency: string | null;
  valid_from: string | null; valid_to: string | null; action: string; note: string | null; created_at: string; prescribed_by: string | null; discipline: string | null;
}
export interface MedSchedule { id: string; interval_kind: MedInterval; interval_n: number; anchor_on: string; place: MedPlace; patient_notice_days: number; pro_notice_days: number }
export interface MedItem {
  id: string; name: string; kind: MedKind; status: MedItemStatus; missing_last_date?: boolean; suspended_reason: string | null; suspended_at: string | null; suspended_by: string | null;
  current: MedVersion | null; versions: MedVersion[]; schedule: MedSchedule | null;
}
export interface MedStatement {
  id: string; name: string; kind: MedKind; dose: number | null; unit: string | null; route: string | null; frequency: string | null; valid_from: string | null; valid_to: string | null;
  source: StatementSource; note: string | null; created_at: string; item_id: string | null; item_status: MedItemStatus | null; reported_by: string | null;
}
export interface MedExamLink { id: string; name: string; status: string }
export interface MedApp {
  id: string; item_id: string; item_name: string; scheduled_on: string; place: MedPlace; status: "planned" | "done" | "cancelled" | "rescheduled"; state: MedAppState; days_late: number;
  done_on: string | null; dose: number | null; unit: string | null; performed_by: string | null; note: string | null; cancel_reason: string | null; moved_to: { id: string; scheduled_on: string } | null;
  report: { status: "pending" | "validated" | "dismissed"; on: string | null; at: string | null; note: string | null } | null;
  exams: MedExamLink[]; pending_exams: number; stock: { lot: string | null; expiry: string | null; qty: number | null } | null;
  reminder_patient: { status: string; due_on: string; error: string | null; attempts: number } | null; reminder_pro: { status: string; due_on: string } | null;
}
export interface MedTask { reminder_id: string; application_id: string; item_name: string; scheduled_on: string; due_on: string; pending_exams: number }
export interface MedAuditRow { at: string; action: string; actor: string | null; detail: Record<string, unknown> }
export interface MedDelivery { id: string; item_id: string; delivered_on: string; quantity: number; note: string | null; stock: boolean; by: string | null; at: string }
export interface MedOverview {
  today: string; deliveries: MedDelivery[]; items: MedItem[]; statements: MedStatement[]; next: MedApp[]; history: MedApp[]; tasks: MedTask[]; audit: MedAuditRow[];
  patient_reminder_enabled: boolean; can_prescribe_medication: boolean; can_prescribe_supplement: boolean; can_apply: boolean;
}

export const KIND_LABEL: Record<MedKind, string> = { medication: "Medicamento", supplement: "Suplemento" };
export const STATUS_LABEL: Record<MedItemStatus, string> = { active: "Em uso", suspended: "Suspenso", ended: "Encerrado" };
export const SOURCE_LABEL: Record<StatementSource, string> = { patient: "Contado pelo paciente", anamnese: "Da anamnese", documento: "De um documento", receita: "De uma receita", profissional: "Anotado pela equipe" };
export const PLACE_LABEL: Record<MedPlace, string> = { clinic: "Na clínica", home: "Em casa" };
export const STATE_LABEL: Record<MedAppState, string> = { planned: "Prevista", late: "Atrasada", done: "Realizada", cancelled: "Cancelada", rescheduled: "Reagendada" };
export const ACTION_LABEL: Record<ReconcileAction, string> = { start: "Começar a usar", keep: "Manter como está", change: "Alterar a receita", suspend: "Suspender", discard: "Descartar o relato" };
export const INTERVAL_LABEL: Record<MedInterval, string> = { once: "Uma única vez", weekly: "Toda semana", monthly: "Todo mês", every_n_days: "A cada alguns dias" };

export function dateBR(iso: string | null | undefined): string {
  // Data com hora vira o dia de Brasília: às 21h ainda não é amanhã.
  if (iso && /T.*(Z|[+-]\d\d:?\d\d)$/.test(iso)) return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  return iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split("-").reverse().join("/") : "—";
}
export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function formatNumber(n: number): string {
  return Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 3 });
}
/** Dose e unidade nunca são inferidas: vazio fica vazio ("Dose não informada"). */
export function formatDose(dose: number | null | undefined, unit: string | null | undefined): string {
  if (dose == null) return "Dose não informada";
  return unit ? `${formatNumber(dose)} ${unit}` : `${formatNumber(dose)}`;
}
/** "2,5" ou "2.5" → 2.5; vazio/ruim → null. */
export function parseNumber(raw: string): number | null {
  const t = raw.trim().replace(",", ".");
  const n = Number(t);
  return t !== "" && Number.isFinite(n) && n > 0 && n <= 100000 ? Math.round(n * 1000) / 1000 : null;
}
export function intervalText(s: Pick<MedSchedule, "interval_kind" | "interval_n">): string {
  if (s.interval_kind === "once") return "Uma única vez";
  if (s.interval_kind === "weekly") return s.interval_n === 1 ? "Toda semana" : `A cada ${s.interval_n} semanas`;
  if (s.interval_kind === "monthly") return s.interval_n === 1 ? "Todo mês" : `A cada ${s.interval_n} meses`;
  return s.interval_n === 1 ? "Todo dia" : `A cada ${s.interval_n} dias`;
}
export function versionText(v: Pick<MedVersion, "dose" | "unit" | "route" | "frequency"> | null): string {
  if (!v) return "Sem receita registrada";
  return [formatDose(v.dose, v.unit), v.route, v.frequency].filter(Boolean).join(" · ");
}
export function validityText(from: string | null, to: string | null): string {
  if (!from && !to) return "Sem prazo informado";
  if (from && to) return `De ${dateBR(from)} até ${dateBR(to)}`;
  return from ? `Desde ${dateBR(from)}` : `Até ${dateBR(to)}`;
}
export function lateText(days: number): string {
  return days === 1 ? "Atrasada há 1 dia" : `Atrasada há ${days} dias`;
}

export interface FieldsForm { dose: string; unit: string; route: string; frequency: string; validFrom: string; validTo: string }
/** Valida dose/unidade/vigência: dose sem unidade não existe e nada é preenchido sozinho. */
export function validateFields(f: FieldsForm): string | null {
  if (f.dose.trim() !== "" && parseNumber(f.dose) === null) return "A dose precisa ser um número maior que zero (ex.: 2,5).";
  if (f.dose.trim() !== "" && f.unit.trim() === "") return "Informe a unidade da dose (mg, ml, UI…). Ela não é preenchida sozinha.";
  if (f.validFrom && f.validTo && f.validTo < f.validFrom) return "O fim da vigência não pode ser antes do início.";
  return null;
}
export function fieldsToPayload(f: FieldsForm) {
  const t = (s: string) => (s.trim() === "" ? null : s.trim());
  return { dose: parseNumber(f.dose), unit: t(f.unit), route: t(f.route), frequency: t(f.frequency), valid_from: t(f.validFrom), valid_to: t(f.validTo) };
}
export function fieldsFrom(v: { dose: number | null; unit: string | null; route: string | null; frequency: string | null; valid_from: string | null; valid_to: string | null } | null): FieldsForm {
  return { dose: v?.dose != null ? String(v.dose).replace(".", ",") : "", unit: v?.unit ?? "", route: v?.route ?? "", frequency: v?.frequency ?? "", validFrom: v?.valid_from ?? "", validTo: v?.valid_to ?? "" };
}

export interface ConfirmForm { doneOn: string; dose: string; unit: string; place: MedPlace; stockOn: boolean; stockAuthorized: boolean; lotId: string; qty: string; stockPick: string }
export function validateConfirm(f: ConfirmForm, today: string): string | null {
  if (!f.doneOn) return "Informe a data em que a aplicação foi feita.";
  if (f.doneOn > today) return "A data da aplicação não pode ser no futuro.";
  if (parseNumber(f.dose) === null) return "Informe a dose aplicada (ex.: 2,5). Ela não é preenchida sozinha.";
  if (f.unit.trim() === "") return "Informe a unidade da dose (mg, ml, UI…).";
  if (f.stockOn) {
    if (f.place !== "clinic") return "A baixa do estoque vale só para aplicação feita na clínica.";
    if (!f.stockPick) return "Escolha o item do estoque.";
    if (!f.lotId) return "Escolha o lote usado.";
    if (parseNumber(f.qty) === null) return "Informe a quantidade usada do estoque.";
    if (!f.stockAuthorized) return "Marque que você autoriza a baixa do estoque.";
  }
  return null;
}

export interface DeliveryForm { deliveredOn: string; quantity: string }
/** Entrega de canetas/doses ao paciente: data que não seja futura e quantidade inteira de 1 a 99 (a mesma regra do banco). */
export function validateDelivery(f: DeliveryForm, today: string): string | null {
  if (!f.deliveredOn) return "Informe a data da entrega.";
  if (f.deliveredOn > today) return "A data da entrega não pode ser no futuro.";
  if (!/^\d+$/.test(f.quantity.trim()) || Number(f.quantity) < 1 || Number(f.quantity) > 99) return "Informe a quantidade entregue (número inteiro de 1 a 99).";
  return null;
}
export const deliveryText = (n: number) => `${n} ${n === 1 ? "caneta/dose" : "canetas/doses"}`;

export interface ScheduleForm { kind: MedInterval; n: string; firstOn: string; place: MedPlace; patientNotice: string; proNotice: string }
export function validateSchedule(f: ScheduleForm, today: string): string | null {
  if (!f.firstOn) return "Informe a data da primeira aplicação.";
  if (f.firstOn < today) return "A data não pode ser anterior a hoje.";
  if (f.kind !== "once") {
    const n = Number(f.n);
    if (!Number.isInteger(n) || n < 1 || n > 365) return "Informe de quantos em quantos dias (1 a 365).";
    if ((f.kind === "weekly" || f.kind === "monthly") && n > 12) return "Para semanas ou meses, use até 12.";
  }
  const a = Number(f.patientNotice); const b = Number(f.proNotice);
  if (!Number.isInteger(a) || a < 0 || a > 30) return "O aviso ao paciente vai de 0 a 30 dias antes.";
  if (!Number.isInteger(b) || b < 0 || b > 90) return "A tarefa de revisão vai de 0 a 90 dias antes.";
  return null;
}

export const AUDIT_LABEL: Record<string, string> = {
  statement_added: "Relato registrado", reconciled_start: "Conciliado: começou a usar", reconciled_keep: "Conciliado: mantido", reconciled_change: "Conciliado: receita alterada",
  reconciled_suspend: "Conciliado: suspenso", reconciled_discard: "Relato descartado", suspended: "Suspenso", ended: "Tratamento encerrado", schedule_saved: "Agenda criada",
  schedule_changed: "Intervalo alterado", rescheduled: "Aplicação reagendada", cancelled: "Aplicação cancelada", confirmed: "Aplicação confirmada", patient_reported: "Paciente informou que aplicou",
  report_dismissed: "Relato de aplicação recusado", delivery_recorded: "Entrega registrada", delivery_removed: "Entrega apagada", exam_linked: "Exame vinculado", exam_unlinked: "Exame desvinculado", stock_out: "Baixa do estoque", review_done: "Revisão concluída",
};

/** Mensagem em português simples para o erro das RPCs (código/mensagem do banco). */
export function treatmentError(err: unknown): string {
  const e = err as { code?: string; message?: string } | null;
  const m = e?.message ?? "";
  const has = (s: string) => m.includes(s);
  if (has("ITEM_EXISTS")) return "Esse medicamento já está em uso. Use “Manter como está” ou “Alterar a receita”.";
  if (has("NO_CHANGE")) return "Nada mudou em relação à receita atual.";
  if (has("STATEMENT_EXISTS")) return "Já existe um relato esperando conferência para esse nome.";
  if (has("UNIT_REQUIRED")) return "Informe a unidade da dose (mg, ml, UI…). Ela não é preenchida sozinha.";
  if (has("DOSE_REQUIRED")) return "Informe a dose aplicada. Ela não é preenchida sozinha.";
  if (has("REASON_REQUIRED")) return "Escreva o motivo (pelo menos 3 letras).";
  if (has("CONFIRM_REQUIRED")) return "Confirme a mudança para continuar.";
  if (has("SCHEDULE_EXISTS")) return "Esse medicamento já tem uma agenda ativa. Use “Mudar intervalo”.";
  if (has("APPLICATION_EXISTS")) return "Já existe uma aplicação nesse dia.";
  if (has("NOT_PLANNED")) return "Essa aplicação já foi resolvida. Atualize a tela.";
  if (has("ITEM_NOT_ACTIVE")) return "Esse medicamento não está em uso.";
  if (has("LOT_EXPIRED")) return "Esse lote está vencido. Escolha outro lote. Nada foi registrado.";
  if (has("INSUFFICIENT_STOCK")) return "Saldo insuficiente no estoque. Nada foi registrado.";
  if (has("STOCK_ONLY_CLINIC")) return "A baixa do estoque vale só para aplicação feita na clínica.";
  if (has("STOCK_NOT_AUTHORIZED")) return "Marque que você autoriza a baixa do estoque.";
  if (has("STOCK_LOT_REQUIRED")) return "Escolha o item, o lote e a quantidade para dar baixa.";
  if (has("INVALID_LOT") || has("INVALID_ITEM") || has("INVALID_UNITS")) return "Item ou lote do estoque inválido. Escolha de novo.";
  if (has("INVALID_QUANTITY")) return "A quantidade entregue vai de 1 a 99.";
  if (has("STOCK_LINK_INCOMPLETE")) return "Escolha o item do estoque com a unidade.";
  if (has("INVALID_DATE")) return "Data inválida para essa ação.";
  if (has("INVALID_INTERVAL")) return "Intervalo inválido.";
  if (has("INVALID_PERIOD")) return "O fim da vigência não pode ser antes do início.";
  if (has("ALREADY_RESOLVED")) return "Esse relato já foi conferido. Atualize a tela.";
  if (e?.code === "42501" || has("forbidden")) return "Seu perfil não pode fazer isso. Prescrever medicamento é com quem é médico; suplemento, com nutricionista.";
  return "Não foi possível salvar. Tente de novo.";
}

// o que aconteceu de fato (realizada, reagendada) vem antes das canceladas; dentro de cada grupo, a mais recente primeiro
const HISTORY_RANK: Record<MedApp["status"], number> = { done: 0, rescheduled: 1, planned: 1, cancelled: 2 };
export function sortHistory(list: MedApp[]): MedApp[] {
  const when = (a: MedApp) => a.done_on ?? a.scheduled_on;
  return [...list].sort((a, b) => HISTORY_RANK[a.status] - HISTORY_RANK[b.status] || when(b).localeCompare(when(a)));
}

