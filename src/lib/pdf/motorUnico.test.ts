// Aceite do C04 (Quadro #3428): mesmo paciente e período dá o mesmo peso, adesão e VRI nos PDFs e nas telas; um total de kcal só.
import { describe, expect, it } from "vitest";
import { buildPatientReportModel } from "./patientReportModel";
import { adherenceDetail, adherenceValue, type AdherenceAreaRow } from "@/lib/domain/adherenceAreas";
import { energyLabel, planEnergy } from "@/lib/domain/planEnergy";
import { buildReturnReportDraft, type ReturnReportSource } from "@/lib/domain/returnReport";
import { durationText } from "@/lib/domain/workoutHistory";
import type { ReportExportResponse } from "@/lib/api/report";

const areas: AdherenceAreaRow[] = [
  { area: "treino", previsto: 12, feito: 4, unidade: "treinos", dias_periodo: 14, dias_com_registro: 4, percentual: 33 },
  { area: "cardio", previsto: 6, feito: 0, unidade: "sessões", dias_periodo: 14, dias_com_registro: 0, percentual: null },
];
const meals = [{ name: "Café", calories: 500, items: ["x"] }, { name: "Almoço", calories: 835, items: ["y"] }, { name: "Jantar", calories: null, items: ["z"] }];
const rpc = {
  meta: { patient_id: "p", from: "2026-11-01", to: "2026-11-30", sections: [], record_count: 1, truncated: false, generated_at: "2026-12-01T00:00:00Z", exported_by: { profile_id: "x", name: "Dra." } },
  patient: { full_name: "Teste", current_weight: 83.5 },
  sections: {
    weight: [{ measured_at: "2026-11-02", weight_kg: 88, source: "assessment" }, { measured_at: "2026-11-27T12:00:00Z", weight_kg: 83.5, source: "app" }],
    anthropometry: [{ assessed_at: "2026-11-02", method: "bioimpedancia", weight: 88, body_fat_pct: 24 }],
    adherence: { score: 92, level: "alta", streak: 3, calculated_at: "2026-11-30T12:00:00Z", areas },
    workout_execution: [{ performed_on: "2026-11-03", workout_name: "A", total_duration_min: 50 }, { performed_on: "2026-11-05", workout_name: "B", total_duration_min: 600 }],
    nutrition_plan: { title: "P", meals },
  },
} as unknown as ReportExportResponse;

describe("motor único: relatório, retorno e telas", () => {
  const model = buildPatientReportModel(rpc, new Date("2026-12-01T12:00:00Z"));
  const sec = (k: string) => model.sections.find((s) => s.key === k)!;

  it("peso atual é o do banco; avaliação não conta como pesagem do app", () => {
    expect(sec("evolution").kpis![0]).toMatchObject({ label: "Peso", value: "83,5 kg" });
    expect(model.view.currentKg).toBe(83.5);
    expect(model.view.weightPoints).toHaveLength(1);
    expect(model.view.weightSeries).toHaveLength(2);
  });
  it("adesão por área sai igual à da tela e VRI com mesma unidade e data do cálculo", () => {
    expect(sec("adherence_areas").table!.rows).toEqual(areas.map((r) => ({ area: r.area === "treino" ? "Treino" : "Cardio", value: adherenceValue(r), detail: adherenceDetail(r) })));
    expect(sec("adherence_areas").table!.rows[1].value).toBe("não registrado");
    expect(sec("adherence").title).toBe("VRI");
    expect(sec("adherence").kpis![0].value).toBe("92 de 100");
    expect(sec("adherence").kpis![0].sub).toContain("calculado em 30/11/2026");
    expect(JSON.stringify(model.sections)).not.toContain("Adesão (VRI)");
  });
  it("sessão acima de 3 h fica fora da média e marcada", () => {
    expect(sec("workout_execution").kpis).toContainEqual({ label: "Duração média", value: "50 min" });
    expect(sec("workout_execution").table!.rows[0].dur).toBe("600 min · esquecida aberta");
    expect(durationText(181)).toBe("181 min · esquecida aberta");
    expect(durationText(180)).toBe("180 min");
  });
  it("um total de kcal só: retorno usa a mesma conta e o mesmo aviso do plano", () => {
    const label = energyLabel(planEnergy(meals));
    expect(label).toBe("≈ 1.335 kcal/dia · 2 de 3 refeições com calorias");
    const src = { patientName: "Teste", goal: null, weightKg: null, targetKg: null, heightCm: null, weights: [], exams: [], examDocs: [], facts: {}, periodFrom: null, workout: null, supplements: [], nutrition: { title: "P", meals: meals.map((m) => ({ ...m, time: null })) } } as unknown as ReturnReportSource;
    expect(buildReturnReportDraft(src, "2026-12-01").sections.find((s) => s.key === "alimentacao")!.text).toContain(`Total: ${label}`);
  });
});
