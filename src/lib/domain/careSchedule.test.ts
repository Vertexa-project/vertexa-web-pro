import { describe, expect, it } from "vitest";

import {
  DEFAULT_TEMPLATE, addDaysIso, applyExamProgress, dischargeMilestones, examAutoClose, examMilestoneText, generateMilestones, milestoneState,
  normalizeCareSchedule, normalizeTemplate, pausedDays, resumeMilestones, validateTemplate, type Milestone,
} from "./careSchedule";

const ms = (over: Partial<Milestone>): Milestone => ({
  id: "m", day_offset: 0, title: "t", kind: "contact", due_on: "2026-12-01", original_due_on: "2026-12-01", status: "planned", done_at: null,
  auto_done: false, note: null, exam_order_id: null, exam_total: null, exam_delivered: null, exam_names: [], ...over,
});

describe("geração dos marcos", () => {
  it("D0, D15, D30, D45 e D60 a partir da data de início (virada de mês e de ano)", () => {
    const g = generateMilestones("2026-12-01", DEFAULT_TEMPLATE, "2026-12-01");
    expect(g.map((x) => [x.day, x.due_on])).toEqual([[0, "2026-12-01"], [15, "2026-12-16"], [30, "2026-12-31"], [45, "2027-01-15"], [60, "2027-01-30"]]);
    expect(g.map((x) => x.kind)).toEqual(["contact", "contact", "exams", "contact", "consult"]);
    expect(g.every((x) => x.status === "planned")).toBe(true);
  });
  it("ano bissexto: D60 de 01/01/2028 é 01/03/2028", () => {
    expect(addDaysIso("2028-01-01", 60)).toBe("2028-03-01");
  });
  it("início no passado: marcos com mais de 7 dias de atraso nascem pulados; os de até 7 dias seguem planejados", () => {
    const g = generateMilestones("2026-10-22", DEFAULT_TEMPLATE, "2026-12-01"); // D0 = 40 dias atrás
    expect(g.map((x) => x.status)).toEqual(["skipped", "skipped", "skipped", "planned", "planned"]);
    const edge = generateMilestones("2026-11-24", [{ day: 0, title: "a", kind: "contact", exams: [] }, { day: 1, title: "b", kind: "contact", exams: [] }], "2026-12-01");
    expect(edge.map((x) => x.status)).toEqual(["planned", "planned"]); // 7 dias atrás ainda conta
    expect(generateMilestones("2026-11-23", [{ day: 0, title: "a", kind: "contact", exams: [] }], "2026-12-01")[0].status).toBe("skipped");
  });
  it("modelo editado: ordena por dia e não altera o modelo original", () => {
    const tpl = [{ day: 30, title: "b", kind: "exams" as const, exams: ["TSH"] }, { day: 7, title: "a", kind: "contact" as const, exams: [] }];
    const copy = JSON.stringify(tpl);
    expect(generateMilestones("2026-12-01", tpl, "2026-12-01").map((x) => x.day)).toEqual([7, 30]);
    expect(JSON.stringify(tpl)).toBe(copy);
  });
});

describe("estado do marco", () => {
  const today = "2026-12-01";
  it("previsto, hoje, atrasado, feito, pulado e cancelado", () => {
    expect(milestoneState(ms({ due_on: "2026-12-02" }), today, "active")).toBe("upcoming");
    expect(milestoneState(ms({ due_on: "2026-12-01" }), today, "active")).toBe("today");
    expect(milestoneState(ms({ due_on: "2026-11-30" }), today, "active")).toBe("overdue");
    expect(milestoneState(ms({ status: "done", due_on: "2026-11-01" }), today, "active")).toBe("done");
    expect(milestoneState(ms({ status: "skipped" }), today, "active")).toBe("skipped");
    expect(milestoneState(ms({ status: "cancelled" }), today, "discharged")).toBe("cancelled");
  });
  it("em pausa o marco planejado fica congelado (nem atrasado nem hoje); feito continua feito", () => {
    expect(milestoneState(ms({ due_on: "2026-11-01" }), today, "paused")).toBe("frozen");
    expect(milestoneState(ms({ status: "done" }), today, "paused")).toBe("done");
  });
});

