// Quadro #3181, D229: separação com quantidade em peças, validação igual à do banco e checagem agrupada.
import { describe, expect, it } from "vitest";

import { runChecks } from "./checks";
import { SAMPLE_FOODS } from "./fixtures";
import { applyFoodHousehold, splitMeals } from "./splitPlan";
import { planProblem, preparePlan, sanitizePlan } from "./validatePlan";
import type { Food, ShareItem, SharePlan } from "./types";

const idx = new Map(SAMPLE_FOODS.map((f) => [f.id, f]));
let n = 0;
const ids = () => `d${n++}`;
const item = (over: Partial<ShareItem> = {}): ShareItem => ({ id: `i${n++}`, nome: "Arroz", alimento_id: null, quantidade: 100, unidade: "g", medida_caseira: "", ...over });

function split(lines: string[], foods: Food[] = SAMPLE_FOODS) {
  return splitMeals([{ time: "", name: "Café", calories: null, items: lines }], foods, ids).refeicoes[0].opcoes[0].itens;
}

describe("separação: quantidade no fim e medida em peças", () => {
  it("'2 ovos', 'Ovos 2' e 'Ovo x2' dão 2 un e 100 g de cálculo", () => {
    for (const t of ["2 ovos", "Ovos 2", "Ovo x2"]) {
      const [it] = split([t]);
      expect(it).toMatchObject({ quantidade: 2, unidade: "un", alimento_id: "f-ovo" });
      expect(it.nome).toBe("Ovo cozido");
    }
  });
  it("'Pão integral 2 fatias' e '2 fatias de pão integral' convertem em gramas pela base (25 g por fatia)", () => {
    for (const t of ["Pão integral 2 fatias", "2 fatias de pão integral"]) {
      const [it] = split([t]);
      expect(it).toMatchObject({ alimento_id: "f-pao-int", quantidade: 50, unidade: "g", medida_caseira: "2 fatias" });
    }
  });
  it("com medida padrão na base: '1 fatia (25 g)' vale por fatia; palavra diferente não converte", () => {
    const pao = SAMPLE_FOODS.find((f) => f.id === "f-pao-int") as Food;
    const base = item({ nome: "Pão integral", quantidade: 2, unidade: "un", medida_caseira: "2 fatias" });
    expect(applyFoodHousehold(base, { ...pao, household_default: "1 fatia (25 g)", grams_per_unit: 25 })).toMatchObject({ quantidade: 50, unidade: "g" });
    // a unidade da base é "1 unidade (50 g)": 2 fatias não são 100 g; fica a medida escrita, sem quantidade inventada
    expect(applyFoodHousehold(base, { ...pao, household_default: "1 unidade (50 g)", grams_per_unit: 50 })).toMatchObject({ quantidade: null, medida_caseira: "2 fatias" });
    // sem peso na base: mantém 2 un
    expect(applyFoodHousehold(base, { ...pao, grams_per_unit: null })).toMatchObject({ quantidade: 2, unidade: "un" });
  });
  it("'1 xícara de leite' converte quando a base diz '1 xícara (240 ml)'; 'Leite 1 copo (200 ml)' usa o volume escrito", () => {
    const leite = { ...(SAMPLE_FOODS.find((f) => f.id === "f-leite") as Food), household_default: "1 xícara (240 ml)", grams_per_unit: 240 };
    expect(split(["1 xícara de leite integral"], [leite])[0]).toMatchObject({ quantidade: 240, unidade: "ml", medida_caseira: "1 xícara" });
    expect(split(["1 xícara de leite integral"])[0]).toMatchObject({ quantidade: null, medida_caseira: "1 xícara" });
    expect(split(["Leite integral 1 copo (200 ml)"])[0]).toMatchObject({ quantidade: 200, unidade: "ml", medida_caseira: "1 copo" });
  });
});

function plan(over: Partial<SharePlan> = {}): SharePlan {
  return {
    versao: 1, paciente_nome: "Ana", saudacao: "Oi", faixa_kcal_min: null, faixa_kcal_max: null,
    refeicoes: [{ id: "m1", nome: "Café", horario: "07:00", emoji: "☕", ordem: 0, itens_comuns: [], opcoes: [{ letra: "A", nome: "", incluida: true, ordem: 0, itens: [item({ nome: "Arroz cozido", alimento_id: "f-arroz", medida_caseira: "4 colheres" })] }] }],
    orientacoes: [], rodape: { profissional_nome: "Dra", registro: "CRN 1" }, ...over,
  };
}
const guid = (titulo: string, texto: string, ordem = 0) => ({ id: `g${n++}`, emoji: "💡", titulo, texto, ordem, refeicao_id: null });

