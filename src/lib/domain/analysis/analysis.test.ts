import { describe, expect, it } from "vitest";

import { analysisInput, emptyAnalysisInput } from "@/lib/pdf/preview/analysisFixtures";
import { alignRect, DEFAULT_MARKS, FRAME, validMarks } from "./align";
import { bioPair, buildBody } from "./body";
import { NO_PREVIOUS, NO_RECORD, variation } from "./delta";
import { buildAnalysisModel } from "./model";
import { buildNext } from "./next";
import { planPages } from "./pages";
import { addDays, MAX_DAYS, resolveAnalysisPeriod } from "./period";
import { choosePairs, unposedCount } from "./photos";
import { buildRoutine, square, supplementLines } from "./routine";
import { buildTraining, weeksOf } from "./training";

const period = (...args: Parameters<typeof resolveAnalysisPeriod>) => {
  const r = resolveAnalysisPeriod(...args);
  if (!r.ok) throw new Error(r.error);
  return r.period;
};
const noDates = { before: null, after: null };

describe("período e período anterior", () => {
  it("30, 60 e 90 dias contam hoje; o anterior tem o mesmo tamanho e encosta no começo", () => {
    for (const n of [30, 60, 90] as const) {
      const p = period(String(n) as "30", "2026-12-16");
      expect(p.days).toBe(n);
      expect(p.to).toBe("2026-12-16");
      expect(p.from).toBe(addDays("2026-12-16", 1 - n));
      expect(p.prevTo).toBe(addDays(p.from, -1));
      expect(p.prevFrom).toBe(addDays(p.from, -n));
    }
  });
  it("um mês: fechado usa o mês inteiro, o atual para em hoje", () => {
    expect(period("month", "2026-12-16", { month: "2026-02" })).toMatchObject({ from: "2026-02-01", to: "2026-02-28", days: 28, prevFrom: "2026-01-04", prevTo: "2026-01-31" });
    expect(period("month", "2026-12-16", { month: "2026-12" })).toMatchObject({ to: "2026-12-16", days: 16 });
    expect(resolveAnalysisPeriod("month", "2026-12-16", { month: "2027-01" }).ok).toBe(false);
  });
  it("datas livres recusam o que não dá para comparar", () => {
    const bad = (from: string, to: string) => resolveAnalysisPeriod("custom", "2026-12-16", { from, to }).ok;
    expect(bad("", "2026-12-01")).toBe(false);
    expect(bad("2026-12-10", "2026-12-01")).toBe(false);
    expect(bad("2026-12-01", "2026-12-17")).toBe(false);
    expect(bad("2026-12-12", "2026-12-16")).toBe(false);
    expect(bad(addDays("2026-12-16", -MAX_DAYS), "2026-12-16")).toBe(false);
    expect(bad(addDays("2026-12-16", 1 - MAX_DAYS), "2026-12-16")).toBe(true);
  });
});

describe("par de fotos", () => {
  const photo = (id: string, taken_at: string, pose: string | null) => ({ id, taken_at, pose });
  const list = [photo("c", "2026-12-01", "front"), photo("a", "2026-10-01", "front"), photo("b", "2026-11-01", "front"), photo("d", "2026-11-02", "back"), photo("x", "2026-11-03", null)];
  it("primeira ou penúltima contra a última, só nas vistas escolhidas", () => {
    expect(choosePairs(list, "first", ["front"]).map((p) => [p.before?.id, p.after?.id])).toEqual([["a", "c"]]);
    expect(choosePairs(list, "previous", ["front"]).map((p) => [p.before?.id, p.after?.id])).toEqual([["b", "c"]]);
    expect(choosePairs(list, "first", ["back", "front"]).map((p) => p.pose)).toEqual(["front", "back"]);
  });
  it("uma foto só não vira antes e depois; foto sem vista fica de fora e é contada", () => {
    expect(choosePairs(list, "first", ["back"])[0]).toMatchObject({ before: null, after: { id: "d" } });
    expect(choosePairs(list, "first", ["side"])[0]).toMatchObject({ before: null, after: null });
    expect(unposedCount(list)).toBe(1);
  });
});

