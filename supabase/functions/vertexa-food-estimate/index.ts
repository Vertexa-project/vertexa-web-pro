// vertexa-food-estimate — "Registrar o que comi" (Quadros #2575 e #3429): RECONHECE os alimentos do que o paciente escreveu e/ou fotografou. verify_jwt=true.
// Entrada: { action:"estimate", text?, photo_path?, meal_id? } (photo_path = {patient_id}/arquivo no bucket privado food-photos, enviado pelo app;
//   meal_id = refeição do plano a comparar). O modelo só devolve o prato e [{food, grams, confidence}]; calorias e macros vêm da calculadora (_shared/foodcalc).
// Saída: { mode:"demo"|"openai", dish, items:[{name, grams, confidence, uncertain, food_id, kcal_100g, protein_100g, carb_100g, fat_100g, kcal, protein_g, carb_g, fat_g, matched, quantity_text}],
//   total:{kcal,protein_g,carb_g,fat_g}, kcal_min, kcal_max (foto: ±12%), closest_option:{meal_id, option_index, code, name, kcal}|null, used, limit, notice }.
// Esta função NÃO grava o registro: o resultado é RASCUNHO; o paciente confere, edita e só então o app salva (food_entries, RLS própria).
// Limites por paciente por dia: 8 fotos e 30 textos. Cache pelo SHA-256 da imagem (food_estimate_cache): repetir a mesma foto não chama o modelo nem gasta limite.
// Cada geração fica registrada em vertexa_ai_events (tela, modo, tipo — sem texto, foto nem resultado). Sem OPENAI_API_KEY = modo demonstração.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { jsonResponse, preflight } from "../_shared/cors.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import { supabaseUser } from "../_shared/supabaseUser.ts";
import { aiKey } from "../_shared/clinical/caller.ts";
import { loadIndex } from "../_shared/foodcalc/load.ts";
import { runEstimate, type FlowDeps } from "../_shared/foodestimate/flow.ts";
import { cacheKey } from "../_shared/foodestimate/hash.ts";
import { parseInput, sniffImageMime } from "../_shared/foodestimate/input.ts";
import { normalizeRecognition } from "../_shared/foodestimate/model.ts";
import { openaiRecognize, type PhotoPayload } from "../_shared/foodestimate/openai.ts";
import { planMealFromRows } from "../_shared/foodestimate/result.ts";
import { DAILY_LIMIT, MAX_PHOTO_BYTES, PHOTO_DAILY_LIMIT } from "../_shared/foodestimate/types.ts";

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

