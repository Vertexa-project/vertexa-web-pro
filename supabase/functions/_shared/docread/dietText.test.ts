import { describe, expect, it } from "vitest";
import { freeTextToPlan, readDietText } from "./dietText.ts";

describe("texto livre → refeições (#3428 C07)", () => {
  it("parágrafo corrido vira refeições com horário e itens", () => {
    expect(freeTextToPlan("Café da manhã às 7h: 2 ovos, uma fatia de pão integral e 1 banana. No almoço 100 g de arroz + 120 g de frango")).toBe(
      "07:00 - Café da manhã\n2 ovos\n1 fatia de pão integral\n1 banana\nAlmoço\n100 g de arroz\n120 g de frango");
  });
  it("sai no formato da conferência; alimento sem quantidade fica para conferir", () => {
    const r = readDietText("Jantar 19h30 - 100 g de arroz, salada");
    expect(r.groups.map((g) => g.title)).toEqual(["Jantar"]);
    expect(r.fields.find((f) => f.key === "m0.time")?.value).toBe("19:30");
    expect(r.fields.filter((f) => /\.i\d+$/.test(f.key)).map((f) => [f.label, f.value, f.uncertain])).toEqual([["Arroz", "100 g", false], ["Salada", null, true]]);
  });
  it("sem nome de refeição não inventa nada", () => {
    expect(readDietText("come arroz e feijão").fields).toEqual([]);
  });
});
