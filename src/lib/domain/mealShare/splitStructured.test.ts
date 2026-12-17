import { describe, expect, it } from "vitest";

import { SAMPLE_FOODS } from "./fixtures";
import { splitMeals, structuredToLine } from "./splitPlan";

let n = 0;
const ids = () => `s${n++}`;

describe("plano real: quantidade no nome do item", () => {
  it("separa nome, quantidade e unidade e liga à base pelo nome limpo", () => {
    const r = splitMeals([{ time: "07:00", name: "Café da manhã", calories: null, items: ["Leite integral 200 mL", "Aveia em flocos 30 g", "Banana 65 g"] }], SAMPLE_FOODS, ids);
    const its = r.refeicoes[0].opcoes[0].itens;
    expect(its.map((i) => [i.nome, i.quantidade, i.unidade])).toEqual([
      ["Leite integral", 200, "ml"],
      ["Aveia em flocos", 30, "g"],
      ["Banana", 65, "g"],
    ]);
    expect(its.every((i) => i.alimento_id)).toBe(true);
    expect(its.every((i) => !/\d/.test(i.nome))).toBe(true);
    // nome curto ("Leite 200 mL") fica limpo e vira sugestão da base para o profissional confirmar
    const curto = splitMeals([{ time: null, name: "Lanche", calories: null, items: ["Leite 200 mL"] }], SAMPLE_FOODS, ids);
    expect(curto.refeicoes[0].opcoes[0].itens[0]).toMatchObject({ nome: "Leite", quantidade: 200, unidade: "ml" });
  });

  it("campos estruturados (meal_option_items) vêm primeiro; sem eles lê o texto", () => {
    const meal = { time: null, name: "Lanche", calories: null, items: ["Banana", "Leite"], structured: { 1: [{ name: "Banana", quantity: 130, unit: "g", grams_per_unit: 80 }, { name: "Leite", quantity: 1, unit: "copo", grams_per_unit: 200 }] } };
    const its = splitMeals([meal], SAMPLE_FOODS, ids).refeicoes[0].opcoes[0].itens;
    expect(its[0]).toMatchObject({ nome: "Banana", quantidade: 130, unidade: "g" });
    expect(its[1]).toMatchObject({ quantidade: 200, unidade: "g", medida_caseira: "1 copo" });
    // contagem diferente do texto: ignora o estruturado e lê o texto
    const out = splitMeals([{ ...meal, items: ["Leite 200 mL"] }], SAMPLE_FOODS, ids).refeicoes[0].opcoes[0].itens[0];
    expect(out).toMatchObject({ quantidade: 200, unidade: "ml" });
  });

  it("estruturado sem quantidade cai no texto do nome", () => {
    expect(structuredToLine({ name: "Aveia 30 g", quantity: null, unit: null, grams_per_unit: null })).toMatchObject({ nome: "Aveia", quantidade: 30, unidade: "g" });
    expect(structuredToLine({ name: "Banana", quantity: 2, unit: "un", grams_per_unit: 80 })).toMatchObject({ quantidade: 2, unidade: "un" });
    expect(structuredToLine({ name: "Arroz", quantity: 4, unit: "colher de sopa", grams_per_unit: null })).toMatchObject({ quantidade: null, medida_caseira: "4 colher de sopa" });
  });
});