describe("pausa e retomada", () => {
  const list = [
    ms({ id: "a", due_on: "2026-11-20" }),                 // atrasado ANTES da pausa
    ms({ id: "b", due_on: "2026-12-05" }),
    ms({ id: "c", due_on: "2026-12-20" }),
    ms({ id: "d", status: "done", due_on: "2026-12-06" }), // feito: não anda
    ms({ id: "e", status: "skipped", due_on: "2026-12-07" }),
    ms({ id: "f", due_on: "2026-11-25" }),                 // exatamente no dia da pausa: anda
  ];
  it("dias pausados = hoje − dia da pausa (nunca negativo; sem pausa = 0)", () => {
    expect(pausedDays("2026-11-25", "2026-12-05")).toBe(10);
    expect(pausedDays("2026-12-05", "2026-12-01")).toBe(0);
    expect(pausedDays(null, "2026-12-01")).toBe(0);
  });
  it("retomar desloca só os planejados com data >= dia da pausa pelos dias parados", () => {
    const r = resumeMilestones(list, "2026-11-25", "2026-12-05");
    expect(Object.fromEntries(r.map((m) => [m.id, m.due_on]))).toEqual({ a: "2026-11-20", b: "2026-12-15", c: "2026-12-30", d: "2026-12-06", e: "2026-12-07", f: "2026-12-05" });
    expect(list[1].due_on).toBe("2026-12-05"); // não muta a entrada
  });
  it("pausar e retomar no mesmo dia não desloca nada", () => {
    expect(resumeMilestones(list, "2026-12-05", "2026-12-05")).toEqual(list);
  });
});

describe("alta", () => {
  it("cancela só os planejados; feitos e pulados ficam como histórico", () => {
    const r = dischargeMilestones([ms({ id: "1" }), ms({ id: "2", status: "done" }), ms({ id: "3", status: "skipped" }), ms({ id: "4", due_on: "2027-01-01" })]);
    expect(r.map((m) => m.status)).toEqual(["cancelled", "done", "skipped", "cancelled"]);
  });
});

describe("conclusão automática pelo exame", () => {
  const exam = ms({ kind: "exams", exam_order_id: "o1", exam_total: 3, exam_delivered: 2 });
  it("completo quando entregues >= total (dispensado já fica fora do total)", () => {
    expect(examAutoClose(3, 2)).toBe(false);
    expect(examAutoClose(3, 3)).toBe(true);
    expect(examAutoClose(0, 0)).toBe(true); // tudo dispensado
    expect(examAutoClose(null, null)).toBe(false);
  });
  it("chegou o último item: o marco ligado ao pedido fica feito sozinho", () => {
    const r = applyExamProgress(exam, "o1", 3, 3);
    expect(r.status).toBe("done");
    expect(r.auto_done).toBe(true);
  });
  it("parcial (2 de 3) não fecha", () => {
    expect(applyExamProgress(exam, "o1", 3, 2).status).toBe("planned");
  });
  it("pedido de outro marco não é afetado", () => {
    expect(applyExamProgress(exam, "outro", 3, 3)).toBe(exam);
  });
  it("reabrir um item devolve o marco fechado sozinho; o concluído à mão não volta", () => {
    const auto = { ...exam, status: "done" as const, auto_done: true };
    expect(applyExamProgress(auto, "o1", 3, 2)).toMatchObject({ status: "planned", auto_done: false });
    const manual = { ...exam, status: "done" as const, auto_done: false };
    expect(applyExamProgress(manual, "o1", 3, 2).status).toBe("done");
  });
  it("texto do marco de exames", () => {
    expect(examMilestoneText({ ...exam, exam_order_id: null, exam_total: null, exam_delivered: null })).toBe("Pedido de exames ainda não gerado");
    expect(examMilestoneText(exam)).toBe("2 de 3 entregues · fecha sozinho quando chegarem todos");
    expect(examMilestoneText({ ...exam, status: "done", auto_done: true })).toMatch(/Fechado sozinho/);
  });
});

describe("modelo e normalização", () => {
  it("valida dia, título e quantidade", () => {
    expect(validateTemplate(DEFAULT_TEMPLATE)).toBeNull();
    expect(validateTemplate([{ day: 400, title: "x", kind: "contact", exams: [] }])).toMatch(/0 a 365/);
    expect(validateTemplate([{ day: Number.NaN, title: "x", kind: "contact", exams: [] }])).toMatch(/0 a 365/);
    expect(validateTemplate([{ day: 1, title: "  ", kind: "contact", exams: [] }])).toMatch(/título/);
    expect(validateTemplate(Array.from({ length: 13 }, (_, i) => ({ day: i, title: "x", kind: "contact" as const, exams: [] })))).toMatch(/No máximo 12/);
  });
  it("normaliza respostas incompletas da RPC", () => {
    expect(normalizeCareSchedule(null)).toEqual({ clinical: false, today: "", schedule: null, milestones: [] });
    expect(normalizeTemplate(null).steps).toEqual(DEFAULT_TEMPLATE);
    expect(normalizeTemplate({ custom: true, steps: [{ day: 7, title: "a" }] })).toEqual({ custom: true, steps: [{ day: 7, title: "a", kind: "contact", exams: [] }] });
  });
});
