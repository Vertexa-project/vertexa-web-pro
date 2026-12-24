// Comunicação integrada (Quadro #2114 · E8) — regras PURAS: modelo de texto, escolha de canal, opt-out e rótulos da caixa única.
// O servidor (comm_send) repete as regras de e-mail/opt-out; aqui elas só decidem o que a tela oferece e explica.
import { firstName, isoDateBRText } from "./patientReminders";

export type CommChannel = "app" | "email";
/** Quadro #3428 C11: a caixa do paciente também mostra o aviso mandado pelo WhatsApp. */
export type TimelineChannel = CommChannel | "whatsapp";
export type CommSource = "manual" | "care" | "secretary" | "reminder";
export type CommStatus = "pending" | "sent" | "simulated" | "failed" | "received";

export const MAX_COMM_BODY = 2000;
export const COMM_TOKENS = ["{nome}", "{data}", "{clinica}"] as const;
export const DEFAULT_COMM_TEMPLATE = "Olá, {nome}! Passando para lembrar do seu compromisso com a {clinica}, em {data}. Qualquer dúvida, fale com a gente pelo app.";
/** Exames pendentes não são um compromisso marcado. O servidor (comm_send, origem "secretary") usa o mesmo texto. */
export const PENDING_COMM_TEMPLATE = "Olá, {nome}! Passando para lembrar que há uma pendência sua com a {clinica}. Qualquer dúvida, fale com a gente pelo app.";
/** Lembrete manual sem data: não afirma um compromisso que pode não existir (Quadro #2660, D296). */
export const NO_DATE_COMM_TEMPLATE = "Olá, {nome}! Passando para lembrar do seu acompanhamento com a {clinica}. Qualquer dúvida, fale com a gente pelo app.";
export const EMAIL_SIMULATED_NOTICE = "E-mail em teste: nada sai até a clínica ligar o envio.";
export const MAX_TEMPLATE_LENGTH = 500;

/** Mesma conta do servidor (private.comm_render): primeiro nome, data DD/MM/AAAA ("breve" sem data) e nome da clínica. */
export function renderCommTemplate(template: string | null | undefined, ctx: { name: string | null | undefined; dateIso: string | null | undefined; clinic: string | null | undefined }): string {
  const tpl = template && template.trim() ? template.trim() : DEFAULT_COMM_TEMPLATE;
  const first = (ctx.name ?? "").trim().split(/\s+/)[0] || "paciente";
  const map: Record<string, string> = {
    "{nome}": first,
    "{data}": ctx.dateIso ? isoDateBRText(ctx.dateIso) : "breve",
    "{clinica}": (ctx.clinic ?? "").trim() || "clínica",
  };
  return tpl.replace(/\{(nome|data|clinica)\}/g, (m) => map[m]);
}

/** Variáveis desconhecidas, ex. "{exame}": o modelo da clínica só aceita as três do cartão. */
export function unknownTokens(template: string): string[] {
  const found = template.match(/\{[^{}\s]*\}/g) ?? [];
  return [...new Set(found.filter((t) => !(COMM_TOKENS as readonly string[]).includes(t)))];
}

export function validateTemplate(template: string): string | null {
  const t = template.trim();
  if (t.length > MAX_TEMPLATE_LENGTH) return `O modelo pode ter até ${MAX_TEMPLATE_LENGTH} letras.`;
  const bad = unknownTokens(t);
  if (bad.length > 0) return `Variável não reconhecida: ${bad.join(", ")}. Use ${COMM_TOKENS.join(", ")}.`;
  return null;
}

export interface PatientContact { email: string | null; accepts_email: boolean; has_app: boolean; can_email: boolean }

export function normalizeContact(raw: unknown): PatientContact {
  const r = (raw ?? {}) as Partial<PatientContact>;
  const email = typeof r.email === "string" && r.email.trim() ? r.email.trim() : null;
  const accepts = r.accepts_email !== false;
  return { email, accepts_email: accepts, has_app: r.has_app === true, can_email: email !== null && accepts };
}

export type BlockReason = "no_email" | "opt_out" | "no_app";
export const BLOCK_TEXT: Record<BlockReason, string> = {
  no_email: "Este paciente não tem e-mail cadastrado.",
  opt_out: "Este paciente não aceita e-mail.",
  no_app: "Este paciente ainda não tem conta no app.",
};

export interface ChannelOption { channel: CommChannel; label: string; available: boolean; reason: BlockReason | null }

/** O que o profissional pode escolher para ESTE paciente: app só com conta, e-mail só com e-mail E aceite. */
export function channelOptions(c: PatientContact): ChannelOption[] {
  return [
    { channel: "app", label: "App", available: c.has_app, reason: c.has_app ? null : "no_app" },
    { channel: "email", label: "E-mail", available: c.can_email, reason: c.can_email ? null : c.email === null ? "no_email" : "opt_out" },
  ];
}

