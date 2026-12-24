// #3428 C15: as regras que não podem falhar. Dados sintéticos.
import { describe, expect, it } from "vitest";

import { buildBlocks, checkReading, editModule, emptyContent, keepEdited, normalizePlan, printedSections, readingChecks, reviewPlan, toggleDiagnosis, toggleModule } from "./model";
import { doseTokens, hiddenPhrases, mentionsHidden, unprescribedDose } from "./rules";
import type { ModuleKey, PlanContent, PlanSource, Prescription } from "./types";

const RX: Prescription[] = [
  { name: "Creatina", kind: "supplement", text: "Creatina: 5 g · Manhã", time: "08:00" },
  { name: "Vitamina D", kind: "supplement", text: "Vitamina D: 2.000 UI · 1x por dia", time: null },
  { name: "Medicamento A", kind: "medication", text: "Medicamento A: 2,5 mg · 1x por semana", time: null },
];
const source = (over: Partial<PlanSource> = {}): PlanSource => ({
  patientName: "Mariana Teste", goal: "Ganhar força", weightKg: 70, targetKg: null, heightCm: 165, weights: [], exams: [], examDocs: [], facts: {},
  workout: null, nutrition: { title: "Plano 1", meals: [{ name: "Café", time: "07:00", items: ["Iogurte 200 g"], calories: 300 }] },
  supplements: [], periodFrom: null, closingConducts: ["Dormir 8 horas"], visibleHypotheses: [],
  prescriptions: RX, applications: [], diagnoses: [{ id: "d1", text: "Obesidade", cid: "E66.0" }], hidden: ["Resistência à insulina"],
  readings: [], body: [], pendingExams: [], ...over,
});
const block = (s: PlanSource, c: PlanContent, key: ModuleKey) => buildBlocks(s, c).find((b) => b.def.key === key)!;
const edit = (s: PlanSource, c: PlanContent, key: ModuleKey, text: string) => editModule(c, block(s, c, key), text, "Dra. Teste", "2026-12-24T12:00:00Z");
const blockers = (s: PlanSource, c: PlanContent) => reviewPlan(s, c, buildBlocks(s, c)).blockers;
const printed = (s: PlanSource, c: PlanContent) => JSON.stringify(printedSections(buildBlocks(s, c)));
const empty = emptyContent(null);

describe("1. nenhuma dose fora da prescrição", () => {
  it("o que vem da fonte passa, com a dose copiada do cadastro", () => {
    expect(blockers(source(), empty)).toEqual([]);
    expect(block(source(), empty, "suplementos").lines).toEqual(["Creatina: 5 g · Manhã", "Vitamina D: 2.000 UI · 1x por dia"]);
  });
  it.each<[ModuleKey, string]>([
    ["suplementos", "Creatina: 10 g · Manhã"],
    ["suplementos", "Creatina: 5 g · 3x por dia"],
    ["suplementos", "Vitamina D: 5 g"],
    ["suplementos", "Ômega 3: 1 cápsula"],
    ["prioridades", "Tomar duas cápsulas à noite"],
    ["prioridades", "Começar creatina 10g"],
    ["manipulados", "Fórmula da farmácia 300 mg"],
    ["pele", "Ácido fictício 500 mcg à noite"],
    ["alimentacao", "Creatina 500 mg no café"],
    ["treino", "Antes do treino, 10 g de creatina"],
  ])("%s: texto à mão \"%s\" bloqueia a aprovação", (key, line) => {
    const c = toggleModule(edit(source(), empty, key, line), key, true);
    expect(blockers(source(), c).join(" ")).toMatch(/confira a dose/i);
  });
  it("texto de origem livre (conduta da consulta) com dose sem prescrição também bloqueia", () => {
    expect(blockers(source({ closingConducts: ["Iniciar remédio B 20 mg"] }), empty).join(" ")).toMatch(/confira a dose/i);
  });
  it("reescrever sem mudar a dose, grama de comida e valor de laudo passam", () => {
    expect(unprescribedDose("Creatina 5 g pela manhã", "suplementos", RX, true)).toBe(false);
    expect(unprescribedDose("Vitamina D 2000 UI, 1x por dia", "suplementos", RX, true)).toBe(false);
    expect(unprescribedDose("Frango 120 g no almoço", "alimentacao", RX, true)).toBe(false);
    expect(unprescribedDose("Glicose 92 mg/dL", "exames", RX, true)).toBe(false);
    expect(doseTokens("2,5 µg").map((t) => t.key)).toEqual(["2.5mcg"]);
  });
});

describe("2. hipótese oculta não sai", () => {
  it("diagnóstico só sai marcado; hipótese oculta não está em nada que é impresso", () => {
    expect(printed(source(), empty)).not.toContain("Obesidade");
    expect(printed(source(), toggleDiagnosis(empty, "d1", true))).toContain("Diagnóstico: Obesidade (CID E66.0)");
    const s = source({ closingConducts: ["Investigar RESISTENCIA A INSULINA", "Dormir 8 horas"], facts: { Achados: ["Sugere resistência à insulina."] }, exams: [] });
    expect(printed(s, toggleModule(empty, "exames", true))).not.toMatch(/insulina/i);
    expect(blockers(s, empty).join(" ")).toMatch(/hipótese oculta/);
  });
  it("digitada à mão: sai da prévia, bloqueia, e vale também em módulo desligado", () => {
    const c = edit(source(), empty, "prioridades", "Tratar a resistência à insulina");
    expect(printed(source(), c)).not.toMatch(/insulina/);
    expect(blockers(source(), c).join(" ")).toMatch(/hipótese oculta/);
    const off = toggleModule(edit(source(), empty, "pele", "resistência à insulina"), "pele", false);
    expect(blockers(source(), off).join(" ")).toMatch(/hipótese oculta/);
  });
  it("frase de um campo longo do prontuário conta; palavra dentro de outra não", () => {
    const p = hiddenPhrases(["Hipótese diagnóstica: SOP. Anemia leve"]);
    expect(mentionsHidden("há anemia leve", p)).toBe(true);
    expect(mentionsHidden("Tomar sopa", p)).toBe(false);
  });
});

