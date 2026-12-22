import { describe, expect, it } from "vitest";

import { runChecks } from "./checks";
import { buildView } from "./view";
import type { SourceMeal } from "./splitPlan";
import type { Food, ShareItem, ShareMeal, SharePlan } from "./types";

// Quadro #3428, D268: o PDF do plano mostrava 303 kcal/dia (soma só do que está na tabela) com 975 salvos no plano.
const food: Food = { id: "f", name: "Arroz", source: "TACO", taco_name: null, category: null, brand: null, emoji: null, household_default: null, grams_per_unit: null, base_unit: "g", kcal_100: 100, protein_100: 10, carb_100: 10, fat_100: 2, name_norm: "arroz" };
const foods = new Map([[food.id, food]]);
const item = (id: string, known: boolean, g = 303): ShareItem => ({ id, nome: id, alimento_id: known ? "f" : null, quantidade: g, unidade: "g", medida_caseira: "" });
const meal = (nome: string, itens: ShareItem[], ordem: number): ShareMeal => ({ id: nome, nome, horario: "07:00", emoji: "", ordem, itens_comuns: [], opcoes: [{ letra: "A", nome: "", incluida: true, ordem: 0, itens }] });
const plan = (meals: ShareMeal[]): SharePlan => ({ versao: 1, paciente_nome: "T", saudacao: "Oi", faixa_kcal_min: null, faixa_kcal_max: null, refeicoes: meals, orientacoes: [], rodape: { profissional_nome: "", registro: "" } });
const saved = (name: string, calories: number | null): SourceMeal => ({ name, time: "07:00", items: ["x"], calories });
const p = plan([meal("Café", [item("a", true), item("b", false)], 0), meal("Almoço", [item("c", false)], 1)]);

describe("calorias salvas no plano alimentar compartilhável", () => {
  it("dia, refeição e opção usam o valor salvo, sem macros parciais junto", () => {
    const v = buildView(p, foods, [saved("Café", 325), saved("Almoço", 650)]);
    expect(v.kcalDia).toBe("975");
    expect(v.kcalNota).toBe("");
    expect(v.refeicoes.map((m) => m.kcalA)).toEqual(["325", "650"]);
    expect(v.refeicoes[0].opcoes[0].kcal).toBe("325 kcal");
    expect(v.macros).toBeNull();
    expect(v.refeicoes[0].proteinaA).toBeNull();
    expect(v.refeicoes[0].opcoes[0].macros).toBeNull();
    expect(v.fonte).toContain("plano do profissional");
    expect(v.fonte).not.toContain("Total parcial");
  });
  it("mesma conta da tela quando falta valor em uma refeição (planEnergy)", () => {
    const v = buildView(p, foods, [saved("Café", 325), saved("Almoço", null)]);
    expect(v.kcalDia).toBe("≈ 325");
    expect(v.kcalNota).toBe("1 de 2 refeições com calorias");
  });
  it("sem valor salvo, o parcial é dito junto do número", () => {
    const v = buildView(p, foods, [saved("Café", null), saved("Almoço", null)]);
    expect(v.kcalDia).toBe("303");
    expect(v.kcalNota).toBe("parcial");
    expect(v.refeicoes[0].kcalA).toBe("303");
    expect(v.refeicoes[0].kcalANota).toBe("parcial");
    expect(v.refeicoes[0].opcoes[0].kcal).toBe("303 kcal (parcial)");
  });
  it("aviso de faixa usa o mesmo total", () => {
    const withRange = { ...p, faixa_kcal_min: 900, faixa_kcal_max: 1000 };
    expect(runChecks(withRange, foods, [saved("Café", 325), saved("Almoço", 650)]).some((c) => c.code === "kcal_faixa")).toBe(false);
  });
});
