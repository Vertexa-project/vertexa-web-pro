// Quadro #3429 — salvar a importação do plano real: meals.code/dish, options[].code/name e meal_option_items de TODAS as opções,
// com os valores por 100 g da calculadora (aqui a calculadora é a de verdade, sobre a amostra da base; o servidor só a carrega).
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { checkBlock, mealBlocks } from "@/lib/domain/docBlocks";
import { initConference } from "@/lib/domain/docImport";
import { calc as runCalc } from "../../../supabase/functions/_shared/foodcalc/calc";
import { fixtureIndex } from "../../../supabase/functions/_shared/foodcalc/fixtureContext";
import { readDemo } from "../../../supabase/functions/_shared/docread/demo";
import { confirmImport, freshProgress, type ConfirmDeps } from "./docImportConfirm";
import type { SaveNutritionPlanInput } from "./planMutations";

const TODAY = "2026-12-19";
const pages: string[] = JSON.parse(readFileSync(`${__dirname}/../../../supabase/functions/_shared/docread/fixtures/dieta-c3429-plano-real-7-dias.json`, "utf8"));
const result = readDemo({ kind: "dieta", pages, isImage: false, today: TODAY });
const ix = fixtureIndex();

function setup(calc?: ConfirmDeps["calc"]) {
  let state = initConference(result);
  for (const m of mealBlocks(result)) state = checkBlock(result, state, m.id, "Teste", "2026-12-19T12:00:00.000Z", TODAY);
  const saved: SaveNutritionPlanInput[] = [];
  const deps: ConfirmDeps = {
    createAssessment: vi.fn(), saveWorkout: vi.fn(),
    saveNutrition: vi.fn(async (i: SaveNutritionPlanInput) => { saved.push(i); }),
    registerDocument: vi.fn(async () => ({ id: "doc-1" })), resolve: vi.fn(async () => ({ ok: true })), removeObject: vi.fn(),
    calc,
  };
  const args = { kind: "dieta" as const, patientId: "pat-1", professionalId: "pro-1", canWrite: true, readId: "r1", path: "pat-1/1.pdf", mime: "application/pdf", size: 10, result, state, today: TODAY };
  return { deps, args, saved };
}
const real = vi.fn(async (items: { name: string; qty: number | null; unit: string | null }[]) => runCalc(ix, items).items);

describe("salvar o plano real importado", () => {
  it("grava code/dish, options[].code/name, kcal e os itens de todas as opções com valores por 100 g", async () => {
    const { deps, args, saved } = setup(real);
    await confirmImport(args, freshProgress(), deps);
    const meals = saved[0].meals;
    expect(meals.map((m) => [m.name, m.code, m.dish, m.calories])).toEqual([["Café da manhã", "B1", "Vitamina banana + whey", 453], ["Almoço", "A1", "Frango, arroz e legumes", 570], ["Lanche da tarde", "L1", "Iogurte, maçã e castanhas", 270], ["Jantar", "J1", "Frango panko crocante", 672]]);
    expect(meals[0].options).toEqual([
      { items: expect.any(Array), calories: 375, code: "B2", name: "Ovos + pão + fruta" },
      { items: expect.any(Array), calories: 417, code: "B3", name: "Iogurte + whey + banana" },
      { items: expect.any(Array), calories: 383, code: "B4", name: "Sanduíche de frango" },
    ]);
    const cafe = meals[0].optionItems!;
    expect(cafe.map((o) => o.option_index)).toEqual([1, 2, 3, 4]);
    expect(cafe[0].items[0]).toMatchObject({ name: "Banana", quantity: 100, unit: "g", kcal_100g: 98.25, protein_100g: 1.27, source: "calculadora: Banana" });
    expect(cafe[0].items[3]).toMatchObject({ name: "Leite desnatado", quantity: 250, unit: "ml", grams_per_unit: 1, kcal_100g: 35 });
    expect(cafe[1].items[0]).toMatchObject({ name: "Ovos", quantity: 2, unit: "un", grams_per_unit: 50, kcal_100g: 145.7 });
    expect(cafe[1].items[1]).toMatchObject({ name: "Pão integral", unit: "fatias", grams_per_unit: 25 });
    const total = meals.flatMap((m) => m.optionItems!).flatMap((o) => o.items);
    expect(total).toHaveLength(68);
    expect(total.every((i) => i.kcal_100g != null)).toBe(true); // todos os itens do plano real têm par
    expect(real).toHaveBeenCalledTimes(2); // 68 itens: dois lotes (a calculadora recusa acima de 60)
  });

  it("item sem par ou sem número fica com valores nulos (nunca zero) e o plano é salvo mesmo assim", async () => {
    const fake = vi.fn(async (items: { name: string; qty: number | null; unit: string | null }[]) => runCalc(ix, items.map((i) => (i.name === "Whey" ? { ...i, name: "Prato misterioso" } : i))).items);
    const { deps, args, saved } = setup(fake);
    await confirmImport(args, freshProgress(), deps);
    const whey = saved[0].meals[0].optionItems![0].items[1];
    expect(whey).toMatchObject({ name: "Whey", quantity: 30, unit: "g", kcal_100g: null, protein_100g: null, carb_100g: null, fat_100g: null, grams_per_unit: null, source: null });
  });

  it("calculadora fora do ar: salva igual, itens sem valores (os textos do plano continuam compatíveis)", async () => {
    const down = vi.fn(async () => { throw new Error("catalog_unavailable"); });
    const { deps, args, saved } = setup(down);
    await confirmImport(args, freshProgress(), deps);
    expect(saved).toHaveLength(1);
    expect(saved[0].meals[0].items[0]).toBe("Banana — 100 g");
    expect(saved[0].meals[0].optionItems![0].items[0]).toEqual({ name: "Banana", quantity: 100, unit: "g" });
    expect(saved[0].meals[0].code).toBe("B1");
  });

  it("sem calculadora injetada: mesmo caminho (compatível com quem chama sem ela)", async () => {
    const { deps, args, saved } = setup(undefined);
    await confirmImport(args, freshProgress(), deps);
    expect(saved[0].meals).toHaveLength(4);
  });
});
