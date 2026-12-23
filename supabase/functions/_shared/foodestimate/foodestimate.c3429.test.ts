// Quadro #3429 — a IA só RECONHECE (prato + [{food, grams, confidence}]); a conta é da calculadora; faixa ±12% na foto;
// opção do plano mais parecida; limite 8 fotos/dia (texto 30); cache pelo SHA-256 da imagem.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { calc, type Index } from "../foodcalc/calc";
import { fixtureIndex } from "../foodcalc/fixtureContext";
import { parseQtyText } from "../foodcalc/units";
import { readDemo } from "../docread/demo";
import { runEstimate, type FlowDeps } from "./flow";
import { cacheKey, sha256Hex } from "./hash";
import { buildUserPrompt, normalizeRecognition, scrubText, SYSTEM_PROMPT, type Recognition } from "./model";
import { buildEstimate, closestOption, planMealFromRows, type PlanMeal } from "./result";
import { DAILY_LIMIT, PHOTO_BAND, PHOTO_DAILY_LIMIT } from "./types";
import { parseInput } from "./input";

const ix: Index = fixtureIndex();
const PAT = "00000000-0000-0000-0000-0000000000e1";
const MEAL = "11111111-1111-4111-8111-111111111111";

// plano real: almoço = 4 opções (A1..A4) com itens e kcal declarados
const pages: string[] = JSON.parse(readFileSync(`${__dirname}/../docread/fixtures/dieta-c3429-plano-real-7-dias.json`, "utf8"));
const read = readDemo({ kind: "dieta", pages, isImage: false });
const lunch: PlanMeal = {
  id: MEAL,
  options: read.groups.filter((g) => g.title === "Almoço").sort((a, b) => a.option! - b.option!).map((g, i) => ({
    index: i + 1, code: g.code!, name: g.dish!, kcal: Number(read.fields.find((f) => f.key === `${g.id}.kcal`)!.value),
    foods: read.fields.filter((f) => f.group === g.id && /\.i\d+$/.test(f.key)).map((f) => f.label),
  })),
};

const arrozFrango: Recognition = { dish: "Prato de arroz com frango", items: [
  { food: "arroz branco cozido", grams: 150, confidence: "alta" }, { food: "peito de frango grelhado", grams: 170, confidence: "alta" },
  { food: "legumes cozidos", grams: 150, confidence: "media" }, { food: "azeite", grams: 5, confidence: "baixa" },
] };

describe("o modelo só reconhece", () => {
  it("o prompt não pede nem aceita calorias e não leva dado pessoal", () => {
    expect(SYSTEM_PROMPT).toMatch(/NÃO calcule calorias/);
    expect(buildUserPrompt("arroz e frango, falar com maria@x.com 11 91234-5678 cpf 123.456.789-09", false)).not.toMatch(/maria|91234|123\.456/);
    expect(scrubText("comi arroz 200 g")).toBe("comi arroz 200 g");
  });
  it("valida o JSON: gramas limitadas, confiança desconhecida = baixa, item sem nome some", () => {
    const r = normalizeRecognition({ dish: " Prato  ", items: [{ food: "Arroz", grams: 99999, confidence: "alta" }, { food: "", grams: 10, confidence: "alta" }, { food: "Feijão", grams: "80,5", confidence: "?" }, { food: "Sal", grams: -1, confidence: "alta", kcal: 999 }] })!;
    expect(r.dish).toBe("Prato");
    expect(r.items).toEqual([{ food: "Arroz", grams: 3000, confidence: "alta" }, { food: "Feijão", grams: 80.5, confidence: "baixa" }, { food: "Sal", grams: 0, confidence: "baixa" }]);
    expect(JSON.stringify(r)).not.toMatch(/kcal/); // número de caloria do modelo nunca entra
  });
  it("recusa o que não é o formato; lista vazia válida = não reconheci comida", () => {
    expect(normalizeRecognition(null)).toBeNull();
    expect(normalizeRecognition({})).toBeNull();
    expect(normalizeRecognition({ dish: "x", items: [{ kcal: 10 }] })).toBeNull();
    expect(normalizeRecognition({ dish: "", items: [] })).toEqual({ dish: null, items: [] });
  });
});

