import { describe, expect, it } from "vitest";

import { periodRange } from "./patientHistory";
import { windowStart } from "./reportPeriod";

// Quadro #3428, D268: "últimos N dias" conta hoje em todo lugar que usa a janela.
describe("janela de N dias", () => {
  const now = new Date("2026-12-22T15:00:00-03:00");
  it("7 dias terminando em 22/12 começam em 16/12", () => {
    expect(windowStart(now, 7).toISOString().slice(0, 10)).toBe("2026-12-16");
  });
  it("histórico do paciente usa a mesma conta", () => {
    expect(periodRange({ period: "30d" }, now).from).toBe("2026-11-23");
    expect(periodRange({ period: "90d" }, now).from).toBe("2026-09-24");
  });
});
