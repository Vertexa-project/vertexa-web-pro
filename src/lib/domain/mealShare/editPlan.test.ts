import { describe, expect, it } from "vitest";

import { addGuidance, addItem, addMeal, addOption, applyGuidanceModel, guidanceToModel, itemFromFood, linkItemToFood, moveGuidance, moveMeal, moveOption, removeMeal, removeOption, reorderGuidance, unfilledPlaceholders, updateItem, updateOption, emptyItem } from "./editPlan";
import { SAMPLE_FOODS } from "./fixtures";
import type { SharePlan } from "./types";

const base: SharePlan = { versao: 1, paciente_nome: "Ana", saudacao: "", faixa_kcal_min: null, faixa_kcal_max: null, refeicoes: [], orientacoes: [], rodape: { profissional_nome: "", registro: "" } };

describe("edição do plano", () => {
  it("adiciona, move e remove refeição; orientação ligada volta para a rotina", () => {
    let p = addMeal(addMeal(base, "Café da manhã"), "Jantar");
    expect(p.refeicoes.map((m) => m.emoji)).toEqual(["☕️", "🌙"]);
    p = moveMeal(p, p.refeicoes[1].id, -1);
    expect(p.refeicoes.map((m) => m.nome)).toEqual(["Jantar", "Café da manhã"]);
    expect(p.refeicoes.map((m) => m.ordem)).toEqual([0, 1]);
    p = addGuidance(p, { titulo: "Dica", refeicao_id: p.refeicoes[0].id });
    p = removeMeal(p, p.refeicoes[0].id);
    expect(p.refeicoes).toHaveLength(1);
    expect(p.orientacoes[0].refeicao_id).toBeNull();
  });
  it("opções: letras seguem a ordem; tirar da lista é incluir=false; apagar reletra", () => {
    let p = addMeal(base, "Almoço");
    const id = p.refeicoes[0].id;
    p = addOption(addOption(p, id), id);
    expect(p.refeicoes[0].opcoes.map((o) => o.letra)).toEqual(["A", "B", "C"]);
    p = updateOption(p, id, "B", { nome: "Peixe", incluida: false });
    expect(p.refeicoes[0].opcoes[1]).toMatchObject({ nome: "Peixe", incluida: false });
    p = moveOption(p, id, "B", 1);
    expect(p.refeicoes[0].opcoes.map((o) => [o.letra, o.nome])).toEqual([["A", ""], ["B", ""], ["C", "Peixe"]]);
    p = removeOption(p, id, "A");
    expect(p.refeicoes[0].opcoes.map((o) => o.letra)).toEqual(["A", "B"]);
  });
  it("limita a 8 opções", () => {
    let p = addMeal(base);
    const id = p.refeicoes[0].id;
    for (let i = 0; i < 12; i++) p = addOption(p, id);
    expect(p.refeicoes[0].opcoes).toHaveLength(8);
  });
  it("itens: da opção e do 'Em todas'; ligar à base preenche nome e medida sem sobrescrever o que o profissional escreveu", () => {
    let p = addMeal(base);
    const id = p.refeicoes[0].id;
    const it = emptyItem({ quantidade: 50 });
    p = addItem(p, id, "A", it);
    p = addItem(p, id, null, emptyItem({ nome: "Legume" }));
    expect(p.refeicoes[0].itens_comuns).toHaveLength(1);
    const ovo = SAMPLE_FOODS.find((f) => f.id === "f-ovo");
    if (!ovo) throw new Error("fixture");
    const linked = linkItemToFood(it, { ...ovo, household_default: "1 unidade (50 g)" });
    expect(linked).toMatchObject({ alimento_id: "f-ovo", nome: "Ovo cozido", medida_caseira: "1 unidade (50 g)", quantidade: 50 });
    expect(linkItemToFood({ ...it, medida_caseira: "2 ovos" }, ovo).medida_caseira).toBe("2 ovos");
    // quantidade que não bate com a medida padrão: não leva o "50 g" junto
    expect(linkItemToFood({ ...it, quantidade: 130 }, { ...ovo, household_default: "1 unidade (50 g)" }).medida_caseira).not.toContain("50 g");
    p = updateItem(p, id, "A", it.id, { quantidade: 3 });
    expect(p.refeicoes[0].opcoes[0].itens[0].quantidade).toBe(3);
    expect(itemFromFood(ovo)).toMatchObject({ quantidade: 1, unidade: "un" });
  });
  it("orientações: reordenar, arrastar, modelo e colchetes", () => {
    let p = addGuidance(addGuidance(addGuidance(base, { titulo: "Água", texto: "Beba [X] L" }), { titulo: "B" }), { titulo: "C" });
    p = moveGuidance(p, p.orientacoes[2].id, -1);
    expect(p.orientacoes.map((g) => g.titulo)).toEqual(["Água", "C", "B"]);
    p = reorderGuidance(p, p.orientacoes[2].id, p.orientacoes[0].id);
    expect(p.orientacoes.map((g) => g.titulo)).toEqual(["B", "Água", "C"]);
    expect(unfilledPlaceholders(p)).toEqual(["Água"]);
    const q = applyGuidanceModel(p, { orientations: [{ emoji: "💧", titulo: "água", texto: "x" }, { emoji: "📞", titulo: "Equipe", texto: "y" }] });
    expect(q.orientacoes.map((g) => g.titulo)).toEqual(["B", "Água", "C", "Equipe"]);
    expect(guidanceToModel(q)[3]).toEqual({ emoji: "📞", titulo: "Equipe", texto: "y" });
  });
});
