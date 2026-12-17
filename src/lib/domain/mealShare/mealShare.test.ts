import { describe, expect, it } from "vitest";

import { calcItem, dayTotal, itemGrams, macroPercents, optionTotal } from "./calc";
import { runChecks } from "./checks";
import { SAMPLE_FOODS } from "./fixtures";
import { buildInitialPlan } from "./initialPlan";
import { matchFood } from "./foodMatch";
import { parseItemLine } from "./parseText";
import { groupOptionLines, splitMeals } from "./splitPlan";
import { buildView } from "./view";
import type { ShareItem, SharePlan } from "./types";

const idx = new Map(SAMPLE_FOODS.map((f) => [f.id, f]));
let n = 0;
const ids = () => `t${n++}`;
const item = (over: Partial<ShareItem>): ShareItem => ({ id: `i${n++}`, nome: "x", alimento_id: null, quantidade: null, unidade: "g", medida_caseira: "", ...over });

describe("cálculo", () => {
  it("valor = nutriente x quantidade / 100", () => {
    const c = calcItem(item({ alimento_id: "f-arroz", quantidade: 100 }), idx);
    expect(c.macros?.kcal).toBeCloseTo(128);
    expect(calcItem(item({ alimento_id: "f-arroz", quantidade: 150 }), idx).macros?.carb).toBeCloseTo(42.15);
  });
  it("'un' converte pelos g da medida; sem peso por unidade não soma", () => {
    expect(itemGrams(item({ alimento_id: "f-ovo", quantidade: 2, unidade: "un" }), idx.get("f-ovo"))).toBe(100);
    expect(calcItem(item({ alimento_id: "f-ovo", quantidade: 2, unidade: "un" }), idx).macros?.kcal).toBeCloseTo(146);
    const c = calcItem(item({ alimento_id: "f-arroz", quantidade: 2, unidade: "un" }), idx);
    expect(c.macros).toBeNull();
    expect(c.reason).toBe("sem_conversao");
  });
  it("sem cadastro ou sem valores: mostra a porção e não soma (nunca zero)", () => {
    expect(calcItem(item({ nome: "Algo", quantidade: 30 }), idx)).toMatchObject({ macros: null, reason: "sem_cadastro", grams: 30 });
    expect(calcItem(item({ alimento_id: "f-rotulo-vazio", quantidade: 30 }), idx)).toMatchObject({ macros: null, reason: "sem_valores" });
    expect(calcItem(item({ alimento_id: "f-peixe", quantidade: 100 }), idx).macros).toBeNull();
  });
  it("total da opção = itens + comuns; total do dia = soma das opções A + extras; arredonda só na exibição", () => {
    const meal = (id: string, extra = false) => ({
      id, nome: id, horario: "", emoji: "🍽️", ordem: 0, extra, itens_comuns: [item({ alimento_id: "f-mamao", quantidade: 100 })],
      opcoes: [
        { letra: "A", nome: "", incluida: true, ordem: 0, itens: [item({ alimento_id: "f-arroz", quantidade: 33.3 })] },
        { letra: "B", nome: "", incluida: true, ordem: 1, itens: [item({ alimento_id: "f-frango", quantidade: 500 })] },
      ],
    });
    const m1 = meal("m1");
    const t = optionTotal(m1, m1.opcoes[0], idx);
    expect(t.macros.kcal).toBeCloseTo(128 * 0.333 + 40, 5);
    const d = dayTotal({ refeicoes: [m1, meal("m2", true)] }, idx);
    expect(d.macros.kcal).toBeCloseTo(2 * (128 * 0.333 + 40), 5);
    expect(d.macros.kcal % 1).not.toBe(0);
  });
  it("opção A fora da lista: usa a primeira incluída", () => {
    const m = { id: "m", nome: "m", horario: "", emoji: "", ordem: 0, itens_comuns: [], opcoes: [
      { letra: "A", nome: "", incluida: false, ordem: 0, itens: [item({ alimento_id: "f-arroz", quantidade: 100 })] },
      { letra: "B", nome: "", incluida: true, ordem: 1, itens: [item({ alimento_id: "f-frango", quantidade: 100 })] },
    ] };
    expect(dayTotal({ refeicoes: [m] }, idx).macros.kcal).toBeCloseTo(159);
  });
  it("percentuais por energia dos macros", () => {
    const p = macroPercents({ kcal: 0, protein: 25, carb: 50, fat: 11.11 });
    expect((p?.protein ?? 0) + (p?.carb ?? 0) + (p?.fat ?? 0)).toBeCloseTo(100);
    expect(macroPercents({ kcal: 0, protein: 0, carb: 0, fat: 0 })).toBeNull();
  });
});