describe("alinhamento pela altura", () => {
  it("cabeça e pés caem nas mesmas linhas, qualquer que seja o enquadramento", () => {
    for (const [marks, w, h] of [[{ top: 0.1, bottom: 0.9 }, 900, 1600], [{ top: 0.3, bottom: 0.7 }, 1200, 1200]] as const) {
      const r = alignRect(marks, w, h);
      expect(r.y + marks.top * r.h).toBeCloseTo(FRAME.top * FRAME.height);
      expect(r.y + marks.bottom * r.h).toBeCloseTo(FRAME.bottom * FRAME.height);
      expect(r.w / r.h).toBeCloseTo(w / h);
      expect(r.x + r.w / 2).toBeCloseTo(FRAME.width / 2);
    }
  });
  it("marca impossível volta ao padrão", () => {
    expect(validMarks({ top: 0.6, bottom: 0.5 })).toBe(false);
    expect(alignRect({ top: 0.6, bottom: 0.5 }, 300, 400)).toEqual(alignRect(DEFAULT_MARKS, 300, 400));
  });
});

describe("variação e ausência de registro", () => {
  it("compara com o anterior e nunca transforma ausência em zero", () => {
    expect(variation(80, 82.5, " kg")).toBe("−2,5 kg em relação ao período anterior");
    expect(variation(3, 1, "", 0)).toBe("+2 em relação ao período anterior");
    expect(variation(5, 5, "")).toBe("igual ao período anterior");
    expect(variation(5, null, "")).toBe(NO_PREVIOUS);
    expect(variation(null, 5, "")).toBeNull();
    expect(square("agua", "Água", 0, 30, "dias")).toMatchObject({ text: NO_RECORD, filled: null });
    expect(square("agua", "Água", 15, 30, "dias")).toMatchObject({ text: "15 de 30 dias", filled: 5 });
  });
  it("quase sem dados: nada de 0% e os módulos se declaram vazios", () => {
    const m = buildAnalysisModel(emptyAnalysisInput(), noDates);
    expect(JSON.stringify(m)).not.toMatch(/"0%|0 min"/);
    expect([m.training.sessions.value, m.training.cardio.value, m.routine.water.value, m.routine.doses.value, m.body.fat.value]).toEqual(Array(5).fill(NO_RECORD));
    expect(m.training.weeks).toEqual([]);
    expect(m.next.steps).toEqual([]);
  });
});

describe("corpo", () => {
  it("usa o último valor de cada período; gordura de método diferente não se compara", () => {
    const input = analysisInput("90");
    const body = buildBody(input, noDates);
    expect(body.weight.value).toBe("78,9 kg");
    expect(body.muscle).toMatchObject({ value: "26,6 kg", change: "+1,2 kg em relação ao período anterior" });
    input.assessments[0]!.method = "adipometro";
    expect(buildBody(input, noDates).fat.change).toBe("método diferente do período anterior");
  });
  it("a bio acompanha as datas das fotos", () => {
    const list = ["2026-10-01", "2026-11-01", "2026-12-01"].map((date) => ({ date, method: null, weight: 80, fatPct: null, measurements: null }));
    expect(bioPair(list, { before: "2026-11-02", after: "2026-12-02" }).map((a) => a?.date)).toEqual(["2026-11-01", "2026-12-01"]);
    expect(bioPair(list, noDates).map((a) => a?.date)).toEqual(["2026-10-01", "2026-12-01"]);
  });
});

