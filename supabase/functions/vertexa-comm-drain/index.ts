// vertexa-comm-drain — entrega os e-mails automáticos e as mensagens rápidas pendentes (Quadro #2660). Caller = pg_cron (private.invoke_comm_drain, só quando há pendente).
// Mesma autenticação de máquina do vertexa-food-photo-purge (named secret `asaas_processor_cron`, header apikey): verify_jwt=false NÃO torna a função pública — sem a chave → 401.
// Clínica com o envio desligado continua em SIMULADO (regra em _shared/comms/email.ts).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "npm:@supabase/server@1.5.3";
import { drainAutoEmails, type Claim } from "../_shared/comms/handler.ts";
import { cleanKey, type FetchLike } from "../_shared/comms/email.ts";

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const handler = withSupabase({ auth: "secret:asaas_processor_cron", cors: "disabled" }, async (req, ctx) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const admin = ctx.supabaseAdmin;
  const rpc = admin.rpc.bind(admin) as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
  const res = await drainAutoEmails({
    cfg: { apiKey: cleanKey(Deno.env.get("RESEND_API_KEY")), defaultFromAddress: cleanKey(Deno.env.get("RESEND_FROM_ADDRESS")) },
    fetchImpl: fetch as unknown as FetchLike,
    pending: async (n) => {
      const { data, error } = await rpc("comm_auto_pending", { p_limit: n });
      if (error) throw new Error("pending_failed");
      return (data ?? []) as Claim[];
    },
    finish: async (id, status, providerId, err) => {
      const { data, error } = await rpc("comm_email_finish", { p_log: id, p_status: status, p_provider_id: providerId, p_error: err });
      return !error && data === true;
    },
  }, 20).catch(() => null);
  return res ? json(res, 200) : json({ error: "drain_failed" }, 502);
});

Deno.serve(handler);
