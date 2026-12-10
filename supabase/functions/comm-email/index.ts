// comm-email — envia (ou SIMULA) o e-mail de um lembrete já registrado em communication_log (verify_jwt=true).
// Entrada: { log_id } → { mode: "real"|"simulated", status, reason? }   |   { action: "status", clinic_id } → { mode, reason? }.
// Segredos (NUNCA no código/banco): RESEND_API_KEY e, opcional, RESEND_FROM_ADDRESS. Sem eles, ou com o envio desligado na clínica: modo SIMULADO (nada sai).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { jsonResponse, preflight } from "../_shared/cors.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import { requireUser } from "../_shared/clinical/caller.ts";
import { drainAutoEmails, handleCommEmail, isServiceCaller, type Claim } from "../_shared/comms/handler.ts";
import { cleanKey, type FetchLike } from "../_shared/comms/email.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);
  const input = await req.json().catch(() => null);
  const admin = supabaseAdmin();
  // Rotina (Quadro #2570 E5): { action: "drain" } com a CHAVE DE SERVIÇO envia ou simula os e-mails automáticos pendentes. Qualquer outro chamador cai no fluxo do usuário.
  if ((input as { action?: unknown } | null)?.action === "drain") {
    if (!isServiceCaller(req.headers.get("Authorization"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "")) return jsonResponse({ error: "forbidden" }, 403);
    const res = await drainAutoEmails({
      cfg: { apiKey: cleanKey(Deno.env.get("RESEND_API_KEY")), defaultFromAddress: cleanKey(Deno.env.get("RESEND_FROM_ADDRESS")) },
      fetchImpl: fetch as unknown as FetchLike,
      pending: async (n) => { const { data, error } = await admin.rpc("comm_auto_pending", { p_limit: n }); if (error) throw error; return (data ?? []) as Claim[]; },
      finish: async (id, status, providerId, err) => { const { data, error } = await admin.rpc("comm_email_finish", { p_log: id, p_status: status, p_provider_id: providerId, p_error: err }); return !error && data === true; },
    }, 20).catch(() => null);
    return res ? jsonResponse(res, 200) : jsonResponse({ error: "drain_failed" }, 502);
  }
  const auth = await requireUser(req);
  if (auth instanceof Response) return auth;

  const res = await handleCommEmail(input, {
    cfg: { apiKey: cleanKey(Deno.env.get("RESEND_API_KEY")), defaultFromAddress: cleanKey(Deno.env.get("RESEND_FROM_ADDRESS")) },
    fetchImpl: fetch as unknown as FetchLike,
    claim: async (id) => {
      const { data, error } = await auth.user.rpc("comm_email_claim", { p_log: id });
      if (error) throw Object.assign(new Error(error.message), { code: error.code });
      return data as Claim;
    },
    finish: async (id, status, providerId, err) => {
      const { data, error } = await admin.rpc("comm_email_finish", { p_log: id, p_status: status, p_provider_id: providerId, p_error: err });
      return !error && data === true;
    },
    settings: async (clinicId) => {
      const { data, error } = await auth.user.rpc("comm_settings_get", { p_clinic: clinicId });
      if (error) throw error;
      return data as never;
    },
  });
  return jsonResponse(res.body, res.status);
});
