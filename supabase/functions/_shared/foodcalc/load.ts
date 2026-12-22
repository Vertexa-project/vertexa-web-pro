// Carrega a base da calculadora (catálogo GLOBAL, aliases e medidas) com cache curto na instância da função.
// Só linhas globais (clinic_id nulo): rótulo de clínica não entra aqui, para o cache nunca cruzar clínicas.
import { buildIndex, type CalcContext, type Index } from "./calc.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = { from: (t: string) => any };
const TTL_MS = 5 * 60 * 1000;
let cached: { at: number; ix: Index; ctx: CalcContext } | null = null;

export async function loadIndex(admin: Admin, now = Date.now()): Promise<Index> {
  if (cached && now - cached.at < TTL_MS) return cached.ix;
  const [f, a, u] = await Promise.all([
    admin.from("food_catalog").select("id, name, taco_name, source, kcal_100, protein_100, carb_100, fat_100, grams_per_unit, household_default, base_unit, fiber_100").is("clinic_id", null).eq("active", true).range(0, 4999),
    admin.from("food_aliases").select("food_id, alias_norm").range(0, 4999),
    admin.from("food_units").select("food_id, unit_norm, grams").range(0, 4999),
  ]);
  if (f.error || a.error || u.error) throw new Error("foodcalc_load_failed");
  const ctx: CalcContext = { foods: f.data ?? [], aliases: a.data ?? [], units: u.data ?? [] };
  const ix = buildIndex(ctx);
  cached = { at: now, ix, ctx };
  return ix;
}

/** Base padrão + alimentos da clínica de quem chama (lidos com o JWT dele: a RLS decide). Sem alimento próprio, devolve o índice em cache. */
export async function loadIndexFor(admin: Admin, user: Admin): Promise<Index> {
  const [base, own] = await Promise.all([
    loadIndex(admin),
    user.from("food_catalog").select("id, name, taco_name, source, kcal_100, protein_100, carb_100, fat_100, grams_per_unit, household_default, base_unit, fiber_100").eq("source", "rotulo").eq("active", true).range(0, 999),
  ]);
  if (own.error || !own.data?.length || !cached) return base;
  return buildIndex({ ...cached.ctx, foods: [...cached.ctx.foods, ...own.data] });
}
