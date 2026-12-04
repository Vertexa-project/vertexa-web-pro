import { describe, expect, it } from "vitest";

import {
  EMPTY_SELECTION, NO_DATA_TEXT, gramsText, kcalText, macroDiffText, missingText, optionKcalText, parseDecimal, rangeText, targetMessage, withOptional, withOption,
  type NutritionSimulation, type SimOption, type SimTotal,
} from "./nutritionSimulator";

const opt = (over: Partial<SimOption> = {}): SimOption => ({ index: 1, text_items: [], declared_kcal: null, items: [], counted_items: 2, missing_items: 0, kcal: 412.5, protein_g: 17, carb_g: 58, fat_g: 10.5, ...over });
const total = (over: Partial<SimTotal> = {}): SimTotal => ({ counted_items: 5, missing_items: 0, kcal: 854.5, protein_g: 53, carb_g: 118.5, fat_g: 15.3, kcal_with_margin: 954.5, complete: true, incomplete_meals: [], ...over });
const sim = (over: Partial<NutritionSimulation> = {}): NutritionSimulation => ({
  has_plan: true, target: { kcal: 1000, protein_g: 60, carb_g: 150, fat_g: 40 }, margin: { kcal: 100, source: "padrao" }, total: total(),
  vs_target: { status: "abaixo", kcal_diff_min: -145.5, kcal_diff_max: -45.5, protein_g_diff: -7, carb_g_diff: -31.5, fat_g_diff: -24.7 }, ...over,
});

describe("texto do simulador (sempre estimado, nunca zero)", () => {
  it("kcal e gramas saem com ≈; dado faltando vira 'Sem informação nutricional', não 0", () => {
    expect(kcalText(854.5)).toBe("≈ 855 kcal");
    expect(kcalText(null)).toBe(NO_DATA_TEXT);
    expect(kcalText(0)).toBe("≈ 0 kcal");           // zero REAL só aparece se o servidor mandou 0
    expect(gramsText(null)).toBe("sem informação");
    expect(gramsText(53)).toBe("≈ 53 g");
  });
  it("opção sem item calculado mostra 'Sem informação nutricional'; parcial avisa que há itens fora", () => {
    expect(optionKcalText(opt({ counted_items: 0, kcal: null }))).toBe(NO_DATA_TEXT);
    expect(optionKcalText(opt())).toBe("≈ 413 kcal");
    expect(optionKcalText(opt({ missing_items: 1 }))).toBe("≈ 413 kcal, com itens fora");
  });
  it("faixa entre alternativas só aparece quando há duas opções diferentes", () => {
    expect(rangeText({ min: 120, max: 412.5 })).toBe("entre ≈ 120 e ≈ 413 kcal");
    expect(rangeText({ min: 300, max: 300 })).toBeNull();
    expect(rangeText(null)).toBeNull();
  });
  it("meta: abaixo, dentro, acima, sem meta e sem total, sem tom de cobrança", () => {
    expect(targetMessage(sim())).toBe("A faixa estimada deste dia (de 855 a 955 kcal) fica 45 a 145 kcal abaixo da meta de 1.000 kcal.");
    expect(targetMessage(sim({ vs_target: { ...sim().vs_target!, status: "dentro" } }))).toContain("está dentro da faixa estimada");
    expect(targetMessage(sim({ total: total({ kcal: 1010, kcal_with_margin: 1110 }), vs_target: { ...sim().vs_target!, status: "acima" } }))).toContain("fica 10 a 110 kcal acima da meta");
    expect(targetMessage(sim({ vs_target: { ...sim().vs_target!, status: "sem_meta" } }))).toContain("ainda não tem meta");
    expect(targetMessage(sim({ total: total({ kcal: null, kcal_with_margin: null }), vs_target: { ...sim().vs_target!, status: "sem_total" } }))).toContain("Faltam valores nutricionais");
    expect(targetMessage(sim())).not.toMatch(/erro|falha|pior|proibid|não pode/i);
  });
  it("macros contra a meta: faltam, passa ou na meta", () => {
    expect(macroDiffText(-7)).toBe("faltam ≈ 7 g");
    expect(macroDiffText(3.2)).toBe("passa ≈ 3,2 g");
    expect(macroDiffText(0)).toBe("na meta");
    expect(macroDiffText(null)).toBeNull();
  });
  it("aviso do que ficou fora, no singular e no plural, com as refeições", () => {
    expect(missingText(total())).toBeNull();
    expect(missingText(total({ missing_items: 1 }))).toBe("1 alimento ficou fora do total por falta de informação.");
    expect(missingText(total({ missing_items: 3, incomplete_meals: ["Café", "Almoço"] }))).toBe("3 alimentos ficaram fora do total por falta de informação. Refeições com dado faltando: Café, Almoço.");
    expect(missingText(total({ missing_items: 0, incomplete_meals: ["Almoço"] }))).toBe("Refeições com dado faltando: Almoço.");
  });
});

describe("seleção: uma opção por refeição", () => {
  it("escolher outra opção substitui a anterior (não acumula) e não muda o objeto de origem", () => {
    const a = withOption(EMPTY_SELECTION, "m1", 2); const b = withOption(a, "m1", 1);
    expect(a.options).toEqual({ m1: 2 }); expect(b.options).toEqual({ m1: 1 }); expect(EMPTY_SELECTION.options).toEqual({});
  });
  it("marcar e desmarcar item opcional não duplica", () => {
    const a = withOptional(withOptional(EMPTY_SELECTION, "i1", true), "i1", true);
    expect(a.optional).toEqual(["i1"]); expect(withOptional(a, "i1", false).optional).toEqual([]);
  });
});

describe("quantidade decimal em pt-BR", () => {
  it("aceita vírgula e ponto; vazio é null (nunca 0); inválido é NaN", () => {
    expect(parseDecimal("1,5")).toBe(1.5); expect(parseDecimal(" 2.25 ")).toBe(2.25); expect(parseDecimal("30")).toBe(30);
    expect(parseDecimal("")).toBeNull(); expect(parseDecimal("   ")).toBeNull();
    expect(parseDecimal("abc")).toBeNaN(); expect(parseDecimal("-1")).toBeNaN(); expect(parseDecimal("1,2,3")).toBeNaN();
  });
});