describe("treino e rotina", () => {
  it("totais vêm da adesão do servidor e a soma das semanas bate com eles", () => {
    const input = analysisInput("30");
    const row = input.adherence.current[0]!;
    const units = new Set(input.done.filter((d) => d.day >= row.de && d.day <= row.ate).map((d) => d.day)).size;
    const t = buildTraining(input);
    expect(t.sessions.value).toBe("38 de 52");
    expect(t.weeks.reduce((a, w) => a + w.done, 0)).toBe(units);
    expect(buildRoutine(input).areas.map((a) => a.percent)).toEqual(input.adherence.current.map((r) => r.percentual));
  });
  it("ficha que começou no meio do período: treinos de antes aparecem e o previsto diz desde quando", () => {
    const input = analysisInput("30");
    const row = input.adherence.current.find((r) => r.area === "treino")!;
    row.de = addDays(input.period.to, -6);
    row.feito = 2;
    row.previsto = 5;
    input.done = [-20, -19, -3, -1].map((d) => ({ day: addDays(input.period.to, d), workoutId: "w" }));
    const t = buildTraining(input);
    const since = `${row.de.slice(8)}/${row.de.slice(5, 7)}`;
    expect(t.sessions).toMatchObject({ value: "4", goal: `ficha atual, desde ${since}: 2 de 5` });
    expect(t.weeks.reduce((a, w) => a + w.done, 0)).toBe(4);
    expect(t.planSince).toBe(since);
    const r = buildRoutine(input);
    expect(r.areas.find((a) => a.area === "treino")!.detail).toContain(`conta desde ${since}`);
    expect(r.squares[0]!.text).toBe(`2 de 5 treinos desde ${since}`);
  });
  it("sessão acima de 3 h fica fora da duração média", () => {
    const input = analysisInput("30");
    input.durations = [{ day: input.period.to, minutes: 50 }, { day: input.period.to, minutes: 600 }];
    expect(buildTraining(input).duration.value).toBe("50 min");
  });
  it("ficha nunca feita é marcada; semanas cobrem o período sem passar dele", () => {
    expect(buildTraining(analysisInput("90")).divisions.map((d) => d.never)).toEqual([false, false, false, false, false, true]);
    expect(weeksOf("2026-12-01", "2026-12-10")).toEqual([{ from: "2026-12-01", to: "2026-12-07" }, { from: "2026-12-08", to: "2026-12-10" }]);
  });
  it("suplemento conta só dentro da vigência", () => {
    const input = analysisInput("30");
    const { to } = input.period;
    input.supplements = [{ id: "s", name: "X", kind: null, startsOn: addDays(to, -3), endsOn: null, createdOn: input.period.from }];
    input.intakes = [-10, -2, -1].map((d) => ({ supplementId: "s", day: addDays(to, d) }));
    expect(supplementLines(input)[0]).toMatchObject({ detail: "2 de 4 doses", value: "50%" });
  });
});

describe("próximos passos e páginas", () => {
  it("pendência vencida vem antes do que ainda vai vencer, no máximo três", () => {
    const n = buildNext(analysisInput("90"));
    expect(n.steps.map((s) => s.title)).toEqual(["Repetir bioimpedância", "Coletar exames", "Consulta de retorno"]);
    expect(n.steps[0]!.detail).toContain("pendente");
    expect(n.returnOn).toBe(addDays("2026-12-16", 24));
  });
  it("retornos iguais aparecem uma vez e não ocupam os três próximos passos", () => {
    const input = analysisInput("30");
    const day = addDays(input.today, 30);
    const back = (dueOn: string) => ({ title: "Consulta de retorno", kind: "consult", dueOn, status: "planned" });
    input.milestones = [back(day), back(day), back(day), { title: "Exames", kind: "exams", dueOn: addDays(day, 2), status: "planned" }, back(addDays(day, 9))];
    const n = buildNext(input);
    expect(n.steps.map((s) => s.title).slice(0, 2)).toEqual(["Consulta de retorno", "Exames"]);
    expect(n.steps.filter((s) => s.title === "Consulta de retorno")).toHaveLength(1);
    expect(n.schedule.map((s) => s.title)).toEqual(["Consulta de retorno", "Exames", "Consulta de retorno"]);
  });
  it("treino feito antes da ficha atual não sai como não registrado; o previsto só marca as semanas da ficha", () => {
    const input = analysisInput("30");
    const row = input.adherence.current.find((r) => r.area === "treino")!;
    input.done = [-25, -24].map((d) => ({ day: addDays(input.period.to, d), workoutId: "w" }));
    row.de = addDays(input.period.to, -3); row.previsto = 2; row.feito = 0; row.dias_com_registro = 0;
    expect(buildRoutine(input).squares[0]!.text).toBe("2 treinos, sem previsto");
    const weeks = buildTraining(input).weeks;
    expect(weeks[0]!.planned).toBe(false);
    expect(weeks[weeks.length - 1]!.planned).toBe(true);
  });
  it("o mesmo exame em dois pedidos aparece uma vez", () => {
    const input = analysisInput("90");
    input.pendingExams = ["Hemograma", "Ultrassom", "Hemograma"];
    expect(buildNext(input).pending.filter((p) => p.startsWith("Exame pedido"))).toEqual(["Exame pedido: Hemograma", "Exame pedido: Ultrassom"]);
  });
  it("página sem dado não existe e as linhas dela vão para a primeira", () => {
    const mod = (title: string, has: boolean) => ({ key: title, title, has });
    const out = planPages([{ title: "1", modules: [mod("a", false)] }, { title: "2", modules: [mod("b", false), mod("c", false)] }, { title: "3", modules: [mod("d", true), mod("e", false)] }]);
    expect(out.map((p) => [p.title, p.missing])).toEqual([["1", ["a", "b", "c"]], ["3", ["e"]]]);
  });
});
