// vertexa-food-photo-purge — retenção de 90 dias das fotos do prato (Quadro #3429). Caller = pg_cron (private.invoke_food_photo_purge, 1x/dia).
// Mesma autenticação de máquina do asaas-processor-cron (named secret `asaas_processor_cron`, header apikey): verify_jwt=false NÃO torna a função pública — sem a chave → 401.
// Lê a lista de fotos vencidas (RPC food_photos_expired, só service_role) e remove pelo Storage. Não toca em registro nenhum (o registro livre guarda só o caminho; o app mostra "foto expirada").
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "npm:@supabase/server@1.5.3";
import { purgeFoodPhotos } from "../_shared/foodestimate/retention.ts";

const BUCKET = "food-photos";

const handler = withSupabase({ auth: "secret:asaas_processor_cron", cors: "disabled" }, async (req, ctx) => {
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "method_not_allowed" }), { status: 405, headers: { "Content-Type": "application/json" } });
  const admin = ctx.supabaseAdmin;
  const rpc = admin.rpc.bind(admin) as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
  const out = await purgeFoodPhotos({
    expired: async (days, limit) => {
      const { data, error } = await rpc("food_photos_expired", { p_days: days, p_limit: limit });
      if (error) throw new Error("expired_list_failed");
      return ((data ?? []) as Array<{ name: string }>).map((r) => r.name);
    },
    remove: async (names) => {
      const { error } = await admin.storage.from(BUCKET).remove(names);
      return { error };
    },
  });
  return new Response(JSON.stringify(out), { status: out.failed > 0 ? 207 : 200, headers: { "Content-Type": "application/json" } });
});

Deno.serve(handler);
