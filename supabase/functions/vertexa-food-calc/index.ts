// vertexa-food-calc — calculadora de alimentos ÚNICA (Quadro #3429). verify_jwt=true; qualquer usuário autenticado; não lê dado de paciente.
// POST { action:"calc", items:[{ name, qty, unit|null, food_id|null }], band?:boolean }
//   → { items:[{ name, food_id, food_name, grams, grams_per_unit, kcal_100g, protein_100g, carb_100g, fat_100g, kcal, protein_g, carb_g, fat_g, matched }], kcal, protein_g, carb_g, fat_g, unmatched, kcal_min?, kcal_max? }
// POST { action:"search", q, limit? } → { foods:[{ id, name, kcal_100g, protein_100g, carb_100g, fat_100g, household_default }] }
// Base: public.food_catalog (TACO/TBCA, linhas globais) + food_aliases + food_units. Item sem par volta matched=false (nunca inventa número).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { jsonResponse, preflight } from "../_shared/cors.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import { calc, search } from "../_shared/foodcalc/calc.ts";
import { parseCalcRequest } from "../_shared/foodcalc/input.ts";
import { loadIndexFor } from "../_shared/foodcalc/load.ts";
import { supabaseUser } from "../_shared/supabaseUser.ts";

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
  if (!token || !jwtSub(token)) return jsonResponse({ error: "unauthenticated" }, 401);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return jsonResponse({ error: "invalid_body" }, 400);
  if (body.action === "ping") return jsonResponse({ ok: true });

  const parsed = parseCalcRequest(body);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.error === "too_many_items" ? 413 : 400);
  let ix;
  try {
    ix = await loadIndexFor(supabaseAdmin(), supabaseUser(req));
  } catch (_e) {
    return jsonResponse({ error: "catalog_unavailable" }, 503);
  }
  if (parsed.action === "search") return jsonResponse({ foods: search(ix, parsed.q, parsed.limit) });
  return jsonResponse(calc(ix, parsed.items, { band: parsed.band }));
});
