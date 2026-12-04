import { describe, expect, it } from "vitest";

import { dayBR, mobilityProgressText, parseGoal, regionsText, sessionsText } from "./mobility";

describe("mobilidade: texto de progresso", () => {
  it("sem meta mostra 'Sem meta', nunca 0%", () => {
    expect(mobilityProgressText({ done: 0, goal: null })).toBe("Sem meta");
    expect(mobilityProgressText({ done: 4, goal: null })).toBe("Sem meta");
    expect(mobilityProgressText({ done: 0, goal: null })).not.toMatch(/%/);
  });
  it("com meta mostra realizado de meta", () => {
    expect(mobilityProgressText({ done: 1, goal: 3 })).toBe("1 de 3 sessões");
    expect(mobilityProgressText({ done: 0, goal: 1 })).toBe("0 de 1 sessão");
  });
  it("parseGoal aceita 1 a 14 inteiro e nada mais", () => {
    expect(parseGoal("3")).toBe(3);
    expect(parseGoal(" 14 ")).toBe(14);
    for (const bad of ["", "0", "15", "2.5", "-1", "abc"]) expect(parseGoal(bad)).toBeNull();
  });
  it("formata regiões, sessões e dia", () => {
    expect(regionsText(["quadril", "coluna_toracica"])).toBe("Quadril, Coluna torácica");
    expect(sessionsText(1)).toBe("1 sessão");
    expect(sessionsText(2)).toBe("2 sessões");
    expect(dayBR("2026-12-03")).toBe("03/12");
  });
});
