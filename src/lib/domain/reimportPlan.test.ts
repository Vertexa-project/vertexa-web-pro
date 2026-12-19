// Quadro #3429 — reprocessar o plano antigo achatado (nutrition_plans be9c6242…, 4 refeições). Entrada real: os itens como estão no banco (scripts/c3429/plano-achatado.json).
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { fixtureIndex } from "../../../supabase/functions/_shared/foodcalc/fixtureContext";
import { buildApplySql, buildUndoSql, dollar, enrichPatches, isFlattenedItems, matchMeals, pagesFromStoredItems, readPlanPages, type Backup, type StoredMeal } from "./reimportPlan";

const root = `${__dirname}/../../..`;
const stored: StoredMeal[] = JSON.parse(readFileSync(`${root}/scripts/c3429/plano-achatado.json`, "utf8"));
const pages: string[] = JSON.parse(readFileSync(`${root}/supabase/functions/_shared/docread/fixtures/dieta-c3429-plano-real-7-dias.json`, "utf8"));
const ix = fixtureIndex();

describe("reconhecer o plano achatado", () => {
  it("as 4 refeições do plano real estão achatadas; plano normal e item solto não", () => {
    expect(stored.map((m) => isFlattenedItems(m.items))).toEqual([true, true, true, true]);
    expect(isFlattenedItems(["Ovos — 2 un", "Pão integral — 2 fatias"])).toBe(false);
    expect(isFlattenedItems(["B1 · Vitamina banana"])).toBe(true);
    expect(isFlattenedItems(null)).toBe(false);
    expect(isFlattenedItems(["A2 - Arroz com feijão"])).toBe(true);
  });
});

describe("reler do PDF original", () => {
  const read = readPlanPages(pages)!;
  it("as 4 refeições lidas casam com as 4 gravadas (mesmo nome, mesma ordem)", () => {
    const m = matchMeals(stored, read.meals)!;
    expect(m.map((x) => [x.name, x.meal.code, x.meal.calories, (x.meal.options ?? []).length])).toEqual([["Café da manhã", "B1", 453, 3], ["Almoço", "A1", 570, 3], ["Lanche da tarde", "L1", 270, 3], ["Jantar", "J1", 672, 3]]);
  });
  it("não aplica quando a quantidade ou o nome das refeições não bate", () => {
    expect(matchMeals(stored.slice(0, 3), read.meals)).toBeNull();
    expect(matchMeals(stored.map((m, i) => (i === 1 ? { ...m, name: "Ceia" } : m)), read.meals)).toBeNull();
  });
  it("PDF que não é tabela com código: null", () => { expect(readPlanPages(["Almoço\nArroz 100 g"])).toBeNull(); });
  it("com a calculadora: todos os 68 itens ganham valores por 100 g", async () => {
    const patches = await enrichPatches(matchMeals(stored, read.meals)!, ix);
    const all = patches.flatMap((p) => p.meal.optionItems!).flatMap((o) => o.items);
    expect(all).toHaveLength(68);
    expect(all.every((i) => i.kcal_100g != null && i.source?.startsWith("calculadora"))).toBe(true);
  });
});

describe("último recurso: só os itens guardados", () => {
  it("remonta e lê o plano, mas perde o '+' do nome do prato (por isso só com ordem expressa)", () => {
    const r = readPlanPages(pagesFromStoredItems(stored));
    expect(r).not.toBeNull();
    const first = r!.meals[0];
    expect(first.code).toBe("B1");
    expect(first.dish).not.toBe("Vitamina banana + whey"); // lossy: o '+ whey' sumiu quando o leitor antigo quebrou o item
    expect(r!.meals.some((m) => (m.items ?? []).some((i) => /p[áa]gina|receita especial|Ingrediente/i.test(i)))).toBe(false);
  });
});

describe("SQL de aplicar e de desfazer", () => {
  it("dollar-quote nunca fecha cedo, mesmo com $ no texto", () => {
    expect(dollar({ a: "$rp$ x" })).toContain("$rpx$");
  });
  it("amostra versionada = o que o gerador produz (a prova SQL aplica a amostra no banco local)", async () => {
    const patches = await enrichPatches(matchMeals(stored, readPlanPages(pages)!.meals)!, ix);
    const apply = buildApplySql(patches);
    const backup: Backup = { plan_id: "c3429000-0000-4000-8000-0000000000aa", taken_at: "2026-12-19T12:00:00.000Z", meals: stored.map((m) => ({ ...m, code: null, dish: null })), option_items: [] };
    const undo = buildUndoSql(backup);
    if (process.env.UPDATE_SAMPLES) { writeFileSync(`${root}/scripts/c3429/reimport-apply.sample.sql`, apply); writeFileSync(`${root}/scripts/c3429/reimport-undo.sample.sql`, undo); }
    expect(readFileSync(`${root}/scripts/c3429/reimport-apply.sample.sql`, "utf8")).toBe(apply);
    expect(readFileSync(`${root}/scripts/c3429/reimport-undo.sample.sql`, "utf8")).toBe(undo);
    expect(apply.startsWith("begin;")).toBe(true);
    expect(apply.trimEnd().endsWith("commit;")).toBe(true);
  });
});