describe("leitura de linha", () => {
  it("quantidade em g, ml e unidades; medida caseira sem inventar gramas", () => {
    expect(parseItemLine("150 g de arroz")).toMatchObject({ nome: "Arroz", quantidade: 150, unidade: "g" });
    expect(parseItemLine("200 ml de leite")).toMatchObject({ quantidade: 200, unidade: "ml" });
    expect(parseItemLine("2 ovos")).toMatchObject({ nome: "Ovos", quantidade: 2, unidade: "un" });
    expect(parseItemLine("4 colheres de sopa de feijão")).toMatchObject({ nome: "Feijão", quantidade: null, medida_caseira: "4 colheres de sopa" });
    expect(parseItemLine("Café, se tolerado")).toMatchObject({ nome: "Café, se tolerado", quantidade: null });
  });
});

describe("base de alimentos", () => {
  it("liga por nome normalizado; parecido vira sugestão; sem par fica livre", () => {
    expect(matchFood("OVO COZIDO", SAMPLE_FOODS).status).toBe("linked");
    expect(matchFood("Pão", SAMPLE_FOODS).status).toBe("suggest");
    expect(matchFood("Ovos", SAMPLE_FOODS).food?.id).toBe("f-ovo");
    expect(matchFood("Quinoa em grão", SAMPLE_FOODS).status).toBe("none");
  });
});

describe("separação do plano ativo", () => {
  it("'Opção 2' como texto vira opção de verdade", () => {
    expect(groupOptionLines(["Opção 1:", "2 ovos", "Opção 2: 1 iogurte", "1 banana"])).toEqual([["2 ovos"], ["1 iogurte", "1 banana"]]);
    const r = splitMeals([{ time: "07:00", name: "Café da manhã", calories: 400, order_index: 0, items: ["Opção 1", "2 ovos", "150 g de mamão", "Opção 2", "40 g de aveia em flocos", "150 g de mamão"] }], SAMPLE_FOODS, ids);
    const m = r.refeicoes[0];
    expect(m.opcoes.map((o) => o.letra)).toEqual(["A", "B"]);
    expect(m.horario).toBe("07:00");
    expect(m.emoji).toBe("☕️");
    // mamão repetido nas duas opções vira "Em todas"
    expect(m.itens_comuns.map((i) => i.nome)).toEqual(["Mamão"]);
    expect(m.opcoes[0].itens.map((i) => i.nome)).toEqual(["Ovo cozido"]);
    expect(m.opcoes[1].itens.map((i) => i.nome)).toEqual(["Aveia em flocos"]);
  });
  it("alternativas estruturadas viram opções e ambíguo vira sugestão a confirmar", () => {
    const r = splitMeals([{ time: null, name: "Lanche", calories: null, items: ["2 pães"], options: [{ items: ["1 banana"], calories: 90 }] }], SAMPLE_FOODS, ids);
    expect(r.refeicoes[0].opcoes).toHaveLength(2);
    expect(r.pending).toHaveLength(1);
    expect(r.pending[0].texto).toBe("Pães");
    expect(r.pending[0].suggestions.map((s) => s.id).sort()).toEqual(["f-pao", "f-pao-int"]);
    expect(r.refeicoes[0].opcoes[0].itens[0].alimento_id).toBeNull();
    expect(r.stats).toMatchObject({ items: 2, linked: 1, suggested: 1 });
  });
  it("não separa 'Em todas' quando deixaria uma opção vazia", () => {
    const r = splitMeals([{ time: "", name: "Jantar", calories: null, items: ["100 g de arroz cozido", "Opção 2", "100 g de arroz cozido"] }], SAMPLE_FOODS, ids);
    expect(r.refeicoes[0].itens_comuns).toHaveLength(0);
    expect(r.refeicoes[0].opcoes.every((o) => o.itens.length === 1)).toBe(true);
  });
  it("refeição extra e plano inicial", () => {
    const r = buildInitialPlan([{ time: null, name: "Leite extra", calories: null, items: ["150 ml de leite integral"] }], SAMPLE_FOODS, { patientName: "Ana Souza", professionalName: "Dra. T", registro: "CRN 1" }, ids);
    expect(r.plan.refeicoes[0].extra).toBe(true);
    expect(r.plan.saudacao).toBe("Seu plano, Ana 👋");
  });
});

