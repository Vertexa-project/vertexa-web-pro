// #3428 C15: regras do desenho do plano. Dados sintéticos.
import { describe, expect, it } from "vitest";

import { foodTitle, highlights, meals, momentsOf, planWeeks, prescriptionTitle, returnTitle, splitTasks, startTitle, workoutCards, workoutTitle } from "./layout";
import { buildBlocks, editModule, emptyContent, printedSections } from "./model";
import type { PlanSource } from "./types";

describe("momento do dia: só o que o cadastro diz", () => {
  it.each<[string | null, string | null, string[]]>([
    ["Manhã", "08:00", ["manha"]],
    ["Pré-treino", null, ["pretreino"]],
    ["antes do treino", null, ["pretreino"]],
    ["Almoço e jantar", null, ["refeicoes"]],
    ["Manhã e noite", null, ["manha", "noite"]],
    ["Antes de dormir", null, ["noite"]],
    ["Pós-treino", "18:30", ["outro"]],
    [null, "07:00", ["manha"]],
    [null, "22:00", ["noite"]],
    [null, "15:00", ["outro"]],
    ["1x por semana", null, []],
    ["Longe das refeições", null, []],
    [null, null, []],
  ])("%s / %s", (when, time, out) => expect(momentsOf(when, time)).toEqual(out));
});

describe("semana a semana", () => {
  const spans = (to: string | null) => planWeeks("2026-12-16", to, []).slots.map((s) => `${s.label} ${s.from.slice(5)} ${s.to.slice(5)}`);
  it("adapta os blocos ao intervalo real", () => {
    expect(spans("2027-01-13")).toEqual(["Semana 1 12-16 12-22", "Semana 2 12-23 12-29", "Semana 3 12-30 01-05", "Retorno 01-06 01-13"]);
    expect(spans("2026-12-30")).toEqual(["Semana 1 12-16 12-22", "Retorno 12-23 12-30"]);
    expect(spans("2026-12-20")).toEqual(["Semana 1 12-16 12-19", "Retorno 12-20 12-20"]);
    expect(spans("2027-02-10")).toEqual(["Semana 1 12-16 12-22", "Semana 2 12-23 12-29", "Semanas 3 a 7 12-30 02-02", "Retorno 02-03 02-10"]);
    expect(spans(null)).toHaveLength(3);
  });
  it("cada tarefa cai no bloco da data; depois do retorno fica à parte; sem data é pendência", () => {
    const { dated, undated } = splitTasks(["21/12/2026: aplicação de A, 2,5 mg", "Pendente: fazer TSH"]);
    expect(undated).toEqual(["Pendente: fazer TSH"]);
    const w = planWeeks("2026-12-16", "2027-01-13", [...dated, { iso: "2027-01-27", text: "Reavaliar exames" }]);
    expect(w.slots[0]!.tasks.map((t) => t.text)).toEqual(["aplicação de A, 2,5 mg"]);
    expect(w.later.map((t) => t.iso)).toEqual(["2027-01-27"]);
  });
});

describe("títulos e leitura das linhas", () => {
  it("o título diz a conclusão, sem elogio", () => {
    expect(startTitle("78,9 kg", 2)).toBe("Partimos de 78,9 kg, com 2 prioridades até o retorno");
    expect(startTitle(null, 0)).toBe("Ponto de partida ainda não registrado");
    const { cards } = workoutCards(["Plano em uso: ABC.", "Treino A: Peito · 4 exercícios", "Treino B: Costas · 1 exercício"]);
    expect(workoutTitle(cards, [1], "2026-11-18")).toBe("O treino A não tem registro desde 18/11");
    expect(workoutTitle(cards, [1, 2], "2026-11-18")).toBe("Nenhum treino tem registro desde 18/11");
    expect(workoutTitle(cards, [], "2026-11-18")).toBe("Os 2 treinos têm registro desde 18/11");
    expect(workoutTitle(cards, undefined, undefined)).toBe("Sua divisão tem 2 treinos");
    const m = meals(["Plano em uso: P. Total: 420 kcal/dia.", "Café · 07:30: 2 ovos (420 kcal)"]);
    expect(m.meals).toEqual([{ name: "Café", time: "07:30", content: "2 ovos", kcal: "420 kcal" }]);
    expect(foodTitle(m.meals, m.total)).toBe("1 refeição, 420 kcal por dia");
    expect(prescriptionTitle(3, 1)).toBe("3 itens prescritos, 1 sem horário definido");
    expect(returnTitle("13/01/2027", "Em 4 semanas")).toBe("Retorno em 13/01/2027, em 4 semanas");
  });
  it("os quatro números saem com data; o que falta fica sem valor", () => {
    const h = highlights(["Peso atual: 78,9 kg (pesagem de 07/12/2026)", "IMC: 29 kg/m² (altura 1,65 m)", "Gordura visceral: 9 (avaliação de 07/12/2026)", "Meta de peso: 72 kg"]);
    expect(h.numbers.map((x) => x.value)).toEqual(["78,9 kg", null, null, "nível 9"]);
    expect(h.numbers[0]!.detail).toBe("IMC 29 kg/m² · altura 1,65 m · pesagem de 07/12/2026");
    expect(h.rest).toEqual(["Meta de peso: 72 kg"]);
  });
});

describe("marcações que vão ao PDF", () => {
  const s: PlanSource = {
    patientName: "Mariana Teste", goal: null, weightKg: null, targetKg: null, heightCm: null, weights: [], exams: [], examDocs: [], facts: {},
    workout: { title: "AB", days: [{ id: "a", letter: "A", name: "Peito", exercises: 2 }, { id: "b", letter: "B", name: "Costas", exercises: 2 }], weekBlocks: [] },
    nutrition: null, supplements: [], periodFrom: null, prescriptions: [{ name: "Creatina", kind: "supplement", text: "Creatina: 5 g · Manhã", time: "08:00", when: "Manhã" }],
    applications: [], diagnoses: [], hidden: [], readings: [], body: [], pendingExams: [], logged: { workoutIds: ["b"], since: "2026-11-18" },
  };
  it("treino sem registro, momento e cor do dia; texto editado não leva marcação", () => {
    const sent = printedSections(buildBlocks(s, emptyContent(null)));
    const of = (k: string) => sent.find((x) => x.key === k)!;
    expect(of("treino").focus).toEqual([1]);
    expect(of("suplementos").moments).toEqual([["manha"]]);
    expect(of("rotina").kinds).toEqual(["medicamento", "treino"]);
    const block = buildBlocks(s, emptyContent(null)).find((b) => b.def.key === "treino")!;
    const edited = printedSections(buildBlocks(s, editModule(emptyContent(null), block, "Meu treino", null, ""))).find((x) => x.key === "treino")!;
    expect(edited).toEqual({ key: "treino", title: "Musculação e mobilidade", lines: ["Meu treino"], edited: true });
  });
});
