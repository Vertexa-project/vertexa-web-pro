import { describe, expect, it } from "vitest";

import {
  answeredPairs, answeredSections, buildSummary, currentOf, DEFAULT_QUESTIONS, dayMonthBR, groupBySection, hasAreaQuestions, isQuestionVisible, MAX_QUESTIONS,
  statusText, validateQuestions, newQuestionId, type PreConsultaQuestion, type PreConsultaRow,
} from "./preConsulta";

const base = (o: Partial<PreConsultaRow> = {}): PreConsultaRow => ({
  id: "1", patient_id: "p", appointment_id: null, appointment_starts_at: null, status: "respondida", source: "auto",
  questions: DEFAULT_QUESTIONS, answers: {}, sent_at: "2026-11-20T12:00:00Z", answered_at: "2026-11-21T15:00:00Z", canceled_at: null, ...o,
});

describe("perguntas padrão", () => {
  it("são de 8 a 12, curtas e com id único", () => {
    expect(DEFAULT_QUESTIONS.length).toBeGreaterThanOrEqual(8);
    expect(DEFAULT_QUESTIONS.length).toBeLessThanOrEqual(12);
    expect(new Set(DEFAULT_QUESTIONS.map((q) => q.id)).size).toBe(DEFAULT_QUESTIONS.length);
    expect(DEFAULT_QUESTIONS.every((q) => q.label.length <= 130)).toBe(true);
  });
});

describe("Resumo para a consulta (modo demonstração)", () => {
  it("usa só o que foi respondido, em até 5 linhas, e não inventa", () => {
    const r = base({ answers: { objetivo: "Emagrecer e ganhar músculo", saude: "Gastrite crônica", medicacoes: "Omeprazol 20 mg", peso_atual: "82 kg, 1,76 m", emocional: "Muito estresse no trabalho", atividade: "Nenhuma", duvidas: "Posso treinar em jejum?" } });
    const s = buildSummary(r, 2);
    expect(s.length).toBeLessThanOrEqual(5);
    expect(s[0]).toBe("Objetivo: Emagrecer e ganhar músculo");
    expect(s.some((l) => l.startsWith("Saúde e medicações: Gastrite crônica · Omeprazol 20 mg"))).toBe(true);
    expect(s[4]).toBe("Exames: 2 arquivos anexados");
    expect(s.join(" ")).not.toMatch(/diabetes|hipertens/i);
  });
  it("sem resposta nenhuma: vazio; só exame: uma linha", () => {
    expect(buildSummary(base(), 0)).toEqual([]);
    expect(buildSummary(base(), 1)).toEqual(["Exames: 1 arquivo anexado"]);
  });
  it("recorta resposta longa sem passar do limite e é determinístico", () => {
    const longa = "Frase um sobre rotina. ".repeat(30);
    const a = buildSummary(base({ answers: { objetivo: longa } }), 0);
    expect(a[0].length).toBeLessThanOrEqual(170);
    expect(a[0].endsWith("…") || a[0].endsWith(".")).toBe(true);
    expect(buildSummary(base({ answers: { objetivo: longa } }), 0)).toEqual(a);
  });
  it("pergunta criada pela clínica entra com o texto da própria pergunta", () => {
    const r = base({ questions: [{ id: "queixa", label: "Qual a sua queixa principal?", type: "long" }], answers: { queixa: "Dor no joelho" } });
    expect(buildSummary(r, 0)).toEqual(["Qual a sua queixa principal: Dor no joelho"]);
  });
});

describe("status e datas", () => {
  it("datas em Brasília (pt-BR) e textos de status", () => {
    expect(dayMonthBR("2026-11-25T02:30:00Z")).toBe("24/11"); // 23:30 em Brasília
    expect(statusText(base())).toBe("Respondida em 21/11");
    expect(statusText(base({ status: "enviada" }))).toBe("Enviada em 20/11");
  });
  it("o pedido atual ignora cancelados e pega o mais novo", () => {
    const a = base({ id: "a", status: "cancelada", sent_at: "2026-11-22T00:00:00Z" });
    const b = base({ id: "b", sent_at: "2026-11-19T00:00:00Z" });
    const c = base({ id: "c", sent_at: "2026-11-20T00:00:00Z" });
    expect(currentOf([a, b, c])?.id).toBe("c");
    expect(currentOf([a])).toBeNull();
  });
});

