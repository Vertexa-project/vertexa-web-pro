// Reprocessar planos alimentares importados ANTES do leitor de tabela (Quadro #3429): regras puras do script scripts/c3429-reimport-planos.ts.
// Sem I/O. O plano antigo ficou "achatado": cabeçalho da tabela, códigos e kcal dentro dos itens e a página da receita como refeição.
// Aqui: reconhecer o plano achatado, ler de novo (do PDF original, ou do texto dos itens como último recurso), casar as refeições e gerar o SQL
// de aplicar (UPDATE no lugar: a refeição mantém o id e as marcas do paciente) e de desfazer (a partir da cópia JSON feita antes).
import { extractCodeTable } from "../../../supabase/functions/_shared/docread/dietCodes";
import { calc, type CalcItemOut, type Index } from "../../../supabase/functions/_shared/foodcalc/calc";
import { buildMeals, initConference } from "./docImport";
import { applyCalc, collectCalcItems, enrichMeals } from "./mealItems";
import type { MealInput } from "@/lib/api/planMutations";
import type { DocReadResult } from "../../../supabase/functions/_shared/docread/types";
import { readDemo } from "../../../supabase/functions/_shared/docread/demo";

export interface StoredMeal { id: string; name: string | null; time?: string | null; items: string[] | null; calories: number | null; order_index: number | null; options: unknown }

/** Plano achatado: algum item é o cabeçalho "Código / prato…" ou começa com código de prato ("B1 · …"). */
export function isFlattenedItems(items: string[] | null | undefined): boolean {
  return (items ?? []).some((i) => /c[oó]digo\s*\/\s*prato/i.test(i) || /^[A-Za-z]{1,2}\d{1,2}\s*[·\-–—.:]\s*\S/.test(i.trim()));
}

/** Leitura de um PDF/texto por páginas → refeições prontas para gravar (null = não é plano em tabela com código). */
export function readPlanPages(pages: string[]): { result: DocReadResult; meals: MealInput[] } | null {
  const t = extractCodeTable(pages);
  if (!t) return null;
  const result = readDemo({ kind: "dieta", pages, isImage: false });
  return { result, meals: buildMeals(result, initConference(result)) };
}

/** Último recurso: remonta o texto da tabela a partir dos itens guardados. PERDE o "+" do nome do prato (o leitor antigo o tirou): só aplica com ordem expressa. */
export function pagesFromStoredItems(meals: StoredMeal[]): string[] {
  const lines: string[] = [];
  for (const m of [...meals].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))) {
    const items = (m.items ?? []).filter((i) => !/^plano alimentar\b.*p[áa]gina\s*\d+$/i.test(i.trim()));
    const cut = items.findIndex((i) => /^receita especial\b/i.test(i.trim()));
    lines.push(m.name ?? "", "Código / prato Ingredientes (quantidade) kcal");
    let row = "";
    for (const it of cut >= 0 ? items.slice(0, cut) : items) {
      if (/c[oó]digo\s*\/\s*prato/i.test(it)) continue;
      if (/^[A-Za-z]{1,2}\d{1,2}\s*[·\-–—.:]\s*\S/.test(it.trim())) { if (row) lines.push(row); row = it.trim(); }
      else row = `${row} ${row.includes(",") || /\d/.test(row) ? "; " : ""}${it.trim()}`.trim();
    }
    if (row) lines.push(row);
  }
  return [lines.join("\n")];
}

export interface MealPatch { id: string; name: string | null; meal: MealInput }

/** Casa as refeições lidas com as gravadas: mesmo nome (sem acento/caixa) na mesma ordem. null = quantidade ou nomes diferentes (não aplica). */
export function matchMeals(existing: StoredMeal[], read: MealInput[]): MealPatch[] | null {
  const key = (s: string | null) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const ex = [...existing].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
  if (ex.length !== read.length) return null;
  const out: MealPatch[] = [];
  for (let i = 0; i < ex.length; i++) {
    if (key(ex[i].name) !== key(read[i].name)) return null;
    out.push({ id: ex[i].id, name: ex[i].name, meal: read[i] });
  }
  return out;
}

export const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
/** JSON como literal dollar-quoted (nunca fecha cedo, mesmo com cifrão no texto). */
export function dollar(json: unknown): string {
  const text = JSON.stringify(json);
  let tag = "rp";
  while (text.includes(`$${tag}$`)) tag += "x";
  return `$${tag}$${text}$${tag}$::jsonb`;
}

