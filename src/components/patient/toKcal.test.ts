import { expect, it } from "vitest";

import { toKcal } from "./NutritionPlanEditor";

it("calorias: vírgula decimal, ponto de milhar e texto que não é número", () => {
  expect(["450,5", "450.4", "1.600", "1.600,4", "1600", "325 kcal", "0"].map(toKcal)).toEqual([451, 450, 1600, 1600, 1600, 325, 0]);
  expect(["", "  ", "abc", "4,5,0", "-3"].map(toKcal)).toEqual([null, null, null, null, null]);
});
