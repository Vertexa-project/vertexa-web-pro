// Contexto da calculadora para TESTES: amostra real da base (food_catalog, TACO) + as sementes da migração (seed.ts), com os mesmos joins do SQL.
import { readFileSync } from "node:fs";
import { buildIndex, type CalcContext, type CatalogFood, type Index } from "./calc.ts";
import { ALIASES, NEW_FOODS, UNITS, type Ref } from "./seed.ts";
import { norm } from "./normalize.ts";

export function fixtureContext(): CalcContext {
  const base = JSON.parse(readFileSync(`${__dirname}/fixtures/catalogo-taco-amostra.json`, "utf8")) as Array<CatalogFood & { taco_number: number | null }>;
  const added: Array<CatalogFood & { taco_number: number | null }> = NEW_FOODS.map((f, i) => ({
    id: `new-${i}`, name: f.name, taco_name: null, source: f.source, taco_number: null, kcal_100: f.kcal, protein_100: f.p, carb_100: f.c, fat_100: f.f,
    grams_per_unit: f.gpu, household_default: f.household, base_unit: f.base,
  }));
  const foods = [...base, ...added];
  const idOf = (r: Ref): string | null => (r[0] === "T" ? foods.find((f) => f.source === "TACO" && f.taco_number === r[1])?.id : foods.find((f) => f.name === r[1] && f.source !== "TACO")?.id) ?? null;
  return {
    foods,
    aliases: ALIASES.flatMap(([a, r]): CalcContext["aliases"] => { const id = idOf(r); return id ? [{ food_id: id, alias_norm: norm(a) }] : []; }),
    units: UNITS.flatMap(([r, unit, grams]): CalcContext["units"] => { if (!r) return [{ food_id: null, unit_norm: unit, grams }]; const id = idOf(r); return id ? [{ food_id: id, unit_norm: unit, grams }] : []; }),
  };
}
export const fixtureIndex = (): Index => buildIndex(fixtureContext());