/** Com a calculadora (a mesma do servidor, sobre a base já carregada), os itens ganham os valores por 100 g. */
export async function enrichPatches(patches: MealPatch[], ix: Index): Promise<MealPatch[]> {
  const meals = await enrichMeals(patches.map((p) => p.meal), async (items) => calc(ix, items).items as CalcItemOut[]);
  return patches.map((p, i) => ({ ...p, meal: meals[i] }));
}
export { applyCalc, collectCalcItems };

/** SQL de APLICAR: tudo numa transação; atualiza a refeição no lugar (mesmo id) e troca os itens estruturados. */
export function buildApplySql(patches: MealPatch[]): string {
  const meals = patches.map((p) => ({
    id: p.id, items: p.meal.items, calories: p.meal.calories, options: p.meal.options ?? [], code: p.meal.code ?? null, dish: p.meal.dish ?? null,
  }));
  const rows = patches.flatMap((p) => (p.meal.optionItems ?? []).flatMap((o) => o.items.map((i, k) => ({ meal_id: p.id, option_index: o.option_index, position: k + 1, ...i }))));
  return `begin;
update public.meals m set items = coalesce((select array_agg(x order by o) from jsonb_array_elements_text(d->'items') with ordinality t(x, o)), '{}'), calories = nullif(d->>'calories', '')::int,
  options = coalesce(d->'options', '[]'::jsonb), code = nullif(d->>'code', ''), dish = nullif(d->>'dish', '')
  from jsonb_array_elements(${dollar(meals)}) d where m.id = (d->>'id')::uuid;
delete from public.meal_option_items where meal_id in (select (d->>'id')::uuid from jsonb_array_elements(${dollar(meals)}) d);
insert into public.meal_option_items (meal_id, option_index, position, name, quantity, unit, grams_per_unit, kcal_100g, protein_100g, carb_100g, fat_100g, optional, source)
select (r->>'meal_id')::uuid, (r->>'option_index')::smallint, (r->>'position')::int, left(r->>'name', 120), nullif(r->>'quantity', '')::numeric, left(nullif(r->>'unit', ''), 30), nullif(r->>'grams_per_unit', '')::numeric,
       nullif(r->>'kcal_100g', '')::numeric, nullif(r->>'protein_100g', '')::numeric, nullif(r->>'carb_100g', '')::numeric, nullif(r->>'fat_100g', '')::numeric, false, left(nullif(r->>'source', ''), 80)
  from jsonb_array_elements(${dollar(rows)}) r;
commit;
`;
}

export interface Backup { plan_id: string; taken_at: string; meals: Array<StoredMeal & { code?: string | null; dish?: string | null }>; option_items: Array<Record<string, unknown>> }

/** SQL de DESFAZER: devolve as colunas das refeições e os itens estruturados exatamente como estavam na cópia. */
export function buildUndoSql(b: Backup): string {
  const meals = b.meals.map((m) => ({ id: m.id, items: m.items ?? [], calories: m.calories, options: m.options ?? [], code: m.code ?? null, dish: m.dish ?? null }));
  return `begin;
update public.meals m set items = coalesce((select array_agg(x order by o) from jsonb_array_elements_text(d->'items') with ordinality t(x, o)), '{}'), calories = nullif(d->>'calories', '')::int,
  options = coalesce(d->'options', '[]'::jsonb), code = nullif(d->>'code', ''), dish = nullif(d->>'dish', '')
  from jsonb_array_elements(${dollar(meals)}) d where m.id = (d->>'id')::uuid;
delete from public.meal_option_items where meal_id in (select (d->>'id')::uuid from jsonb_array_elements(${dollar(meals)}) d);
insert into public.meal_option_items (id, meal_id, option_index, position, name, quantity, unit, grams_per_unit, kcal_100g, protein_100g, carb_100g, fat_100g, optional, source, created_at)
select (r->>'id')::uuid, (r->>'meal_id')::uuid, (r->>'option_index')::smallint, (r->>'position')::int, r->>'name', nullif(r->>'quantity', '')::numeric, r->>'unit', nullif(r->>'grams_per_unit', '')::numeric,
       nullif(r->>'kcal_100g', '')::numeric, nullif(r->>'protein_100g', '')::numeric, nullif(r->>'carb_100g', '')::numeric, nullif(r->>'fat_100g', '')::numeric, coalesce((r->>'optional')::boolean, false), r->>'source', (r->>'created_at')::timestamptz
  from jsonb_array_elements(${dollar(b.option_items)}) r;
commit;
`;
}