describe("resposta nova (a conta é da calculadora)", () => {
  const r = buildEstimate({ mode: "openai", rec: arrozFrango, ix, photo: true, plan: lunch, used: 1, limit: 8 });
  it("itens com gramas, valores por 100 g, kcal e macros; total e campos antigos", () => {
    expect(r.dish).toBe("Prato de arroz com frango");
    expect(r.items[0]).toMatchObject({ name: "Arroz branco cozido", grams: 150, confidence: "alta", uncertain: false, matched: true, kcal_100g: 128.26, kcal: 192.4, quantity_text: "150 g", food_name: "Arroz branco cozido" });
    expect(r.items[3]).toMatchObject({ name: "Azeite", uncertain: true, confidence: "baixa", matched: true });
    const manual = calc(ix, arrozFrango.items.map((i) => ({ name: i.food, qty: i.grams, unit: "g" })));
    expect(r.total).toEqual({ kcal: manual.kcal, protein_g: manual.protein_g, carb_g: manual.carb_g, fat_g: manual.fat_g, fiber_g: manual.fiber_g, fiber_missing: manual.fiber_missing });
    expect(r.total.kcal).toBe(560);
    expect(r.used).toBe(1);
    expect(r.limit).toBe(8);
  });
  it("faixa ±12% só na foto (560 → 493–627); texto sem faixa", () => {
    expect(PHOTO_BAND).toBe(0.12);
    expect([r.kcal_min, r.kcal_max]).toEqual([493, 627]);
    const t = buildEstimate({ mode: "openai", rec: arrozFrango, ix, photo: false, plan: null, used: 1, limit: 30 });
    expect([t.kcal_min, t.kcal_max]).toEqual([null, null]);
  });
  it("item sem par: matched=false, número 0 para o app velho, marcado para escolher; não entra no total", () => {
    const x = buildEstimate({ mode: "openai", rec: { dish: "Moqueca", items: [{ food: "moqueca de peixe", grams: 200, confidence: "alta" }, { food: "arroz branco cozido", grams: 100, confidence: "alta" }] }, ix, photo: true, plan: null, used: 1, limit: 8 });
    expect(x.items[0]).toMatchObject({ matched: false, uncertain: true, food_id: null, kcal_100g: null, kcal: 0, grams: 200 });
    expect(x.total.kcal).toBe(128);
  });
  it("nada reconhecido: lista vazia, sem faixa e aviso de erro da foto", () => {
    const x = buildEstimate({ mode: "openai", rec: { dish: null, items: [] }, ix, photo: true, plan: lunch, used: 1, limit: 8 });
    expect(x).toMatchObject({ items: [], kcal_min: null, closest_option: null });
    expect(x.notice).toMatch(/Não consegui reconhecer o prato/);
  });
});

describe("opção do plano mais parecida", () => {
  it("prato de arroz + frango + legumes é a A1 do almoço", () => {
    const r = buildEstimate({ mode: "openai", rec: arrozFrango, ix, photo: true, plan: lunch, used: 1, limit: 8 });
    expect(r.closest_option).toEqual({ meal_id: MEAL, option_index: 1, code: "A1", name: "Frango, arroz e legumes", kcal: 570 });
  });
  it("arroz + feijão + frango + salada é a A2; carne com batata é a A3", () => {
    const a2 = buildEstimate({ mode: "openai", ix, photo: true, plan: lunch, used: 1, limit: 8, rec: { dish: "x", items: [
      { food: "arroz cozido", grams: 130, confidence: "alta" }, { food: "feijão cozido", grams: 120, confidence: "alta" }, { food: "frango grelhado", grams: 140, confidence: "alta" }, { food: "salada", grams: 100, confidence: "alta" }] } });
    expect(a2.closest_option).toMatchObject({ option_index: 2, code: "A2" });
    const a3 = buildEstimate({ mode: "openai", ix, photo: true, plan: lunch, used: 1, limit: 8, rec: { dish: "x", items: [
      { food: "patinho moído", grams: 150, confidence: "alta" }, { food: "batata cozida", grams: 200, confidence: "alta" }] } });
    expect(a3.closest_option).toMatchObject({ option_index: 3, code: "A3" });
  });
  it("nada em comum com o plano (pizza) ou sem refeição: null", () => {
    expect(buildEstimate({ mode: "openai", ix, photo: true, plan: lunch, used: 1, limit: 8, rec: { dish: "pizza", items: [{ food: "pizza", grams: 200, confidence: "alta" }] } }).closest_option).toBeNull();
    expect(closestOption(ix, [{ name: "Arroz", food_id: null }], 100, null)).toBeNull();
  });
  it("monta as opções do plano a partir das linhas do banco (itens estruturados ou texto)", () => {
    const p = planMealFromRows(
      { id: MEAL, calories: 570, code: "A1", dish: "Frango, arroz e legumes", items: ["Arroz cozido — 150 g"], options: [{ items: ["Feijão cozido — 120 g", "Salada — 100 g"], calories: null, code: "A2", name: "Arroz, feijão e frango" }] },
      [{ option_index: 1, name: "Arroz cozido", quantity: 150, unit: "g", kcal_100g: 128 }, { option_index: 1, name: "Frango", quantity: 100, unit: "g", kcal_100g: 160 }],
    );
    expect(p.options[0]).toMatchObject({ index: 1, code: "A1", kcal: 570, foods: ["Arroz cozido", "Frango"] });
    expect(p.options[1]).toMatchObject({ index: 2, code: "A2", name: "Arroz, feijão e frango", kcal: null, foods: ["Feijão cozido", "Salada"] });
    // sem kcal declarada: soma dos itens estruturados
    const q = planMealFromRows({ id: MEAL, calories: null, items: [] }, [{ option_index: 1, name: "Arroz", quantity: 150, unit: "g", kcal_100g: 128 }, { option_index: 1, name: "Frango", quantity: 100, unit: "g", kcal_100g: 160 }]);
    expect(q.options[0].kcal).toBe(352);
  });
});

