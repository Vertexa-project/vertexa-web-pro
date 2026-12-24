import { describe, expect, it } from "vitest";

import {
  applyClosingReturn, latestWeightKg, DEFAULT_MILESTONES, MARCO_TITLE, milestoneDueIso, milestoneErrors, milestoneOn, milestoneRows, normalizeMilestones, normalizeSavedMilestones,
  returnReportFileName,
} from "./returnReport";

const TODAY = "2026-12-09";

describe("datas dos marcos (emissão + semanas)", () => {
  it("soma semanas×7 dias a partir da emissão, cruzando mês e ano", () => {
    expect(milestoneDueIso("2026-12-09", 4)).toBe("2027-01-06");
    expect(milestoneDueIso("2026-12-09", 6)).toBe("2027-01-20");
    expect(milestoneDueIso("2026-02-20", 1)).toBe("2026-02-27");
    expect(milestoneDueIso("2028-02-22", 1)).toBe("2028-02-29"); // ano bissexto
  });
  it("monta as linhas do cronograma em ordem de data, com os nomes do catálogo", () => {
    const rows = milestoneRows([{ kind: "exams", weeks: 6 }, { kind: "consult", weeks: 4 }, { kind: "contact", weeks: 1 }], TODAY);
    expect(rows.map((r) => [r.when, r.date, r.what])).toEqual([
      ["Em 1 semana", "16/12/2026", "Conversa de acompanhamento"],
      ["Em 4 semanas", "06/01/2027", "Consulta de retorno"],
      ["Em 6 semanas", "20/01/2027", "Reavaliar exames"],
    ]);
  });
  it("o padrão é retorno em 4 semanas e reavaliar exames em 6; nomes iguais ao catálogo do servidor", () => {
    expect(DEFAULT_MILESTONES).toEqual([{ kind: "consult", weeks: 4 }, { kind: "exams", weeks: 6 }]);
    expect(MARCO_TITLE).toEqual({ consult: "Consulta de retorno", exams: "Reavaliar exames", assessment: "Reavaliação de medidas", contact: "Conversa de acompanhamento" });
  });
  it("normaliza semanas e ordena; ignora lixo salvo", () => {
    expect(normalizeMilestones([{ kind: "exams", weeks: 6.4 }, { kind: "consult", weeks: 2 }])).toEqual([{ kind: "consult", weeks: 2 }, { kind: "exams", weeks: 6 }]);
    expect(normalizeSavedMilestones([{ kind: "consult", weeks: "4" }, { kind: "x", weeks: 1 }, null])).toEqual([{ kind: "consult", weeks: 4 }]);
    expect(normalizeSavedMilestones("nada")).toEqual([]);
  });
});

describe("data escolhida no plano (#3428 C15)", () => {
  it("o marco cai na data escolhida, guarda a data e aproxima as semanas", () => {
    const m = milestoneOn({ kind: "assessment", weeks: 4 }, "2027-01-12", TODAY);
    expect(m).toEqual({ kind: "assessment", weeks: 5, on: "2027-01-12" });
    expect(milestoneRows([m], TODAY)[0]).toMatchObject({ date: "12/01/2027", when: "Em 34 dias" });
    expect(normalizeSavedMilestones([m, { kind: "contact", weeks: 1, on: "ontem" }])).toEqual([m, { kind: "contact", weeks: 1 }]);
  });
  it("data no passado, semanas fora de 1..52 e mais de 8 marcos impedem a aprovação", () => {
    expect(milestoneErrors([{ kind: "consult", weeks: 1, on: "2026-12-01" }], TODAY)).toEqual(['A data do marco "Consulta de retorno" já passou.']);
    expect(milestoneErrors([{ kind: "consult", weeks: 0 }, { kind: "exams", weeks: 53 }], TODAY)).toHaveLength(2);
    expect(milestoneErrors(Array.from({ length: 9 }, () => ({ kind: "contact" as const, weeks: 2 })), TODAY)).toHaveLength(1);
    expect(milestoneErrors(DEFAULT_MILESTONES, TODAY)).toEqual([]);
  });
  it("o prazo do fechamento vale para a primeira consulta de retorno, sem mexer nas outras", () => {
    expect(applyClosingReturn([{ kind: "exams", weeks: 6, on: "2027-01-02" }, { kind: "consult", weeks: 4 }], "2027-01-08", TODAY))
      .toEqual([{ kind: "exams", weeks: 6, on: "2027-01-02" }, { kind: "consult", weeks: 4, dueOn: "2027-01-08" }]);
  });
  it("nome do arquivo sem acento e com a data da emissão", () => {
    expect(returnReportFileName("Mariana Teste Açaí", TODAY)).toBe("plano-retorno-mariana-teste-acai-2026-12-09.pdf");
  });
});

describe("latestWeightKg (D236)", () => {
  it("pega a pesagem mais recente da série, mesmo fora do período do relatório", () => {
    expect(latestWeightKg([{ weight: 73.8 }, { weight: 70.1 }, { weight: "70.3" }])).toBe(70.3);
  });
  it("ignora peso vazio no fim e devolve null sem série", () => {
    expect(latestWeightKg([{ weight: 71 }, { weight: null }])).toBe(71);
    expect(latestWeightKg([])).toBeNull();
  });
});
