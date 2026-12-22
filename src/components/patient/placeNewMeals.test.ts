import { describe, expect, it } from "vitest";

import { placeNewMeals } from "@/components/patient/NutritionPlanEditor";

const m = (name: string, time: string, id?: string) => ({ name, time, id });
const names = (l: { name: string }[]) => l.map((x) => x.name).join(",");

describe("placeNewMeals (Quadro #3428)", () => {
  it("almoço novo entra entre o café e o jantar", () => {
    expect(names(placeNewMeals([m("Café", "07:00", "a"), m("Jantar", "20:00", "b"), m("Almoço", "12:30")]))).toBe("Café,Almoço,Jantar");
  });
  it("sem horário fica no fim e as antigas não mudam de ordem", () => {
    expect(names(placeNewMeals([m("Jantar", "20:00", "b"), m("Café", "07:00", "a"), m("Extra", "")]))).toBe("Jantar,Café,Extra");
  });
  it("plano novo, sem refeição salva, mantém a ordem digitada", () => {
    expect(names(placeNewMeals([m("Jantar", "20:00"), m("Café", "07:00")]))).toBe("Jantar,Café");
  });
});