describe("fluxo: cache, limite e modelo", () => {
  function mk(over: Partial<FlowDeps> = {}) {
    const counts = { photo: 0, text: 0 };
    const cache = new Map<string, Recognition>();
    const recognize = vi.fn(async () => ({ dish: arrozFrango.dish, items: arrozFrango.items }));
    const deps: FlowDeps = {
      ix, apiKey: "k",
      cacheGet: async (h) => cache.get(h) ?? null,
      cachePut: async (h, r) => { cache.set(h, r); },
      take: async (kind) => { const limit = kind === "photo" ? PHOTO_DAILY_LIMIT : DAILY_LIMIT; if (counts[kind] >= limit) return { allowed: false, used: limit, limit }; counts[kind]++; return { allowed: true, used: counts[kind], limit }; },
      usage: async (kind) => counts[kind],
      recognize, plan: async () => lunch, ...over,
    };
    return { deps, counts, cache, recognize };
  }
  const photo = (n: number) => ({ text: "", hasPhoto: true, cacheKey: `hash-${n}`, mealId: MEAL });

  it("foto: modelo chamado, resultado com faixa e opção do plano, cache gravado", async () => {
    const { deps, cache, recognize } = mk();
    const r = await runEstimate(deps, photo(1));
    expect(r.status).toBe(200);
    if (r.status !== 200) return;
    expect(r.generation).toBe("model");
    expect(r.body).toMatchObject({ mode: "openai", used: 1, limit: 8, kcal_min: 493, kcal_max: 627, closest_option: { code: "A1" } });
    expect(recognize).toHaveBeenCalledTimes(1);
    expect(cache.has("hash-1")).toBe(true);
  });
  it("a mesma foto não chama o modelo de novo nem gasta o limite", async () => {
    const { deps, counts, recognize } = mk();
    await runEstimate(deps, photo(1));
    const again = await runEstimate(deps, photo(1));
    expect(again.status === 200 && again.generation).toBe("cache");
    expect(again.status === 200 && again.body.cached).toBe(true);
    expect(recognize).toHaveBeenCalledTimes(1);
    expect(counts.photo).toBe(1);
  });
  it("limite: a 9ª foto do dia é recusada (429, limite 8) e o texto continua livre até 30", async () => {
    const { deps, recognize } = mk();
    for (let n = 1; n <= 8; n++) expect((await runEstimate(deps, photo(n))).status).toBe(200);
    const nine = await runEstimate(deps, photo(9));
    expect(nine).toEqual({ status: 429, body: { error: "daily_limit", limit: 8, kind: "photo" } });
    expect(recognize).toHaveBeenCalledTimes(8);
    const text = await runEstimate(deps, { text: "arroz e frango", hasPhoto: false, cacheKey: null, mealId: null });
    expect(text.status).toBe(200);
    expect(text.status === 200 && text.body).toMatchObject({ limit: 30, used: 1, kcal_min: null });
    for (let n = 2; n <= 30; n++) await runEstimate(deps, { text: "arroz", hasPhoto: false, cacheKey: null, mealId: null });
    expect(await runEstimate(deps, { text: "arroz", hasPhoto: false, cacheKey: null, mealId: null })).toEqual({ status: 429, body: { error: "daily_limit", limit: 30, kind: "text" } });
  });
  it("foto repetida com o limite já esgotado ainda responde (cache não gasta)", async () => {
    const { deps } = mk();
    for (let n = 1; n <= 8; n++) await runEstimate(deps, photo(n));
    expect((await runEstimate(deps, photo(3))).status).toBe(200);
  });
  it("falha no banco do limite → 500; provedor fora do ar → modo de exemplo com aviso; resposta inválida duas vezes idem", async () => {
    expect((await runEstimate(mk({ take: async () => null }).deps, photo(1))).status).toBe(500);
    const down = mk({ recognize: async () => { throw new Error("vertexa_provider_500"); } });
    const r = await runEstimate(down.deps, { text: "2 fatias de pizza de calabresa", hasPhoto: false, cacheKey: null, mealId: null });
    expect(r.status === 200 && r.generation).toBe("demo");
    expect(r.status === 200 && r.body.notice).toMatch(/não respondeu/);
    expect(down.counts.text).toBe(1);
    const spy = vi.fn(async () => ({ lixo: true }));
    await runEstimate(mk({ recognize: spy }).deps, { text: "x", hasPhoto: false, cacheKey: null, mealId: null });
    expect(spy).toHaveBeenCalledTimes(2);
  });
  it("modo demonstração (sem chave): mesma resposta nova, com gramas e valores por 100 g", async () => {
    const r = await runEstimate(mk({ apiKey: null }).deps, { text: "2 fatias de pizza de calabresa e 1 lata de coca", hasPhoto: false, cacheKey: null, mealId: null });
    expect(r.status === 200 && r.body.mode).toBe("demo");
    if (r.status !== 200) return;
    expect(r.body.items[0]).toMatchObject({ name: "Pizza de calabresa", grams: 220, kcal_100g: 270, kcal: 594, matched: true, quantity_text: "2 fatias" });
    expect(r.body.total.kcal).toBe(741);
  });
  it("modelo devolve lista vazia: não cacheia e avisa", async () => {
    const empty = mk({ recognize: async () => ({ dish: "", items: [] }) });
    const r = await runEstimate(empty.deps, photo(7));
    expect(r.status === 200 && r.body.notice).toMatch(/Não consegui reconhecer/);
    expect(empty.cache.size).toBe(0);
  });
});

