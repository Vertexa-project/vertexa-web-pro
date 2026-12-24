import { describe, expect, it, vi } from "vitest";
import { readDietText } from "../../../supabase/functions/_shared/docread/dietText";
import { conferenceStatus, initConference, setFieldValue } from "@/lib/domain/docImport";
import { textPlanForm } from "./TextDietSection";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

describe("texto livre no editor (#3428 C07)", () => {
  it("vira refeições editáveis; calorias ficam automáticas (a conta é da base)", () => {
    const r = readDietText("Almoço 12h: 100 g de arroz, 120 g de frango - 999 kcal");
    const f = textPlanForm(r, initConference(r), null);
    expect(f.title).toBe("Plano alimentar");
    expect(f.meals[0]).toMatchObject({ time: "12:00", name: "Almoço", calories: null });
    expect(f.meals[0].orig).toBeUndefined();
    // achado no ar: a pessoa escreve "7h" e revisa no editor; nada de conferir refeição por refeição
    const typed = { ...initConference(r), typed: true };
    expect(conferenceStatus("dieta", r, typed, "2026-12-23").canConfirm).toBe(true);
    expect(conferenceStatus("dieta", r, initConference(r), "2026-12-23").canConfirm).toBe(false);
    for (const [wrote, time] of [["7h", "07:00"], ["7h30", "07:30"], ["19:15", "19:15"], ["8 horas", "08:00"]]) {
      const st = setFieldValue(r, typed, "m0.time", wrote);
      expect(conferenceStatus("dieta", r, st, "2026-12-23").canConfirm).toBe(true);
      expect(textPlanForm(r, st, null).meals[0].time).toBe(time);
    }
    for (const bad of ["25h", "7h75", "cedo"]) expect(conferenceStatus("dieta", r, setFieldValue(r, typed, "m0.time", bad), "2026-12-23").invalid).toEqual(["m0.time"]);
    expect(f.meals[0].items.split("\n").slice(0, 2)).toEqual(["Arroz — 100 g", "Frango — 120 g"]);
  });
});