describe("edição das perguntas", () => {
  it("valida quantidade e texto; gera id novo único", () => {
    expect(validateQuestions([])).toMatch(/ao menos uma/);
    expect(validateQuestions([{ id: "a", label: "  ", type: "long" }])).toMatch(/Preencha/);
    expect(validateQuestions(DEFAULT_QUESTIONS)).toBeNull();
    expect(newQuestionId(["pergunta_2"])).toBe("pergunta_3");
  });
});

const mk = (n: number): PreConsultaQuestion[] => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, label: `Pergunta ${i}`, type: "short" as const }));

describe("seções e áreas (#1497)", () => {
  it("limite de 120 perguntas: 120 passa, 121 não", () => {
    expect(MAX_QUESTIONS).toBe(120);
    expect(validateQuestions(mk(120))).toBeNull();
    expect(validateQuestions(mk(121))).toMatch(/No máximo 120/);
  });
  it("valida título de seção (até 80) e área", () => {
    const q = (o: Partial<PreConsultaQuestion>): PreConsultaQuestion[] => [{ id: "a", label: "Pergunta um", type: "long", ...o }];
    expect(validateQuestions(q({ section: "x".repeat(80), area: "cardio" }))).toBeNull();
    expect(validateQuestions(q({ section: "x".repeat(81) }))).toMatch(/até 80/);
    expect(validateQuestions(q({ area: "outra" as never }))).toMatch(/Área/);
  });
  it("pergunta antiga (sem seção nem área) continua valendo: tudo geral, visível para qualquer escolha, uma lista só", () => {
    expect(hasAreaQuestions(DEFAULT_QUESTIONS)).toBe(false);
    expect(DEFAULT_QUESTIONS.every((q) => isQuestionVisible(q, null) && isQuestionVisible(q, "cardio"))).toBe(true);
    const r = base({ answers: { objetivo: "Emagrecer", saude: "Gastrite" } });
    expect(answeredPairs(r).map((p) => p.q.id)).toEqual(["objetivo", "saude"]);
    expect(answeredSections(r)).toHaveLength(1);
    expect(answeredSections(r)[0].section).toBeNull();
  });
  it("filtro por área: geral sempre; cardio/nutri só da escolhida; 'as duas' vê tudo; sem escolha só o geral", () => {
    const g = { area: "geral" as const }, c = { area: "cardio" as const }, n = { area: "nutri" as const }, a = { area: "ambas" as const };
    expect([g, c, n, a].map((q) => isQuestionVisible(q, "cardio"))).toEqual([true, true, false, false]);
    expect([g, c, n, a].map((q) => isQuestionVisible(q, "nutri"))).toEqual([true, false, true, false]);
    expect([g, c, n, a].map((q) => isQuestionVisible(q, "ambas"))).toEqual([true, true, true, true]);
    expect([g, c, n, a].map((q) => isQuestionVisible(q, null))).toEqual([true, false, false, false]);
  });
  it("ficha: agrupa por seção na ordem e pula pergunta de área não escolhida e pergunta sem resposta", () => {
    const questions: PreConsultaQuestion[] = [
      { id: "g1", label: "Profissão?", type: "short", section: "Identificação", area: "geral" },
      { id: "c1", label: "Dor no peito?", type: "long", section: "Cardiologia", area: "cardio" },
      { id: "c2", label: "Palpitações?", type: "long", section: "Cardiologia", area: "cardio" },
      { id: "n1", label: "Água por dia?", type: "short", section: "Nutrição", area: "nutri" },
    ];
    const r = { questions, answers: { g1: "Professora", c1: "Não sei", n1: "2 litros" }, area_escolhida: "cardio" as const };
    const groups = answeredSections(r);
    expect(groups.map((g) => [g.section, g.items.map((i) => i.q.id)])).toEqual([["Identificação", ["g1"]], ["Cardiologia", ["c1"]]]);
    expect(groupBySection([{ section: "A" }, { section: "B" }, { section: "A" }]).map((g) => [g.section, g.items.length])).toEqual([["A", 2], ["B", 1]]);
  });
  it("resumo em demonstração junta as respostas por título de seção", () => {
    const questions: PreConsultaQuestion[] = [
      { id: "c1", label: "Sente dor no peito?", type: "long", section: "Cardiologia — A. Sintomas", area: "cardio" },
      { id: "c2", label: "Sente falta de ar?", type: "long", section: "Cardiologia — A. Sintomas", area: "cardio" },
    ];
    expect(buildSummary(base({ questions, answers: { c1: "Não", c2: "Não se aplica" } }), 0))
      .toEqual(["Cardiologia — A. Sintomas: Sente dor no peito: Não · Sente falta de ar: Não se aplica"]);
  });
});
