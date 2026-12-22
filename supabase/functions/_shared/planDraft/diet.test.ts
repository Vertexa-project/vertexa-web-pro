import { describe, expect, it } from "vitest";
import { buildIndex, type CatalogFood } from "../foodcalc/calc.ts";
import { lineItems } from "../foodcalc/lines.ts";
import { dietContext, priceDraft } from "./diet.ts";

const food = (id: string, name: string, kcal: number, extra: Partial<CatalogFood> = {}): CatalogFood =>
  ({ id, name, taco_name: null, source: "TACO", kcal_100: kcal, protein_100: 1, carb_100: 2, fat_100: 3, grams_per_unit: null, household_default: null, ...extra });
const ix = buildIndex({ foods: [food("1", "Arroz", 128), food("2", "Banana", 98), food("3", "Granola da casa", 400, { source: "rotulo", grams_per_unit: 30 })], aliases: [], units: [] });

describe("rascunho de dieta: a conta é da base (#3428 C07)", () => {
  it("descarta o número do modelo; opção com item sem par fica sem calorias e avisa", () => {
    const out = priceDraft({ title: "Plano alimentar 1.600 kcal · Emagrecimento", warnings: [], meals: [
      { name: "Almoço", items: ["Arroz 100 g", "Banana (100 g)"], calories: 900, options: [{ items: ["Jaca 100 g"], calories: 900 }] },
    ] }, ix) as { title: string; totalKcal: number; warnings: string[]; meals: { calories: number | null; options: { calories: number | null }[] }[] };
    expect(out.meals[0].calories).toBe(226);
    expect(out.meals[0].options[0].calories).toBeNull();
    expect(out.totalKcal).toBe(226);
    expect(out.title).toBe("Plano alimentar 226 kcal · Emagrecimento");
    expect(out.warnings[0]).toContain("Jaca");
  });
  it("alimento da clínica entra pela unidade cadastrada", () => {
    expect(priceDraft({ meals: [{ items: ["2 un Granola da casa"], options: [] }] }, ix)).toMatchObject({ totalKcal: 240 });
    expect(lineItems("Arroz integral (100 g)")).toEqual([{ name: "Arroz integral", qty: 100, unit: "g" }]);
  });
  it("antropometria e rotina entram; o que falta é dito", () => {
    const c = dietContext({ measurements: { cintura_cm: 88 } }, { questions: [{ id: "q1", label: "Horário de treino" }], answers: { q1: "18h" } });
    expect(c.text).toContain("cintura cm: 88");
    expect(c.text).toContain("Horário de treino: 18h");
    expect(c.warnings).toEqual([]);
    expect(dietContext(null, null).warnings).toHaveLength(2);
  });
});