describe("validação igual à do banco (meal_share_plan_valid)", () => {
  it("descarta orientação totalmente vazia e item sem nome; renumera", () => {
    const p = plan({ orientacoes: [guid("", "", 0), guid("Água", "Beba água", 1), guid("  ", "  ", 2)] });
    p.refeicoes[0].opcoes[0].itens.push(item({ nome: "  " }));
    p.refeicoes[0].itens_comuns.push(item({ nome: "" }));
    const r = preparePlan(p);
    expect(r.ok).toBe(true);
    expect(r.plan.orientacoes.map((g) => [g.titulo, g.ordem])).toEqual([["Água", 0]]);
    expect(r.plan.refeicoes[0].opcoes[0].itens).toHaveLength(1);
    expect(r.plan.refeicoes[0].itens_comuns).toHaveLength(0);
  });
  it("plano sem cards vazios volta o mesmo objeto", () => {
    const p = plan();
    expect(sanitizePlan(p)).toBe(p);
  });
  it("orientação com texto e sem título: motivo legível com o número", () => {
    const p = plan({ orientacoes: [guid("Água", "x", 0), guid("Sono", "y", 1), guid("", "Dormir bem", 2)] });
    const r = preparePlan(p);
    expect(r).toMatchObject({ ok: false, reason: "Preencha o título da orientação 3." });
  });
  it.each([
    ["título de orientação > 80", () => plan({ orientacoes: [guid("a".repeat(81), "")] }), /título da orientação 1 passa de 80/],
    ["texto de orientação > 1000", () => plan({ orientacoes: [guid("T", "a".repeat(1001))] }), /texto da orientação 1 passa de 1000/],
    ["emoji de orientação > 16", () => ({ ...plan({ orientacoes: [{ ...guid("T", "x"), emoji: "a".repeat(17) }] }) }), /emoji da orientação 1/],
    ["refeição sem nome", () => { const p = plan(); p.refeicoes[0].nome = " "; return p; }, /nome da refeição 1/],
    ["refeição > 15", () => plan({ refeicoes: Array.from({ length: 16 }, (_, i) => ({ ...plan().refeicoes[0], id: `m${i}` })) }), /15 refeições/],
    ["opção com letra fora de A-H", () => { const p = plan(); p.refeicoes[0].opcoes[0].letra = "I"; return p; }, /letra válida/],
    ["8+ opções", () => { const p = plan(); p.refeicoes[0].opcoes = Array.from({ length: 9 }, (_, i) => ({ ...plan().refeicoes[0].opcoes[0], letra: "ABCDEFGHI"[i] })); return p; }, /mais de 8 opções/],
    ["unidade inválida", () => { const p = plan(); (p.refeicoes[0].opcoes[0].itens[0] as { unidade: string }).unidade = "kg"; return p; }, /Escolha a unidade/],
    ["quantidade > 100000", () => { const p = plan(); p.refeicoes[0].opcoes[0].itens[0].quantidade = 100001; return p; }, /entre 0 e 100000/],
    ["quantidade negativa", () => { const p = plan(); p.refeicoes[0].opcoes[0].itens[0].quantidade = -1; return p; }, /entre 0 e 100000/],
    ["medida caseira > 120", () => { const p = plan(); p.refeicoes[0].opcoes[0].itens[0].medida_caseira = "a".repeat(121); return p; }, /medida caseira.*120/],
    ["faixa invertida", () => plan({ faixa_kcal_min: 2000, faixa_kcal_max: 1500 }), /invertida/],
    ["faixa > 20000", () => plan({ faixa_kcal_max: 20001 }), /0 e 20000/],
    ["saudação > 300", () => plan({ saudacao: "a".repeat(301) }), /saudação/],
    ["paciente > 120", () => plan({ paciente_nome: "a".repeat(121) }), /nome do paciente/],
    ["registro > 60", () => plan({ rodape: { profissional_nome: "D", registro: "a".repeat(61) } }), /registro/],
  ])("recusa como o banco: %s", (_n, make, re) => {
    const r = preparePlan(make());
    expect(r.ok).toBe(false);
    expect(planProblem(r.plan)).toMatch(re);
  });
  it("plano válido passa", () => {
    expect(planProblem(plan({ faixa_kcal_min: 1500, faixa_kcal_max: 1800, orientacoes: [guid("Água", "")] }))).toBeNull();
  });
});

describe("checagem 'sem medida caseira' agrupada", () => {
  it("12 alimentos sem medida viram um aviso expansível; g/ml com quantidade clara ficam como dica", () => {
    const p = plan();
    p.refeicoes[0].opcoes[0].itens = [
      ...Array.from({ length: 12 }, (_, i) => item({ nome: `Alimento ${i}`, quantidade: null })),
      ...Array.from({ length: 5 }, (_, i) => item({ nome: `Pesado ${i}`, quantidade: 100, alimento_id: "f-arroz" })),
    ];
    const checks = runChecks(p, idx).filter((c) => c.code === "sem_medida");
    const warn = checks.filter((c) => c.severity === "aviso");
    const tips = checks.filter((c) => c.severity === "dica");
    expect(warn).toHaveLength(1);
    expect(warn[0].texto).toBe("12 alimentos sem medida caseira");
    expect(warn[0].details).toHaveLength(12);
    expect(tips).toHaveLength(1);
    expect(tips[0].details).toHaveLength(5);
  });
  it("com um só, usa o singular", () => {
    const p = plan();
    p.refeicoes[0].opcoes[0].itens = [item({ nome: "Chia", quantidade: null })];
    expect(runChecks(p, idx).find((c) => c.code === "sem_medida")?.texto).toBe("1 alimento sem medida caseira");
  });
});