/** Grava em segundo plano sem segurar a resposta. */
function background(p: PromiseLike<unknown>): void {
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  const safe = Promise.resolve(p).catch((e) => console.error("vertexa-food-estimate: segundo plano falhou", String(e)));
  if (rt?.waitUntil) rt.waitUntil(safe);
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
  // A base de alimentos (cache do processo) carrega junto da identificação do paciente, sem esperar uma pela outra.
  const ixP = loadIndex(admin).then((ix) => ({ ix }), () => null);
  const { data: prof } = await admin.from("profiles").select("id").eq("auth_user_id", uid).maybeSingle();
  const { data: pat } = prof ? await admin.from("patients").select("id, clinic_id").eq("profile_id", prof.id).limit(1).maybeSingle() : { data: null };
  const patientId = (pat as { id?: string } | null)?.id;
  const clinicId = (pat as { clinic_id?: string } | null)?.clinic_id;
  if (!patientId || !clinicId || !prof) return jsonResponse({ error: "forbidden" }, 403);

  const input = parseInput(body, patientId);
  if (!input.ok) return jsonResponse({ error: input.error }, input.error === "text_too_long" ? 413 : 400);

  // Foto: baixada com o JWT do paciente (RLS do Storage: só a própria pasta).
  let photo: PhotoPayload | null = null;
  let key: string | null = null;
  if (input.photoInline) {
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(input.photoInline), (c) => c.charCodeAt(0)); } catch (_e) { return jsonResponse({ error: "invalid_path" }, 400); }
    if (bytes.length > MAX_PHOTO_BYTES) return jsonResponse({ error: "file_too_large" }, 413);
    const mime = sniffImageMime(bytes);
    if (!mime) return jsonResponse({ error: "unsupported_type" }, 415);
    photo = { mime, base64: input.photoInline };
    key = await cacheKey(bytes, input.text);
  } else if (input.photoPath) {
    const { data: blob, error } = await supabaseUser(req).storage.from(BUCKET).download(input.photoPath);
    if (error || !blob) return jsonResponse({ error: "file_not_found" }, 404);
    if (blob.size > MAX_PHOTO_BYTES) return jsonResponse({ error: "file_too_large" }, 413);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const mime = sniffImageMime(bytes);
    if (!mime) return jsonResponse({ error: "unsupported_type" }, 415);
    photo = { mime, base64: toBase64(bytes) };
    key = await cacheKey(bytes, input.text);
  }

  const loaded = await ixP;
  if (!loaded) return jsonResponse({ error: "catalog_unavailable" }, 503);
  const ix = loaded.ix;
  const apiKey = aiKey();
  const hasPhoto = photo != null;

  const deps: FlowDeps = {
    ix,
    apiKey,
    cacheGet: async (hash) => {
      const { data } = await admin.from("food_estimate_cache").select("result").eq("patient_id", patientId).eq("hash", hash).maybeSingle();
      return data ? normalizeRecognition((data as { result: unknown }).result) : null;
    },
    cachePut: async (hash, rec) => {
      await admin.from("food_estimate_cache").upsert({ patient_id: patientId, hash, result: rec, created_at: new Date().toISOString() }, { onConflict: "patient_id,hash" });
    },
    take: async (kind) => {
      const limit = kind === "photo" ? PHOTO_DAILY_LIMIT : DAILY_LIMIT;
      const { data, error } = await admin.rpc(kind === "photo" ? "food_estimate_take_photo" : "food_estimate_take", { p_patient: patientId, p_limit: limit });
      return error || !data ? null : { allowed: Boolean(data.allowed), used: Number(data.used), limit };
    },
    usage: async (kind) => {
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
      const { data } = await admin.from("food_estimate_usage").select("n, photo_n").eq("patient_id", patientId).eq("day", day).maybeSingle();
      return Number((data as { n?: number; photo_n?: number } | null)?.[kind === "photo" ? "photo_n" : "n"] ?? 0);
    },
    recognize: (text, withPhoto) => openaiRecognize(apiKey ?? "", text || null, withPhoto ? photo : null),
    plan: async (mealId) => {
      // só refeição de plano DESTE paciente
      const { data: m } = await admin.from("meals").select("id, calories, code, dish, items, options, plan:nutrition_plans!inner(patient_id)").eq("id", mealId).eq("plan.patient_id", patientId).maybeSingle();
      if (!m) return null;
      const { data: rows } = await admin.from("meal_option_items").select("option_index, name, quantity, unit, grams_per_unit, kcal_100g").eq("meal_id", mealId);
      return planMealFromRows(m as never, (rows ?? []) as never);
    },
  };

  const out = await runEstimate(deps, { text: input.text, hasPhoto, cacheKey: key, mealId: input.mealId });
  if (out.status !== 200) return jsonResponse(out.body, out.status === 429 ? 429 : 500);

  // Registro da geração (sem texto, foto nem resultado — dado de saúde fica fora do log)
  background(admin.from("vertexa_ai_events").insert({
    clinic_id: clinicId, profile_id: prof.id, kind: "pedido", screen: "plano_alimentar", patient_id: patientId,
    mode: out.body.mode, intent: `food_estimate_${hasPhoto ? "foto" : "texto"}_${out.generation}`,
  }).then(({ error }) => { if (error) throw new Error(error.code ?? "insert"); }));
  return jsonResponse(out.body);
});
