import { describe, expect, it, vi } from "vitest";
import { readDietText } from "../../../supabase/functions/_shared/docread/dietText";
import { initConference } from "@/lib/domain/docImport";
import { textPlanForm } from "./TextDietSection";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

describe("texto livre no editor (#3428 C07)", () => {
  it("vira refeições editáveis; calorias ficam automáticas (a conta é da base)", () => {
    const r = readDietText("Almoço 12h: 100 g de arroz, 120 g de frango - 999 kcal");
    const f = textPlanForm(r, initConference(r), null);
    expect(f.title).toBe("Plano alimentar");
    expect(f.meals[0]).toMatchObject({ time: "12:00", name: "Almoço", calories: null });
    expect(f.meals[0].orig).toBeUndefined();
    expect(f.meals[0].items.split("\n").slice(0, 2)).toEqual(["Arroz — 100 g", "Frango — 120 g"]);
  });
});
