// Regra da Edge Function comm-email, sem Deno: recebe o que precisa por injeção (RPCs, fetch, config) → testável.
import { resolveMode, sendEmail, type ClinicSender, type EmailConfig, type FetchLike, type SimulatedReason } from "./email.ts";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Claim { id: string; to: string; subject: string; body: string; clinic_name: string; email_enabled: boolean; from_name: string | null; from_address: string | null; reply_to: string | null }
export interface HandlerDeps {
  cfg: EmailConfig;
  fetchImpl: FetchLike;
  /** RPC comm_email_claim com o JWT do usuário. Lança com .code (SQLSTATE) quando o banco recusa. */
  claim: (logId: string) => Promise<Claim>;
  /** RPC comm_email_finish com service_role. */
  finish: (logId: string, status: "sent" | "simulated" | "failed", providerId: string | null, error: string | null) => Promise<boolean>;
  /** RPC comm_settings_get com o JWT do usuário (só para a ação 'status'). */
  settings: (clinicId: string) => Promise<{ email_enabled: boolean; from_name: string | null; from_address: string | null; reply_to: string | null; clinic_name: string }>;
}
export interface HandlerResult { status: number; body: Record<string, unknown> }

const sender = (c: { email_enabled: boolean; from_name: string | null; from_address: string | null; reply_to: string | null; clinic_name: string }): ClinicSender =>
  ({ enabled: c.email_enabled, fromName: c.from_name, fromAddress: c.from_address, replyTo: c.reply_to, clinicName: c.clinic_name });

export async function handleCommEmail(input: unknown, deps: HandlerDeps): Promise<HandlerResult> {
  const b = (input ?? {}) as { action?: unknown; log_id?: unknown; clinic_id?: unknown };
  if (b.action === "status") {
    if (typeof b.clinic_id !== "string" || !UUID_RE.test(b.clinic_id)) return { status: 400, body: { error: "invalid_clinic_id" } };
    try {
      const s = await deps.settings(b.clinic_id);
      const m = resolveMode(deps.cfg, sender(s));
      return { status: 200, body: m.mode === "real" ? { mode: "real" } : { mode: "simulated", reason: m.reason as SimulatedReason } };
    } catch {
      return { status: 403, body: { error: "forbidden" } };
    }
  }
  if (typeof b.log_id !== "string" || !UUID_RE.test(b.log_id)) return { status: 400, body: { error: "invalid_log_id" } };

  let claim: Claim;
  try {
    claim = await deps.claim(b.log_id);
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === "42501") return { status: 403, body: { error: "forbidden" } };
    if (code === "P0002") return { status: 404, body: { error: "not_found" } };
    if (code === "55000") return { status: 409, body: { error: "already_finished" } };
    if (code === "22023") return { status: 422, body: { error: "not_allowed", reason: "opt_out_or_no_email" } };
    return { status: 502, body: { error: "claim_failed" } };
  }

  const out = await sendEmail(deps.cfg, sender(claim), { to: claim.to, subject: claim.subject, text: claim.body, key: claim.id }, deps.fetchImpl);
  const saved = await deps.finish(claim.id, out.status, out.providerId, out.error).catch(() => false);
  if (!saved) return { status: 502, body: { error: "finish_failed", mode: out.mode, status: out.status } };
  return { status: 200, body: out.mode === "simulated" ? { mode: "simulated", status: "simulated", reason: out.reason } : { mode: "real", status: out.status, error: out.error } };
}

/** Chamador de serviço (cron/rotina): o cabeçalho Authorization traz a chave de serviço. Nunca vale com chave vazia. */
export function isServiceCaller(authHeader: string | null, serviceKey: string): boolean {
  const token = (authHeader ?? "").replace(/^bearer\s+/i, "").trim();
  return serviceKey.trim() !== "" && token === serviceKey.trim();
}

export interface DrainDeps {
  cfg: EmailConfig;
  fetchImpl: FetchLike;
  /** RPC comm_auto_pending (service_role): e-mails automáticos e mensagens rápidas ainda 'pending'. */
  pending: (limit: number) => Promise<Claim[]>;
  finish: HandlerDeps["finish"];
}
export interface DrainResult { processed: number; sent: number; simulated: number; failed: number }

/** Envia (ou simula, sem chave/remetente/envio ligado na clínica) os e-mails automáticos pendentes. Um que falha não derruba os outros. */
export async function drainAutoEmails(deps: DrainDeps, limit = 20): Promise<DrainResult> {
  const rows = await deps.pending(limit);
  const out: DrainResult = { processed: 0, sent: 0, simulated: 0, failed: 0 };
  for (const c of rows) {
    out.processed += 1;
    const r = await sendEmail(deps.cfg, sender(c), { to: c.to, subject: c.subject, text: c.body, key: c.id }, deps.fetchImpl);
    await deps.finish(c.id, r.status, r.providerId, r.error).catch(() => false);
    if (r.status === "sent") out.sent += 1; else if (r.status === "simulated") out.simulated += 1; else out.failed += 1;
  }
  return out;
}
