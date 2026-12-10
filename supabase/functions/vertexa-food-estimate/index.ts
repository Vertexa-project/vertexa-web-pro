// vertexa-food-estimate — "Registrar o que comi" (Quadro #2575): estima itens, calorias e macros do que o paciente escreveu e/ou fotografou. verify_jwt=true.
// Entrada: { action:"estimate", text?, photo_path? } (photo_path = {patient_id}/arquivo no bucket privado food-photos, enviado pelo app).
// Saída: { mode:"demo"|"openai", items:[{name,quantity_text,kcal,protein_g,carb_g,fat_g,uncertain}], total, notice, used, limit }.
// Esta função NÃO grava o registro: o resultado é RASCUNHO; o paciente confere, edita e só então o app salva (food_entries, RLS própria).
// Sem OPENAI_API_KEY = modo demonstração (tabela pequena de alimentos comuns, aviso "estimativa de exemplo"). Limite de 30 estimativas por paciente por dia.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { jsonResponse, preflight } from "../_shared/cors.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import { supabaseUser } from "../_shared/supabaseUser.ts";
import { aiKey } from "../_shared/clinical/caller.ts";
import { estimateDemo } from "../_shared/foodestimate/demo.ts";
import { parseInput, sniffImageMime } from "../_shared/foodestimate/input.ts";
import { normalizeModelOutput } from "../_shared/foodestimate/model.ts";
import { openaiEstimate, type PhotoPayload } from "../_shared/foodestimate/openai.ts";
import { DAILY_LIMIT, MAX_PHOTO_BYTES, NOTICE_AI_DOWN, type FoodEstimate } from "../_shared/foodestimate/types.ts";

const BUCKET = "food-photos";

function toBase64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** verify_jwt=true: o gateway já validou a assinatura; aqui só lemos o `sub`. */
function jwtSub(token: string): string | null {
  try {
    const part = token.split(".")[1] ?? "";
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const p = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "=")));
    return p?.role === "authenticated" && typeof p.sub === "string" ? p.sub : null;
  } catch (_e) {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);

  const token = (req.headers.get("Authorization") ?? "").replace(/^bearer\s+/i, "").trim();
  const uid = token ? jwtSub(token) : null;
  if (!uid) return jsonResponse({ error: "unauthenticated" }, 401);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return jsonResponse({ error: "invalid_body" }, 400);
  if (body.action === "ping") return jsonResponse({ ok: true });

  // Quem chama tem que ser PACIENTE (profissional não usa este registro).
  const admin = supabaseAdmin();
  const { data: prof } = await admin.from("profiles").select("id").eq("auth_user_id", uid).maybeSingle();
  const { data: pat } = prof ? await admin.from("patients").select("id").eq("profile_id", prof.id).limit(1).maybeSingle() : { data: null };
  const patientId = (pat as { id?: string } | null)?.id;
  if (!patientId) return jsonResponse({ error: "forbidden" }, 403);

  const input = parseInput(body, patientId);
  if (!input.ok) return jsonResponse({ error: input.error }, input.error === "text_too_long" ? 413 : 400);

  // Foto: baixada com o JWT do paciente (RLS do Storage: só a própria pasta).
  let photo: PhotoPayload | null = null;
  if (input.photoPath) {
    const { data: blob, error } = await supabaseUser(req).storage.from(BUCKET).download(input.photoPath);
    if (error || !blob) return jsonResponse({ error: "file_not_found" }, 404);
    if (blob.size > MAX_PHOTO_BYTES) return jsonResponse({ error: "file_too_large" }, 413);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const mime = sniffImageMime(bytes);
    if (!mime) return jsonResponse({ error: "unsupported_type" }, 415);
    photo = { mime, base64: toBase64(bytes) };
  }

  // Limite diário (custo): reserva atômica no banco.
  const { data: take, error: takeErr } = await admin.rpc("food_estimate_take", { p_patient: patientId, p_limit: DAILY_LIMIT });
  if (takeErr) return jsonResponse({ error: "limit_check_failed" }, 500);
  if (!take?.allowed) return jsonResponse({ error: "daily_limit", limit: DAILY_LIMIT }, 429);

  const key = aiKey();
  let result: FoodEstimate = estimateDemo(input.text, photo != null);
  if (key) {
    let parsed: FoodEstimate | null = null;
    let providerDown = false;
    for (let attempt = 0; attempt < 2 && !parsed && !providerDown; attempt++) {
      try {
        parsed = normalizeModelOutput(await openaiEstimate(key, input.text, photo));
      } catch (_e) {
        providerDown = true; // falha de transporte/provedor não é erro de interpretação: não repete
      }
    }
    result = parsed ?? { ...result, notice: NOTICE_AI_DOWN };
  }
  return jsonResponse({ ...result, used: take.used, limit: DAILY_LIMIT });
});