describe("hash e entrada", () => {
  it("SHA-256 da imagem (valor conhecido) e chave diferente quando há texto junto", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    const img = new Uint8Array([1, 2, 3]);
    expect(await cacheKey(img, "")).toBe(await sha256Hex(img));
    expect(await cacheKey(img, "sem sal")).not.toBe(await cacheKey(img, ""));
    expect(await cacheKey(img, " Sem Sal ")).toBe(await cacheKey(img, "sem sal"));
  });
  it("meal_id opcional e validado", () => {
    expect(parseInput({ action: "estimate", text: "x", meal_id: MEAL }, PAT)).toMatchObject({ ok: true, mealId: MEAL });
    expect(parseInput({ action: "estimate", text: "x", meal_id: "abc" }, PAT)).toEqual({ ok: false, error: "invalid_meal" });
    expect(parseInput({ action: "estimate", text: "x" }, PAT)).toMatchObject({ ok: true, mealId: null });
  });
  it("calculadora reconhece a quantidade em texto (reuso)", () => { expect(parseQtyText("150 g")).toMatchObject({ qty: 150 }); });
});

describe("retenção das fotos (90 dias)", () => {
  it("remove os lotes pela API do Storage e pára quando não sai nada", async () => {
    const { purgeFoodPhotos, PHOTO_RETENTION_DAYS } = await import("./retention");
    expect(PHOTO_RETENTION_DAYS).toBe(90);
    let pool = Array.from({ length: 230 }, (_, i) => `${PAT}/f${i}.jpg`);
    const removed: string[][] = [];
    const out = await purgeFoodPhotos({
      expired: async (days) => { expect(days).toBe(90); return pool.slice(0, 500); },
      remove: async (names) => { removed.push(names); pool = pool.filter((n) => !names.includes(n)); return { error: null }; },
    });
    expect(out).toEqual({ removed: 230, failed: 0, rounds: 1 });
    expect(removed.map((x) => x.length)).toEqual([100, 100, 30]);
    const stuck = await purgeFoodPhotos({ expired: async () => ["a/1.jpg"], remove: async () => ({ error: new Error("storage down") }) });
    expect(stuck).toEqual({ removed: 0, failed: 1, rounds: 0 });
  });
});