function plan(over: Partial<SharePlan> = {}): SharePlan {
  const r = splitMeals([
    { time: "07:00", name: "Café da manhã", calories: null, order_index: 0, items: ["2 ovos (cozidos)", "50 g de pão francês"] },
    { time: "12:00", name: "Almoço", calories: null, order_index: 1, items: ["100 g de arroz cozido", "100 g de frango grelhado"] },
  ], SAMPLE_FOODS, ids);
  return { versao: 1, paciente_nome: "Ana", saudacao: "Oi", faixa_kcal_min: 1000, faixa_kcal_max: 1200, refeicoes: r.refeicoes, orientacoes: [], rodape: { profissional_nome: "Dra. T", registro: "CRN 1" }, ...over };
}

describe("checagens", () => {
  it("kcal fora da faixa, sem medida, rótulo sem valores e sem cadastro", () => {
    const p = plan();
    p.refeicoes[0].opcoes[0].itens.push(item({ nome: "Barra", alimento_id: "f-rotulo-vazio", quantidade: 30, medida_caseira: "1 barra" }), item({ nome: "Quinoa", quantidade: 20, medida_caseira: "1 colher" }));
    const codes = runChecks(p, idx).map((c) => c.code);
    expect(codes).toContain("kcal_faixa");
    expect(codes).toContain("sem_medida");
    expect(codes).toContain("rotulo_sem_valores");
    expect(codes).toContain("sem_cadastro");
  });
  it("dentro da faixa e tudo completo: sem avisos", () => {
    const p = plan({ faixa_kcal_min: 500, faixa_kcal_max: 700 });
    for (const m of p.refeicoes) for (const o of m.opcoes) for (const it of o.itens) it.medida_caseira = "1 porção";
    expect(runChecks(p, idx)).toEqual([]);
  });
  it("plano sem refeição", () => {
    expect(runChecks(plan({ refeicoes: [] }), idx)[0].code).toBe("sem_refeicoes");
  });
});

describe("modelo de exibição", () => {
  it("capa, refeições e porções; só a porção quando não soma", () => {
    const p = plan();
    p.refeicoes[0].opcoes[0].itens.push(item({ nome: "Quinoa", quantidade: 20, medida_caseira: "1 colher" }));
    const v = buildView(p, idx);
    expect(v.refeicoes).toHaveLength(2);
    expect(v.kcalDia).toBe(Math.round(146 + 150 + 128 + 159).toLocaleString("pt-BR"));
    expect(v.macros?.proteina.frac).toBeGreaterThan(0);
    const q = v.refeicoes[0].opcoes[0].itens.find((i) => i.nome === "Quinoa");
    expect(q).toMatchObject({ porcao: "20 g", kcal: null });
    expect(v.refeicoes[0].opcoes[0].itens[0]).toMatchObject({ porcao: "100 g", kcal: "146 kcal", emoji: "🥚" });
    expect(v.faixa).toContain("1.000");
  });
  it("sem nenhum valor: não inventa total", () => {
    const v = buildView(plan({ refeicoes: [{ id: "m", nome: "Ceia", horario: "", emoji: "🫖", ordem: 0, itens_comuns: [], opcoes: [{ letra: "A", nome: "", incluida: true, ordem: 0, itens: [item({ nome: "Chá", quantidade: 1 })] }] }] }), idx);
    expect(v.kcalDia).toBeNull();
    expect(v.semCalculo).toBe(true);
    expect(v.refeicoes[0].kcalA).toBeNull();
  });
});