describe("3. texto editado fica marcado e não é trocado", () => {
  it("a fonte muda: o texto fica, a tela avisa; manter limpa o aviso; igual à fonte volta a segui-la", () => {
    const c = edit(source(), empty, "prioridades", "Meu texto");
    expect(block(source(), c, "prioridades")).toMatchObject({ lines: ["Meu texto"], stale: false, edited: { by: "Dra. Teste" } });
    const s2 = source({ closingConducts: ["Conduta nova"] });
    const b = block(s2, c, "prioridades");
    expect([b.lines, b.stale]).toEqual([["Meu texto"], true]);
    expect(reviewPlan(s2, c, buildBlocks(s2, c)).pendencies).toContain("Prioridades do ciclo: a fonte mudou depois da sua edição.");
    expect(block(s2, keepEdited(c, b), "prioridades")).toMatchObject({ lines: ["Meu texto"], stale: false });
    expect(block(s2, editModule(c, b, "Conduta nova", null, ""), "prioridades").edited).toBeNull();
  });
});

describe("4. exame lido por IA precisa de conferência", () => {
  const s = source({ examDocs: [{ id: "x1", title: "Hemograma", date: "2026-12-01" }], readings: [{ docId: "x1", lines: ["Dentro da faixa"] }] });
  it("bloqueia com o módulo ligado, libera conferido ou desligado, e pede de novo se a leitura mudar", () => {
    expect(blockers(s, empty)).toContain('Confira a leitura do exame "Hemograma".');
    const ok = checkReading(empty, "x1", readingChecks(s, empty)[0]!.mark, "Dra. Teste", "2026-12-24T12:00:00Z");
    expect(blockers(s, ok)).toEqual([]);
    expect(blockers(s, toggleModule(empty, "exames", false))).toEqual([]);
    expect(blockers({ ...s, readings: [{ docId: "x1", lines: ["Fora da faixa"] }] }, ok)).toContain('Confira a leitura do exame "Hemograma".');
  });
});

describe("5. módulo ligado sem dado vira pendência, não página", () => {
  it("vai sem linhas (uma linha no PDF) e aparece na lista", () => {
    const c = toggleModule(toggleModule(empty, "manipulados", true), "cardio", true);
    const sent = printedSections(buildBlocks(source(), c));
    expect(sent.find((x) => x.key === "manipulados")?.lines).toEqual([]);
    expect(sent.find((x) => x.key === "treino")?.lines).toEqual([]);
    expect(sent.map((x) => x.key)).not.toContain("pele"); // desligado não aparece
    expect(sent.map((x) => x.key)).not.toContain("medicamentos");
    const p = reviewPlan(source(), c, buildBlocks(source(), c)).pendencies.join(" ");
    for (const t of ["Manipulados", "Cardio", "Musculação e mobilidade"]) expect(p).toContain(`${t}: sem dado`);
  });
  it("opcionais começam desligados e os do núcleo não desligam", () => {
    expect(block(source(), empty, "medicamentos").on).toBe(false);
    expect(block(source(), toggleModule(empty, "alimentacao", false), "alimentacao").on).toBe(true);
  });
});

describe("rascunho do relatório antigo", () => {
  it("o que foi escrito nele entra como editado; medida antiga não", () => {
    const c = normalizePlan({ version: 1, sections: [
      { key: "partida", items: ["Peso registrado: 99 kg"], include: true },
      { key: "condutas", items: ["Dormir 8 horas", "Voltar com o diário"], include: true },
    ] }, source());
    expect(block(source(), c, "prioridades").lines).toEqual(["Dormir 8 horas", "Voltar com o diário"]);
    expect(block(source(), c, "composicao").edited).toBeNull();
  });
});

describe("exame pedido duas vezes", () => {
  it("pendente repetido aparece uma vez, com o pedido mais novo; o recebido continua", () => {
    const e = (name: string, status: string, orderDate: string) => ({ name, status, orderDate }) as never;
    const s = source({
      exams: [e("Ultrassom", "pending", "2026-12-10"), e("ultrassom ", "pending", "2026-12-17"), e("Ultrassom", "pending", "2026-12-17"), e("Ultrassom", "received", "2026-10-01")],
      pendingExams: ["Ultrassom", "ultrassom ", "Glicose"],
    });
    const lines = block(s, toggleModule(empty, "exames", true), "exames").lines;
    expect(lines.filter((l) => /ainda pendente/.test(l))).toHaveLength(1);
    expect(lines.join()).toContain("17/12/2026");
    expect(lines.filter((l) => /já entregue/.test(l))).toHaveLength(1);
    expect(block(s, empty, "cronograma").lines.filter((l) => l.startsWith("Pendente: fazer"))).toEqual(["Pendente: fazer Ultrassom", "Pendente: fazer Glicose"]);
  });
});