/** Escolha da tela ("app", "email" ou os dois) → o que vai ao servidor e o que fica de fora, com o porquê. Nunca devolve canal bloqueado. */
export function resolveChannels(selected: CommChannel[], c: PatientContact): { send: CommChannel[]; blocked: { channel: CommChannel; reason: BlockReason }[] } {
  const opts = channelOptions(c);
  const send: CommChannel[] = [];
  const blocked: { channel: CommChannel; reason: BlockReason }[] = [];
  for (const o of opts) {
    if (!selected.includes(o.channel)) continue;
    if (o.available) send.push(o.channel);
    else blocked.push({ channel: o.channel, reason: o.reason as BlockReason });
  }
  return { send, blocked };
}

/** Marcado por padrão: todos os canais disponíveis (app e e-mail), para o profissional só tirar o que não quer. */
export function defaultChannels(c: PatientContact): CommChannel[] {
  return channelOptions(c).filter((o) => o.available).map((o) => o.channel);
}

export function validateBody(body: string): string | null {
  if (!body.trim()) return "Escreva a mensagem.";
  if (body.length > MAX_COMM_BODY) return `A mensagem pode ter até ${MAX_COMM_BODY} letras.`;
  return null;
}

export interface SendResultRaw { app: { status: string; reason?: BlockReason; log_id?: string } | null; email: { status: string; reason?: BlockReason; log_id?: string } | null }
export interface SendSummary { lines: string[]; ok: boolean }

/** Frase da confirmação depois de enviar (inclui "simulado" para o e-mail em teste). */
export function summarizeSend(raw: SendResultRaw, emailOutcome: { status: "sent" | "simulated" | "failed" | "unknown" } | null): SendSummary {
  const lines: string[] = [];
  let ok = true;
  if (raw.app) {
    if (raw.app.status === "sent") lines.push("App: enviado.");
    else { ok = false; lines.push(`App: não enviado. ${BLOCK_TEXT[raw.app.reason ?? "no_app"]}`); }
  }
  if (raw.email) {
    if (raw.email.status === "blocked") { ok = false; lines.push(`E-mail: não enviado. ${BLOCK_TEXT[raw.email.reason ?? "no_email"]}`); }
    else if (emailOutcome?.status === "sent") lines.push("E-mail: enviado.");
    else if (emailOutcome?.status === "simulated") lines.push("E-mail: simulado (em teste, nada saiu).");
    else { ok = false; lines.push("E-mail: não foi possível enviar agora. Ele fica na caixa como “falhou”, com opção de reenviar."); }
  }
  return { lines, ok };
}

export const CHANNEL_LABEL: Record<TimelineChannel, string> = { app: "App", email: "E-mail", whatsapp: "WhatsApp" };
export const STATUS_LABEL: Record<CommStatus, string> = { pending: "Aguardando envio", sent: "Enviado", simulated: "Simulado", failed: "Falhou", received: "Recebida" };
export const STATUS_TONE: Record<CommStatus, "muted" | "success" | "warning" | "destructive" | "info"> = {
  pending: "warning", sent: "success", simulated: "info", failed: "destructive", received: "muted",
};
export const SOURCE_LABEL: Record<string, string> = { manual: "Lembrete manual", care: "Cronograma", secretary: "Secretária", reminder: "Exame/retorno", chat: "Mensagem do app" };

export interface TimelineItem {
  id: string;
  at: string;
  kind: "message" | "reminder";
  channel: TimelineChannel;
  direction: "in" | "out";
  status: CommStatus;
  subject: string | null;
  body: string | null;
  error: string | null;
  to_email: string | null;
  by: string | null;
  source: string;
}

const STATUSES = new Set<string>(["pending", "sent", "simulated", "failed", "received"]);
export function normalizeTimeline(raw: unknown): TimelineItem[] {
  if (!Array.isArray(raw)) return [];
  return (raw as (Record<string, unknown> | null)[])
    .filter((r): r is Record<string, unknown> => r !== null && typeof r === "object")
    .filter((r) => typeof r.id === "string" && typeof r.at === "string" && STATUSES.has(String(r.status)))
    .map((r) => ({
      id: r.id as string,
      at: r.at as string,
      kind: r.kind === "message" ? "message" : "reminder",
      channel: r.channel === "email" || r.channel === "whatsapp" ? r.channel : "app",
      direction: r.direction === "in" ? "in" : "out",
      status: r.status as CommStatus,
      subject: typeof r.subject === "string" ? r.subject : null,
      body: typeof r.body === "string" ? r.body : null,
      error: typeof r.error === "string" ? r.error : null,
      to_email: typeof r.to_email === "string" ? r.to_email : null,
      by: typeof r.by === "string" ? r.by : null,
      source: typeof r.source === "string" ? r.source : "manual",
    }));
}

export type EmailMode = { mode: "real" } | { mode: "simulated"; reason: "no_key" | "no_sender" | "disabled" };
export const SIMULATED_REASON_TEXT: Record<"no_key" | "no_sender" | "disabled", string> = {
  disabled: "O envio está desligado nas configurações da clínica.",
  no_key: "A chave do serviço de e-mail ainda não foi instalada.",
  no_sender: "Falta o endereço de remetente da clínica.",
};

export function normalizeEmailMode(raw: unknown): EmailMode {
  const r = (raw ?? {}) as { mode?: string; reason?: string };
  if (r.mode === "real") return { mode: "real" };
  const reason = r.reason === "no_sender" || r.reason === "disabled" ? r.reason : "no_key";
  return { mode: "simulated", reason };
}

export { firstName };
