// Calculadora de alimentos ÚNICA (Quadro #3429): nome + quantidade + unidade → gramas, kcal e macros, pela base food_catalog (TACO/TBCA).
// Casa por alias exato → nome normalizado → mesmos termos; NUNCA por parecença (item sem par volta matched=false, o app pede a escolha).
// Puro e testado; a Edge Function vertexa-food-calc só carrega as tabelas e chama aqui.
import { norm, tokens, tokensKey, wordsKey } from "./normalize.ts";
import { householdGrams, parseUnit, weightGrams, type UnitKey } from "./units.ts";

export const BAND = 0.12;

export interface CatalogFood {
  id: string; name: string; taco_name: string | null; source: string;
  kcal_100: number | null; protein_100: number | null; carb_100: number | null; fat_100: number | null;
  /** Fibra por 100 g (TACO); ausente/nula = sem dado, nunca zero. */
  fiber_100?: number | null;
  grams_per_unit: number | null; household_default: string | null; base_unit?: string | null;
}
export interface AliasRow { food_id: string; alias_norm: string }
export interface UnitRow { food_id: string | null; unit_norm: string; grams: number }
export interface CalcContext { foods: CatalogFood[]; aliases: AliasRow[]; units: UnitRow[] }

export interface Index {
  byId: Map<string, CatalogFood>;
  alias: Map<string, string>;
  names: Map<string, string[]>;
  toks: Map<string, string[]>;
  unitsBy: Map<string, number>;
  foods: CatalogFood[];
}

const num = (v: unknown): number | null => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const usable = (f: CatalogFood) => num(f.kcal_100) != null;

export function buildIndex(ctx: CalcContext): Index {
  const byId = new Map<string, CatalogFood>();
  const names = new Map<string, string[]>();
  const toks = new Map<string, string[]>();
  const push = (m: Map<string, string[]>, k: string, id: string) => { if (!k) return; const a = m.get(k) ?? []; if (!a.includes(id)) a.push(id); m.set(k, a); };
  for (const f of ctx.foods) {
    byId.set(f.id, f);
    push(names, wordsKey(f.name), f.id);
    if (f.taco_name) push(names, wordsKey(f.taco_name), f.id);
    push(toks, tokensKey(f.name), f.id);
    if (f.taco_name) push(toks, tokensKey(f.taco_name), f.id);
  }
  const alias = new Map<string, string>();
  for (const a of ctx.aliases) if (byId.has(a.food_id)) alias.set(wordsKey(a.alias_norm), a.food_id);
  // alimento da própria clínica (rótulo / Meus alimentos) vence o nome igual da base padrão
  for (const f of ctx.foods) if (f.source === "rotulo") alias.set(wordsKey(f.name), f.id);
  const unitsBy = new Map<string, number>();
  for (const u of ctx.units) unitsBy.set(`${u.food_id ?? "*"}|${u.unit_norm}`, Number(u.grams));
  return { byId, alias, names, toks, unitsBy, foods: ctx.foods };
}

/** Alimento do texto: alias → nome → mesmos termos (só se único e com calorias). null = sem par. */
export function findFood(ix: Index, text: string, foodId?: string | null): CatalogFood | null {
  if (foodId) { const f = ix.byId.get(foodId); return f ?? null; }
  const k = wordsKey(text);
  if (!k) return null;
  const a = ix.alias.get(k);
  if (a) return ix.byId.get(a) ?? null;
  const byName = (ix.names.get(k) ?? []).map((id) => ix.byId.get(id)!).filter(usable);
  if (byName.length === 1) return byName[0];
  if (byName.length > 1) return null;
  const byTok = (ix.toks.get(tokensKey(text)) ?? []).map((id) => ix.byId.get(id)!).filter(usable);
  return byTok.length === 1 ? byTok[0] : null;
}

/** Gramas de { qty, unit } para o alimento. Ordem: peso/volume direto → food_units do alimento → medida da base (household_default) → food_units genérica → null. */
export function gramsFor(ix: Index, food: CatalogFood, qty: number, unit: UnitKey | null): { grams: number | null; perUnit: number | null } {
  const u: UnitKey = unit ?? "un";
  const w = weightGrams(u, qty);
  // ml e l viram "gramas por unidade" (1 e 1000) para o simulador, que só converte unidade por grams_per_unit
  if (w != null) return { grams: w, perUnit: u === "ml" ? 1 : u === "l" ? 1000 : null };
  const own = food.source === "rotulo" && u === "un" ? num(food.grams_per_unit) : null;
  const per = ix.unitsBy.get(`${food.id}|${u}`) ?? householdGrams(food.household_default, u) ?? own ?? ix.unitsBy.get(`*|${u}`) ?? null;
  return per != null && per > 0 ? { grams: qty * per, perUnit: per } : { grams: null, perUnit: null };
}

