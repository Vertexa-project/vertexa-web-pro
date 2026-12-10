// Mensagens automáticas da consulta e mensagens rápidas (Quadro #2570 · E5). Regras puras do navegador; quem decide o que sai é o banco.
export type MsgKind = "confirmacao" | "pedido_confirmacao" | "lembrete" | "remarcacao" | "cancelamento";
export type HistoryKind = MsgKind | "rapida";

export interface MsgKindMeta { kind: MsgKind; label: string; help: string; hasLead: boolean; leadLabel?: string }
/** Ordem da tela. Só o pedido de confirmação e o lembrete têm antecedência (horas antes da consulta). */
export const MSG_KINDS: MsgKindMeta[] = [
  { kind: "confirmacao", label: "Confirmação ao marcar", help: "Sai na hora em que a consulta é marcada.", hasLead: false },
  { kind: "pedido_confirmacao", label: "Pedido de confirmação de presença", help: "O paciente confirma pelo app, em Minhas consultas. Não sai se ele já confirmou.", hasLead: true, leadLabel: "Enviar quantas horas antes" },
  { kind: "lembrete", label: "Lembrete antes da consulta", help: "Sai antes da consulta. Se a consulta for remarcada, o aviso é reagendado.", hasLead: true, leadLabel: "Enviar quantas horas antes" },
  { kind: "remarcacao", label: "Aviso de remarcação", help: "Sai quando o horário da consulta muda.", hasLead: false },
  { kind: "cancelamento", label: "Aviso de cancelamento", help: "Sai quando a consulta é cancelada (pela clínica ou pelo paciente).", hasLead: false },
];
export const MSG_VARIABLES = ["paciente", "data", "hora", "local", "profissional", "link_teleconsulta", "clinica"] as const;
export const MSG_BODY_MAX = 1000;
export const MSG_LEAD_MAX = 168;

export interface MsgItem {
  kind: MsgKind; enabled: boolean; lead_hours: number | null; subject: string; body: string; send_app: boolean; send_email: boolean; custom: boolean;
  default_subject: string; default_body: string; lead_editable: boolean;
}
export interface MsgConfig { can_edit: boolean; items: MsgItem[]; variables: string[]; email_enabled: boolean }
export interface MsgItemInput { kind: MsgKind; enabled: boolean; lead_hours: number | null; subject: string; body: string; send_app: boolean; send_email: boolean }

export type HistoryStatus = "sent" | "simulated" | "pending" | "failed" | "scheduled" | "not_sent";
export interface MsgHistoryEntry { kind: HistoryKind; channel: "app" | "email" | null; status: HistoryStatus; at: string; subject: string | null; body: string | null; to_email: string | null; by_name: string | null; error?: string | null }

export interface QuickTemplate { id: string; title: string; body: string; active: boolean }
export interface QuickList { can_edit: boolean; variables: string[]; items: QuickTemplate[] }
export interface ChannelResult { status: "sent" | "simulated" | "pending" | "blocked"; reason?: "no_app" | "no_email" | "opt_out" }
export interface QuickResult { app?: ChannelResult | null; email?: ChannelResult | null }

export function unknownVariables(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\{([^{}]*)\}/g)) if (!(MSG_VARIABLES as readonly string[]).includes(m[1])) out.push(m[1]);
  return out;
}

const SAMPLE: Record<string, string> = { paciente: "Mariana", data: "15/12/2026", hora: "14:30", local: "Clínica principal — Rua Exemplo, 100", profissional: "Dra. Juliana", link_teleconsulta: "https://meet.jit.si/vertexa-…", clinica: "Sua clínica" };
/** Prévia do texto com dados de exemplo (o servidor monta o texto real). */
export function previewMessage(text: string): string {
  return text.replace(/\{([^{}]*)\}/g, (_m, k: string) => SAMPLE[k] ?? "").replace(/[ \t]+/g, " ").trim();
}

/** Erros por tipo, antes de salvar (o servidor confere de novo). */
export function validateMessageItems(items: Array<Pick<MsgItem, "kind" | "body" | "subject" | "lead_hours" | "lead_editable">>): Partial<Record<MsgKind, string>> {
  const errs: Partial<Record<MsgKind, string>> = {};
  for (const it of items) {
    const bad = [...unknownVariables(it.body), ...unknownVariables(it.subject)];
    if (bad.length > 0) errs[it.kind] = `Variável desconhecida: {${bad[0]}}. Use as variáveis da lista.`;
    else if (it.body.trim().length > MSG_BODY_MAX) errs[it.kind] = `O texto passa de ${MSG_BODY_MAX} caracteres.`;
    else if (it.subject.trim().length > 120) errs[it.kind] = "O título passa de 120 caracteres.";
    else if (it.lead_editable && (it.lead_hours == null || !Number.isInteger(it.lead_hours) || it.lead_hours < 1 || it.lead_hours > MSG_LEAD_MAX)) errs[it.kind] = `A antecedência vai de 1 a ${MSG_LEAD_MAX} horas.`;
  }
  return errs;
}

export function kindLabel(k: HistoryKind): string {
  if (k === "rapida") return "Mensagem rápida";
  return MSG_KINDS.find((m) => m.kind === k)?.label.replace("Confirmação ao marcar", "Confirmação").replace("Pedido de confirmação de presença", "Pedido de confirmação").replace("Lembrete antes da consulta", "Lembrete") ?? k;
}

export function historyStatusText(e: { status: HistoryStatus; channel: "app" | "email" | null }): string {
  const ch = e.channel === "app" ? "Aviso no app" : e.channel === "email" ? "E-mail" : "";
  if (e.status === "scheduled") return "Agendada";
  if (e.status === "not_sent") return "Não enviada";
  if (e.status === "simulated") return `${ch} simulado`;
  if (e.status === "pending") return `${ch} na fila`;
  if (e.status === "failed") return `${ch} com falha`;
  return `${ch} enviado`;
}

export function quickResultText(r: QuickResult): string {
  const parts: string[] = [];
  if (r.app) parts.push(r.app.status === "sent" ? "Aviso enviado no app." : "Sem app: esse paciente não tem conta no app, então o aviso não foi enviado.");
  if (r.email) {
    if (r.email.status === "simulated") parts.push("E-mail registrado como simulado (envio de e-mail desligado).");
    else if (r.email.status === "pending") parts.push("E-mail na fila de envio.");
    else if (r.email.status === "sent") parts.push("E-mail enviado.");
    else parts.push(r.email.reason === "opt_out" ? "Esse paciente não aceita e-mail." : "Esse paciente está sem e-mail cadastrado.");
  }
  return parts.join(" ");
}
