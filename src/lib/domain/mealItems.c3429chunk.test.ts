import { describe, expect, it } from "vitest";
import { enrichMeals } from "@/lib/domain/mealItems";
import { optionLabel, parseOptions } from "@/lib/domain/mealOptions";
import type { MealInput } from "@/lib/api/planMutations";

const item = (n: number) => ({ name: `Alimento ${n}`, quantity: 100, unit: "g", grams_per_unit: null, kcal_100g: null, protein_100g: null, carb_100g: null, fat_100g: null, optional: false, source: null });
const meal = (k: number): MealInput => ({ name: `R${k}`, time: null, items: ["x"], calories: null, options: [], optionItems: [1, 2, 3, 4].map((o) => ({ option: o, items: Array.from({ length: 5 }, (_, i) => item(k * 100 + o * 10 + i)) })) } as unknown as MealInput);

describe("calculadora em lotes (Quadro #3429: 68 itens > limite de 60)", () => {
  it("divide em chamadas de até 50 e junta na mesma ordem", async () => {
    const meals = [0, 1, 2, 3].map(meal); // 80 itens
    const sizes: number[] = [];
    const out = await enrichMeals(meals, async (items) => { sizes.push(items.length); if (items.length > 60) throw new Error("too_many_items");
      return items.map((i) => ({ name: i.name, food_id: "f", food_name: i.name, grams: 100, grams_per_unit: null, kcal_100g: Number(i.name.split(" ")[1]), protein_100g: 1, carb_100g: 1, fat_100g: 1, kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0, matched: true })) as never; });
    expect(sizes).toEqual([50, 30]);
    const all = out.flatMap((m) => (m.optionItems ?? []).flatMap((o) => o.items));
    expect(all).toHaveLength(80);
    expect(all.every((i) => i.kcal_100g === Number(i.name.split(" ")[1]))).toBe(true);
  });
});

describe("rótulo da opção", () => {
  it("usa código e prato quando existem", () => {
    expect(optionLabel(2, "B2", "Pão com ovo")).toBe("B2 · Pão com ovo");
    expect(optionLabel(3, null, null)).toBe("Opção 3");
    expect(parseOptions([{ items: ["a"], calories: 1, code: "B2", name: "Pão" }])[0]).toMatchObject({ code: "B2", name: "Pão" });
  });
});