export interface CalcItemIn { name: string; qty: number | null; unit: string | null; food_id?: string | null }
export interface CalcItemOut {
  name: string; food_id: string | null; food_name: string | null; grams: number | null; grams_per_unit: number | null;
  kcal_100g: number | null; protein_100g: number | null; carb_100g: number | null; fat_100g: number | null;
  kcal: number | null; protein_g: number | null; carb_g: number | null; fat_g: number | null; matched: boolean;
  /** Nulos = a fonte não traz fibra para o alimento. */
  fiber_100g?: number | null; fiber_g?: number | null;
}
export interface CalcOut {
  items: CalcItemOut[]; kcal: number; protein_g: number; carb_g: number; fat_g: number; unmatched: number;
  fiber_g?: number; fiber_missing?: number;
  kcal_min?: number; kcal_max?: number;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function calcItem(ix: Index, it: CalcItemIn): CalcItemOut {
  const food = findFood(ix, it.name, it.food_id);
  const none: CalcItemOut = { name: it.name, food_id: food?.id ?? null, food_name: food?.name ?? null, grams: null, grams_per_unit: null, kcal_100g: null, protein_100g: null, carb_100g: null, fat_100g: null, kcal: null, protein_g: null, carb_g: null, fat_g: null, fiber_100g: null, fiber_g: null, matched: false };
  if (!food) return none;
  const k100 = num(food.kcal_100);
  // macros ausentes na base (óleos, azeite) valem 0 quando há kcal; sem kcal o alimento não calcula
  const p100 = num(food.protein_100) ?? 0, c100 = num(food.carb_100) ?? 0, f100 = num(food.fat_100) ?? 0;
  if (k100 == null) return none;
  const fib = num(food.fiber_100);
  const base = { ...none, kcal_100g: k100, protein_100g: p100, carb_100g: c100, fat_100g: f100, fiber_100g: fib };
  if (it.qty == null || !(it.qty > 0)) return base;
  const unit = parseUnit(it.unit);
  if (it.unit && it.unit.trim() && !unit) return base; // unidade que não conhecemos: não chuta gramas
  const { grams, perUnit } = gramsFor(ix, food, it.qty, unit);
  if (grams == null) return { ...base, grams_per_unit: null };
  return {
    ...base, grams: r1(grams), grams_per_unit: perUnit != null ? r1(perUnit) : null,
    kcal: r1((grams * k100) / 100), protein_g: r1((grams * p100) / 100), carb_g: r1((grams * c100) / 100), fat_g: r1((grams * f100) / 100), fiber_g: fib == null ? null : r1((grams * fib) / 100), matched: true,
  };
}

export function sumItems(items: Array<Pick<CalcItemOut, "kcal" | "protein_g" | "carb_g" | "fat_g" | "matched" | "fiber_g">>): { kcal: number; protein_g: number; carb_g: number; fat_g: number; fiber_g: number; fiber_missing: number } {
  const s = { kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0, fiber_g: 0 };
  let fiberMissing = 0;
  for (const i of items) {
    if (i.fiber_g == null) fiberMissing++; else s.fiber_g += i.fiber_g;
    if (i.matched) { s.kcal += i.kcal ?? 0; s.protein_g += i.protein_g ?? 0; s.carb_g += i.carb_g ?? 0; s.fat_g += i.fat_g ?? 0; }
  }
  return { kcal: Math.round(s.kcal), protein_g: r1(s.protein_g), carb_g: r1(s.carb_g), fat_g: r1(s.fat_g), fiber_g: r1(s.fiber_g), fiber_missing: fiberMissing };
}

/** Faixa de ±12% do total (foto: o prato não é pesado). */
export function kcalBand(kcal: number): { kcal_min: number; kcal_max: number } {
  return { kcal_min: Math.round(kcal * (1 - BAND)), kcal_max: Math.round(kcal * (1 + BAND)) };
}

export function calc(ix: Index, items: CalcItemIn[], opts: { band?: boolean } = {}): CalcOut {
  const out = items.map((i) => calcItem(ix, i));
  const t = sumItems(out);
  return { items: out, ...t, unmatched: out.filter((i) => !i.matched).length, ...(opts.band ? kcalBand(t.kcal) : {}) };
}

export interface SearchHit { id: string; name: string; kcal_100g: number; protein_100g: number; carb_100g: number; fat_100g: number; household_default: string | null }

/** Busca da caixa de pesquisa: todos os termos digitados no nome; começa-com primeiro; só alimento com calorias. */
export function search(ix: Index, q: string, limit = 20): SearchHit[] {
  const qt = tokens(q);
  if (qt.length === 0) return [];
  const hits: Array<{ f: CatalogFood; r: number }> = [];
  for (const f of ix.foods) {
    if (!usable(f)) continue;
    const ft = tokens(`${f.name} ${f.taco_name ?? ""}`);
    if (!qt.every((t) => ft.some((x) => x.startsWith(t)))) continue;
    const starts = tokens(f.name)[0]?.startsWith(qt[0]) ? 0 : 1;
    const own = f.source === "TACO" ? 0 : 1;
    const raw = /\bcrua?\b/.test(norm(f.name)) ? 5 : 0; // cru só depois do que se come pronto
    hits.push({ f, r: starts * 10 + own * 2 + raw + Math.min(f.name.length, 100) / 1000 });
  }
  return hits.sort((a, b) => a.r - b.r || a.f.name.length - b.f.name.length || a.f.name.localeCompare(b.f.name, "pt-BR")).slice(0, Math.min(Math.max(limit, 1), 50)).map(({ f }) => ({
    id: f.id, name: f.name, kcal_100g: num(f.kcal_100)!, protein_100g: num(f.protein_100) ?? 0, carb_100g: num(f.carb_100) ?? 0, fat_100g: num(f.fat_100) ?? 0, household_default: f.household_default,
  }));
}
