// Adaptador de e-mail transacional (Resend) — Quadro #2114 · E8. Puro: sem Deno, sem supabase-js; `fetch` é injetável (teste).
// SIMULADO quando falta a chave (secret RESEND_API_KEY), o remetente (endereço da clínica ou RESEND_FROM_ADDRESS) ou a clínica não ligou o envio:
// nada é chamado na rede; quem chama grava o envio como 'simulated' com o conteúdo. Nenhum segredo vive no código nem no banco.

export type FetchLike = (input: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown>; text?: () => Promise<string> }>;

export interface EmailConfig {
  apiKey: string | null;
  /** Endereço de reserva (secret RESEND_FROM_ADDRESS) quando a clínica não definiu o dela. */
  defaultFromAddress: string | null;
}
export interface ClinicSender {
  enabled: boolean;
  fromName: string | null;
  fromAddress: string | null;
  replyTo: string | null;
  clinicName: string;
}
/** `key`: identificador do envio (communication_log.id). O Resend não manda duas vezes a mesma chave em 24 h, mesmo que a tela e a rotina peçam juntas. */
export interface OutgoingEmail { to: string; subject: string; text: string; key?: string }

export type SimulatedReason = "no_key" | "no_sender" | "disabled";
export type SendOutcome =
  | { mode: "simulated"; status: "simulated"; reason: SimulatedReason; providerId: null; error: null }
  | { mode: "real"; status: "sent"; providerId: string | null; error: null }
  | { mode: "real"; status: "failed"; providerId: null; error: string };

const ADDRESS_RE = /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/;
const RESEND_URL = "https://api.resend.com/emails";

export function cleanKey(raw: string | null | undefined): string | null {
  const k = (raw ?? "").trim();
  return k ? k : null;
}

/** Remetente efetivo: endereço da clínica, senão o de reserva. Nome da clínica entra no "Nome <endereço>" (sem aspas/quebra de linha). */
export function resolveSender(cfg: EmailConfig, clinic: ClinicSender): { address: string; header: string } | null {
  const address = [clinic.fromAddress, cfg.defaultFromAddress].map((a) => (a ?? "").trim().toLowerCase()).find((a) => ADDRESS_RE.test(a));
  if (!address) return null;
  const name = (clinic.fromName?.trim() || clinic.clinicName).replace(/["<>\r\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return { address, header: name ? `${name} <${address}>` : address };
}

/** Modo de envio: 'real' só com chave + remetente + envio ligado na clínica. A ordem do motivo é a que o texto da tela usa. */
export function resolveMode(cfg: EmailConfig, clinic: ClinicSender): { mode: "real" } | { mode: "simulated"; reason: SimulatedReason } {
  if (!clinic.enabled) return { mode: "simulated", reason: "disabled" };
  if (!cleanKey(cfg.apiKey)) return { mode: "simulated", reason: "no_key" };
  if (!resolveSender(cfg, clinic)) return { mode: "simulated", reason: "no_sender" };
  return { mode: "real" };
}

export async function sendEmail(cfg: EmailConfig, clinic: ClinicSender, mail: OutgoingEmail, fetchImpl: FetchLike): Promise<SendOutcome> {
  const m = resolveMode(cfg, clinic);
  if (m.mode === "simulated") return { mode: "simulated", status: "simulated", reason: m.reason, providerId: null, error: null };
  if (!ADDRESS_RE.test(mail.to.trim())) return { mode: "real", status: "failed", providerId: null, error: "Endereço do paciente inválido." };
  const sender = resolveSender(cfg, clinic) as { address: string; header: string };
  const payload: Record<string, unknown> = { from: sender.header, to: [mail.to.trim()], subject: mail.subject, text: mail.text };
  const reply = (clinic.replyTo ?? "").trim();
  if (ADDRESS_RE.test(reply)) payload.reply_to = reply;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15_000);
  try {
    const res = await fetchImpl(RESEND_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${cleanKey(cfg.apiKey)}`, "Content-Type": "application/json", ...(mail.key ? { "Idempotency-Key": `comm-${mail.key}` } : {}) },
      body: JSON.stringify(payload),
      signal: ctl.signal,
    });
    const body = (await res.json().catch(() => null)) as { id?: unknown; message?: unknown; name?: unknown } | null;
    if (!res.ok) {
      const why = typeof body?.message === "string" ? body.message : `HTTP ${res.status}`;
      return { mode: "real", status: "failed", providerId: null, error: `Resend ${res.status}: ${why}`.slice(0, 280) };
    }
    return { mode: "real", status: "sent", providerId: typeof body?.id === "string" ? body.id : null, error: null };
  } catch (e) {
    const aborted = e instanceof Error && e.name === "AbortError";
    return { mode: "real", status: "failed", providerId: null, error: aborted ? "Tempo esgotado ao falar com o serviço de e-mail." : "Não foi possível falar com o serviço de e-mail." };
  } finally {
    clearTimeout(timer);
  }
}

export const SIMULATED_TEXT: Record<SimulatedReason, string> = {
  disabled: "o envio está desligado nas configurações da clínica",
  no_key: "a chave do serviço de e-mail ainda não foi instalada",
  no_sender: "falta o endereço de remetente da clínica",
};
