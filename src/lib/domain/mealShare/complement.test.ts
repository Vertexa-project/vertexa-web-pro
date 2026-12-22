import { describe, expect, it } from "vitest";
import { splitMeals } from "./splitPlan";

describe("observação e complemento no PDF de celular (#3428 C07)", () => {
  it("observação vira aviso da refeição e o complemento vai para a rotina, sem horário", () => {
    const [a, c] = splitMeals([
      { id: "a", time: "12:00", name: "Almoço", items: ["Arroz 100 g"], calories: 128, notes: "Mastigar devagar" },
      { id: "c", time: null, name: "Complemento diário", items: ["Whey 30 g"], calories: 120, kind: "complemento" },
    ], []).refeicoes;
    expect(a).toMatchObject({ aviso: "Mastigar devagar", horario: "12:00" });
    expect(a.extra).toBeUndefined();
    expect(c).toMatchObject({ horario: "", extra: true });
  });
});
