import { describe, expect, it } from "vitest";

import { cardioSub, cardioText, coverageText, dayAria, mobilityText, parseIntIn, strengthSourceNote, strengthSub, strengthText, weekLabel, type TrainingDay } from "./trainingWeek";

const day = (o: Partial<TrainingDay>): TrainingDay => ({ date: "2026-12-02", dow: 3, state: "realizado", planned: 1, planned_names: ["Treino B"], strength_done: 1, cardio_min: 0, mobility_done: 0, rest: false, is_today: false, is_future: false, ...o });

describe("trainingWeek (texto)", () => {
  it("sem meta mostra 'Sem meta' (nunca 0%) nos três blocos", () => {
    expect(strengthText({ done: 0, goal: null })).toBe("Sem meta");
    expect(cardioText({ minutes: 0, goal: null })).toBe("Sem meta");
    expect(mobilityText({ done: 0, goal: null })).toBe("Sem meta");
  });
  it("com meta: 5 de 4 sessões e 65 de 90 min, sem misturar minutos com sessões", () => {
    expect(strengthText({ done: 5, goal: 4 })).toBe("5 de 4 sessões");
    expect(cardioText({ minutes: 65, goal: 90 })).toBe("65 de 90 min");
    expect(mobilityText({ done: 1, goal: 1 })).toBe("1 de 1 sessão");
  });
  it("extras e treino começado aparecem à parte", () => {
    expect(strengthSub({ done: 5, goal: 4, goal_source: "definida", pct: 100, extra: 1, partial: 1 })).toBe("5 sessões concluídas · 1 a mais que a meta · 1 treino começado sem concluir");
    expect(cardioSub({ minutes: 65, sessions: 2, goal: 60, pct: 100, extra_minutes: 5 })).toBe("65 min em 2 sessões · 5 min a mais que a meta");
  });
  it("explica quando a meta de força veio do plano", () => {
    expect(strengthSourceNote({ done: 1, goal: 3, goal_source: "plano", pct: 33, extra: 0, partial: 0 })).toMatch(/plano de treino ativo: 3 dias previstos/);
    expect(strengthSourceNote({ done: 1, goal: 3, goal_source: "definida", pct: 33, extra: 0, partial: 0 })).toBeNull();
  });
  it("cobertura: não aplicável quando não há dia previsto", () => {
    expect(coverageText({ valid: 0, opportunities: 0, pct: null })).toMatch(/ainda não há dia com treino previsto/);
    expect(coverageText({ valid: 2, opportunities: 3, pct: 67 })).toBe("Registros: 2 de 3 dias previstos com registro (67%).");
  });
  it("rótulos da semana e do dia", () => {
    expect(weekLabel({ week_start: "2026-11-30", week_end: "2026-12-06", is_current: true })).toBe("Esta semana · 30/11 a 06/12");
    expect(dayAria(day({ cardio_min: 30 }))).toBe("Qua 02/12: Feito, 1 sessão de força, 30 min de cardio. Previsto: Treino B");
  });
  it("meta digitada: só inteiro no intervalo", () => {
    expect(parseIntIn("4", 1, 14)).toBe(4);
    expect(parseIntIn("", 1, 14)).toBeNull();
    expect(parseIntIn("15", 1, 14)).toBeNull();
    expect(parseIntIn("2.5", 1, 14)).toBeNull();
    expect(parseIntIn("9", 10, 1500)).toBeNull();
  });
});
