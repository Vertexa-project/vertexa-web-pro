import { verifyAgainstText } from "./validate.ts";
import { describe, expect, it } from "vitest";
import { dietItemsGlued, dietTextIsComplete, freeTextToPlan, readDietText } from "./dietText.ts";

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

  it("o horário que a IA devolve em outro formato é o mesmo do texto; horário inventado pede conferência", () => {
    const f = (value: string) => [{ key: "m0.time", group: "m0", label: "Horário", value, unit: null, required: false, uncertain: false, reason: null, options: null, source: "x", page: 1, confidence: 0.95 }];
    for (const [text, value] of [["Café às 7h: 2 ovos", "7:00"], ["Café às 7h: 2 ovos", "07:00"], ["Almoço 12h30: arroz", "12:30"], ["Ceia às 21 horas", "21:00"], ["Café 07:00", "7h"]])
      expect(verifyAgainstText(f(value), [text])[0].uncertain, `${text} → ${value}`).toBe(false);
    for (const [text, value] of [["Café às 7h: 2 ovos", "8:00"], ["Almoço: 1230 g", "19:15"], ["Lanche 17h", "7:00"]])
      expect(verifyAgainstText(f(value), [text])[0].uncertain, `${text} → ${value}`).toBe(true);
  });

  it("texto claro é lido só pelas regras; texto vago segue para a IA; alimentos colados são percebidos", () => {
    const ok = readDietText("Café da manhã às 7h: 2 ovos, 1 fatia de pão integral e 1 banana.\nAlmoço às 12h30: 100 g de arroz, 1 concha de feijão e 120 g de frango.");
    expect(ok.fields.filter((f) => /\.i\d+$/.test(f.key)).map((f) => `${f.label} ${f.value}`)).toEqual(["Ovos 2 un", "Pão integral 1 fatia", "Banana 1 un", "Arroz 100 g", "Feijão 1 concha", "Frango 120 g"]);
    expect(dietTextIsComplete(ok)).toBe(true);
    expect(dietItemsGlued(ok)).toBe(false);
    expect(dietTextIsComplete(readDietText("Almoço: arroz à vontade, 120 g de frango"))).toBe(false);
    expect(dietTextIsComplete(readDietText("quero algo leve"))).toBe(false);
    const glue = (value: string) => ({ ...ok, fields: [{ ...ok.fields.find((f) => f.key === "m1.i0")!, value }] });
    for (const v of ["100 g de arroz, 1 concha de feijão", "2 ovos e 1 banana"]) expect(dietItemsGlued(glue(v)), v).toBe(true);
    for (const v of ["1,5 un", "100 g", "1/2 xícara", "2 a 3 un"]) expect(dietItemsGlued(glue(v)), v).toBe(false);
  });
});
