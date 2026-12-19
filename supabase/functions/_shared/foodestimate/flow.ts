// Orquestração da estimativa (Quadro #3429) com tudo que é de fora injetado: banco (cache, limite, plano), modelo e calculadora.
// Ordem: cache da foto (não gasta limite) → limite (8 fotos/dia; texto 30) → modelo (só reconhece) → calculadora → opção do plano mais parecida.
import type { Index } from "../foodcalc/calc.ts";
import { estimateDemo } from "./demo.ts";
import { buildEstimate, type EstimateItem, type EstimateResponse, type PlanMeal } from "./result.ts";
import { normalizeRecognition, type Recognition } from "./model.ts";
import { DAILY_LIMIT, NOTICE_AI_DOWN, PHOTO_DAILY_LIMIT, type FoodEstimate } from "./types.ts";

export interface FlowDeps {
  ix: Index;
  apiKey: string | null;
  cacheGet(hash: string): Promise<Recognition | null>;
  cachePut(hash: string, rec: Recognition): Promise<void>;
  take(kind: "photo" | "text"): Promise<{ allowed: boolean; used: number; limit: number } | null>;
  usage(kind: "photo" | "text"): Promise<number>;
  recognize(text: string, hasPhoto: boolean): Promise<unknown>;
  plan(mealId: string): Promise<PlanMeal | null>;
}
export interface FlowInput { text: string; hasPhoto: boolean; cacheKey: string | null; mealId: string | null }
export type FlowResult = { status: 200; body: EstimateResponse; generation: "cache" | "model" | "demo" } | { status: 429; body: { error: "daily_limit"; limit: number; kind: "photo" | "text" } } | { status: 500; body: { error: "limit_check_failed" } };

/** Demo (sem chave): a tabela pequena de exemplo vira a mesma resposta nova (gramas e valores por 100 g), sem tocar na base. */
function demoToResponse(est: FoodEstimate, a: { used: number; limit: number }): EstimateResponse {
  const items = est.items.map((i): EstimateItem => {
    const p = i.per100;
    const ok = !i.uncertain && i.grams != null && p != null;
    return {
      name: i.name, food_id: null, food_name: ok ? i.name : null, grams: ok ? i.grams! : null, grams_per_unit: null,
      kcal_100g: ok ? p![0] : null, protein_100g: ok ? p![1] : null, carb_100g: ok ? p![2] : null, fat_100g: ok ? p![3] : null,
      kcal: i.kcal, protein_g: i.protein_g, carb_g: i.carb_g, fat_g: i.fat_g, matched: ok,
      confidence: i.uncertain ? "baixa" : "media", uncertain: i.uncertain, quantity_text: i.quantity_text,
    };
  });
  return { mode: "demo", dish: null, items, total: est.total, kcal_min: null, kcal_max: null, closest_option: null, used: a.used, limit: a.limit, notice: est.notice };
}

export async function runEstimate(d: FlowDeps, input: FlowInput): Promise<FlowResult> {
  const kind = input.hasPhoto ? "photo" : "text";
  const limit = input.hasPhoto ? PHOTO_DAILY_LIMIT : DAILY_LIMIT;
  const planP = input.mealId ? d.plan(input.mealId).catch(() => null) : Promise.resolve(null);

  // 1) cache da foto: mesma imagem não chama o modelo de novo e não gasta o limite
  if (input.cacheKey) {
    const hit = await d.cacheGet(input.cacheKey).catch(() => null);
    if (hit) {
      const used = await d.usage(kind).catch(() => 0);
      return { status: 200, generation: "cache", body: buildEstimate({ mode: "openai", rec: hit, ix: d.ix, photo: input.hasPhoto, plan: await planP, used, limit, cached: true }) };
    }
  }
  // 2) limite diário (reserva atômica no banco)
  const take = await d.take(kind);
  if (!take) return { status: 500, body: { error: "limit_check_failed" } };
  if (!take.allowed) return { status: 429, body: { error: "daily_limit", limit, kind } };

  // 3) reconhecimento
  const plan = await planP;
  if (d.apiKey) {
    let rec: Recognition | null = null;
    let down = false;
    for (let attempt = 0; attempt < 2 && !rec && !down; attempt++) {
      try {
        rec = normalizeRecognition(await d.recognize(input.text, input.hasPhoto));
      } catch (_e) {
        down = true; // falha de transporte/provedor não é erro de interpretação: não repete
      }
    }
    if (rec) {
      if (input.cacheKey && rec.items.length > 0) await d.cachePut(input.cacheKey, rec).catch(() => undefined);
      return { status: 200, generation: "model", body: buildEstimate({ mode: "openai", rec, ix: d.ix, photo: input.hasPhoto, plan, used: take.used, limit }) };
    }
    const demo = demoToResponse(estimateDemo(input.text, input.hasPhoto), { used: take.used, limit });
    return { status: 200, generation: "demo", body: { ...demo, notice: NOTICE_AI_DOWN } };
  }
  return { status: 200, generation: "demo", body: demoToResponse(estimateDemo(input.text, input.hasPhoto), { used: take.used, limit }) };
}
