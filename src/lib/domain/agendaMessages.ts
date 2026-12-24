// Mensagens automáticas da consulta e mensagens rápidas (Quadro #2570 · E5). Regras puras do navegador; quem decide o que sai é o banco.
export type MsgKind = "confirmacao" | "pedido_confirmacao" | "lembrete" | "remarcacao" | "cancelamento" | "cobranca" | "avaliacao";
export type HistoryKind = MsgKind | "rapida";

export interface MsgKindMeta { kind: MsgKind; label: string; help: string; hasLead: boolean; leadLabel?: string }
/** Ordem da tela. Só o pedido de confirmação, o lembrete e a cobrança têm antecedência (horas antes da consulta). */
export const MSG_KINDS: MsgKindMeta[] = [
  { kind: "confirmacao", label: "Confirmação ao marcar", help: "Sai na hora em que a consulta é marcada.", hasLead: false },
  { kind: "pedido_confirmacao", label: "Pedido de confirmação de presença", help: "O paciente confirma ou remarca pelo {link}, sem senha, ou pelo app. Não sai se ele já confirmou.", hasLead: true, leadLabel: "Enviar quantas horas antes" },
  { kind: "lembrete", label: "Lembrete antes da consulta", help: "Sai antes da consulta, com o {link} para confirmar ou remarcar. Se a consulta for remarcada, o aviso é reagendado.", hasLead: true, leadLabel: "Enviar quantas horas antes" },
  { kind: "remarcacao", label: "Aviso de remarcação", help: "Sai quando o horário da consulta muda.", hasLead: false },
  { kind: "cancelamento", label: "Aviso de cancelamento", help: "Sai quando a consulta é cancelada (pela clínica ou pelo paciente).", hasLead: false },
  { kind: "cobranca", label: "Cobrança por Pix", help: "Só para consulta com valor e pagamento pendente. O {link} mostra o valor e a sua chave Pix até a consulta. O sistema não confere o Pix: marque como pago na agenda.", hasLead: true, leadLabel: "Enviar quantas horas antes" },
  { kind: "avaliacao", label: "Pedido de avaliação", help: "Sai 2 horas depois da consulta marcada como realizada. O {link} leva para o endereço de avaliação da clínica.", hasLead: false },
];
export const MSG_VARIABLES = ["nome", "paciente", "data", "hora", "local", "profissional", "link", "link_teleconsulta", "valor", "clinica"] as const;
export const MSG_BODY_MAX = 1000;
export const MSG_LEAD_MAX = 168;

export interface MsgItem {
  kind: MsgKind; enabled: boolean; lead_hours: number | null; subject: string; body: string; send_app: boolean; send_email: boolean; custom: boolean;
  default_subject: string; default_body: string; lead_editable: boolean;
}
/** Dados da clínica que as mensagens usam. */
export interface MsgSettings { review_url: string | null; pix_key: string | null; pix_holder: string | null }
export interface MsgConfig { settings?: MsgSettings; can_edit: boolean; items: MsgItem[]; variables: string[]; email_enabled: boolean }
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

const SAMPLE: Record<string, string> = { nome: "Mariana", link: "https://app.vertexa.app.br/consulta/…", valor: "R$ 350,00", paciente: "Mariana", data: "15/12/2026", hora: "14:30", local: "Clínica principal — Rua Exemplo, 100", profissional: "Dra. Juliana", link_teleconsulta: "https://meet.jit.si/vertexa-…", clinica: "Sua clínica" };
/** Prévia do texto com dados de exemplo (o servidor monta o texto real). */
export function previewMessage(text: string): string {
  return text.replace(/\{([^{}]*)\}/g, (_m, k: string) => SAMPLE[k] ?? "").replace(/[ \t]+/g, " ").trim();
}

/** O que falta nos dados da clínica para ligar a cobrança e a avaliação. */
export function validateMsgSettings(s: { review_url: string; pix_key: string }, items: Array<Pick<MsgItem, "kind" | "enabled">>): { review_url?: string; pix_key?: string } {
  const on = (k: MsgKind) => items.some((i) => i.kind === k && i.enabled);
  const errs: { review_url?: string; pix_key?: string } = {};
  const url = s.review_url.trim(), key = s.pix_key.trim();
  if (url && !/^https:\/\/\S+$/.test(url)) errs.review_url = "Cole o endereço completo, começando com https://";
  else if (!url && on("avaliacao")) errs.review_url = "Informe o endereço de avaliação para ligar o pedido de avaliação.";
  if (key && key.length < 5) errs.pix_key = "Confira a chave Pix.";
  else if (!key && on("cobranca")) errs.pix_key = "Informe a chave Pix para ligar a cobrança.";
  return errs;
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
