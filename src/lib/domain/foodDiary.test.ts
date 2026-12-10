import { describe, expect, it } from "vitest";

import { dayKey, dayLabel, dayStatus, periodRange, statusMessage } from "./foodDiary";

describe("diário alimentar — regras puras", () => {
  it("período de 7 dias inclui hoje e os 6 anteriores (dia local)", () => {
    expect(periodRange(7, new Date(2026, 11, 10, 23, 30))).toEqual({ from: "2026-12-04", to: "2026-12-10" });
    expect(periodRange(30, new Date(2026, 11, 10))).toEqual({ from: "2026-11-11", to: "2026-12-10" });
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
  it("rótulo do dia sai em pt-BR sem mexer no fuso", () => {
    expect(dayLabel("2026-12-09")).toMatch(/^Quarta.*9 de dezembro/);
  });
  it("status contra a meta: ±10% é dentro; sem meta não cobra", () => {
    expect(dayStatus(1850, 2000)).toBe("dentro");
    expect(dayStatus(2150, 2000)).toBe("dentro");
    expect(dayStatus(1700, 2000)).toBe("abaixo");
    expect(dayStatus(2300, 2000)).toBe("acima");
    expect(dayStatus(1000, null)).toBe("sem_meta");
    expect(dayStatus(1000, 0)).toBe("sem_meta");
  });
  it("mensagem sem tom de cobrança e com milhar em pt-BR", () => {
    expect(statusMessage(2300, 2000)).toBe("300 kcal acima da meta de 2.000 kcal.");
    expect(statusMessage(1700, 2000)).toBe("300 kcal abaixo da meta de 2.000 kcal.");
    expect(statusMessage(2000, 2000)).toBe("Dentro da meta de 2.000 kcal.");
    expect(statusMessage(500, null)).toBe("Sem meta de calorias definida no plano.");
  });
});

describe("dayLabel maiúsculas (Quadro #2575, D190)", () => {
  it("só a primeira letra fica maiúscula", () => {
    expect(dayLabel("2026-12-10")).toBe("Quinta-feira, 10 de dezembro");
  });
});
