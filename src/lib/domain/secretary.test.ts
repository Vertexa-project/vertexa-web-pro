import { describe, expect, it } from "vitest";

import {
  dueInfo, examLineTitle, examMissingText, examProgress, examProgressText, normalizeQueue, pendingNames, previewDue, sortQueue,
  type ExamItemStatus,
} from "./secretary";

const it5 = (...s: ExamItemStatus[]) => s.map((status) => ({ status }));

describe("examProgress — exames parciais", () => {
  it("3 de 5 recebidos: 2 pendentes, ainda na fila", () => {
    const p = examProgress(it5("received", "received", "received", "pending", "pending"));
    expect(p).toEqual({ total: 5, delivered: 3, pending: 2, complete: false });
    expect(examProgressText(p.delivered, p.total)).toBe("3 de 5 entregues");
    expect(examMissingText(p.pending)).toBe("faltam 2");
  });
  it("só sai da fila quando todos chegam", () => {
    expect(examProgress(it5("received", "received")).complete).toBe(true);
    expect(examProgress(it5("received", "pending")).complete).toBe(false);
  });
  it("dispensado não conta no total nem como pendente", () => {
    const p = examProgress(it5("received", "received", "received", "dismissed", "pending"));
    expect(p).toEqual({ total: 4, delivered: 3, pending: 1, complete: false });
    expect(examMissingText(1)).toBe("falta 1");
    expect(examProgress(it5("received", "dismissed")).complete).toBe(true);
  });
  it("pedido sem nenhum item contado (todos dispensados) está completo, 0 de 0", () => {
    expect(examProgress(it5("dismissed", "dismissed"))).toEqual({ total: 0, delivered: 0, pending: 0, complete: true });
  });
  it("singular e zero: '0 de 1 entregue', '0 de 5 entregues'", () => {
    expect(examProgressText(0, 1)).toBe("0 de 1 entregue");
    expect(examProgressText(0, 5)).toBe("0 de 5 entregues");
  });
});

describe("sortQueue — ordenação das filas", () => {
  const today = "2026-12-01";
  const r = (name: string, due: string | null) => ({ patient_name: name, due_on: due });
  it("atrasado (mais antigo primeiro) → hoje → futuro → sem prazo", () => {
    const out = sortQueue([r("Futuro", "2026-12-10"), r("SemPrazo", null), r("Hoje", "2026-12-01"), r("Atrasado3", "2026-11-28"), r("Atrasado1", "2026-11-30"), r("Amanhã", "2026-12-02")], today);
    expect(out.map((x) => x.patient_name)).toEqual(["Atrasado3", "Atrasado1", "Hoje", "Amanhã", "Futuro", "SemPrazo"]);
  });
  it("empate de prazo: ordem alfabética pt-BR (Ângela antes de Bia)", () => {
    const out = sortQueue([r("Bia", "2026-12-02"), r("Ângela", "2026-12-02"), r("Carla", "2026-12-02")], today);
    expect(out.map((x) => x.patient_name)).toEqual(["Ângela", "Bia", "Carla"]);
  });
  it("não muda a lista original e vale para virada de ano", () => {
    const src = [r("B", "2027-01-02"), r("A", "2026-12-31")];
    expect(sortQueue(src, "2026-12-31").map((x) => x.patient_name)).toEqual(["A", "B"]);
    expect(src[0].patient_name).toBe("B");
  });
});

describe("dueInfo / textos", () => {
  const today = "2026-12-01";
  it("atrasado, hoje, amanhã, futuro e sem prazo", () => {
    expect(dueInfo("2026-11-29", today)).toEqual({ overdue: true, today: false, text: "atrasado há 2 dias · 29/11/2026" });
    expect(dueInfo("2026-12-01", today)).toEqual({ overdue: false, today: true, text: "hoje · 01/12/2026" });
    expect(dueInfo("2026-12-02", today).text).toBe("amanhã · 02/12/2026");
    expect(dueInfo("2026-12-06", today).text).toBe("em 5 dias · 06/12/2026");
    expect(dueInfo(null, today)).toEqual({ overdue: false, today: false, text: "sem prazo" });
  });
  it("o que falta, sem passar de 4 nomes", () => {
    const names = ["A", "B", "C", "D", "E", "F"].map((name, i) => ({ id: String(i), name }));
    expect(pendingNames(names.slice(0, 2))).toBe("A, B");
    expect(pendingNames(names)).toBe("A, B, C, D e mais 2");
  });
  it("título da linha de exame", () => {
    expect(examLineTitle({ source: "reminder", title: null, pending: [{ id: "1", name: "Raio-X" }] })).toBe("Raio-X");
    expect(examLineTitle({ source: "order", title: " Check-up ", pending: [] })).toBe("Check-up");
    expect(examLineTitle({ source: "order", title: null, pending: [] })).toBe("Pedido de exames");
  });
  it("prévia do prazo da frase", () => {
    expect(previewDue("2026-12-02", "amanhã")).toBe("amanhã · 02/12/2026");
    expect(previewDue(null, null)).toBe("sem prazo");
  });
  it("normalizeQueue tolera resposta vazia ou malformada", () => {
    expect(normalizeQueue(null)).toEqual({ clinical: false, today: "", return_days: 30, exams: [], returns: [], tasks: [], care: [] });
    expect(normalizeQueue({ clinical: true, exams: "x", tasks: [{ id: "t" }] }).tasks).toHaveLength(1);
    expect(normalizeQueue({ clinical: true, exams: "x" }).exams).toEqual([]);
    expect(normalizeQueue({ clinical: true, care: "x" }).care).toEqual([]);
  });
});
