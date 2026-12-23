import { describe, expect, it } from "vitest";
import { buildWeightFacts } from "./weightBlocks";
import { buildPatientReportView } from "./patientReportView";
import type { ReportExportResponse } from "@/lib/api/report";

// Quadro #3180 (D235): o relatório completo e os PDFs de evolução e pontos usam a mesma série de peso
// (pesagens do app + peso das avaliações clínicas). Pela regra do guia, o peso inicial é a avaliação clínica do período.
describe("série de peso do relatório completo", () => {
  const rpc = {
    meta: { from: "2026-09-18", to: "2026-12-17", patient_id: "p1" },
    sections: {
      weight: [
        { measured_at: "2026-09-18", weight_kg: 70.9, source: "app" },
        { measured_at: "2026-12-17", weight_kg: 70.3, source: "app" },
      ],
      anthropometry: [{ assessed_at: "2026-10-11", method: "bioimpedancia", weight: 70.1, body_fat_pct: 30 }],
    },
  } as unknown as ReportExportResponse;

  it("inclui o peso da avaliação clínica e parte dela, como os outros PDFs", () => {
    const view = buildPatientReportView(rpc);
    expect(view.weightSeries.map((w) => w.source)).toEqual(["app", "assessment", "app"]);
    const facts = buildWeightFacts(view.weightSeries, null, null);
    expect(facts.start).toBe(70.1);
    expect(facts.current).toBe(70.3);
    expect(view.weightPoints).toHaveLength(2); // hábitos e contagem de pesagens seguem só o app
  });
});

describe("doses marcadas em Hábitos (D282)", () => {
  const rpc = (intakes: unknown[], areas: unknown[]) =>
    ({ meta: { from: "2026-12-17", to: "2026-12-23", patient_id: "p1" }, sections: { supplement_intakes: intakes, adherence: { areas } } }) as unknown as ReportExportResponse;
  const areas = [
    { area: "suplementos", previsto: 28, feito: 0 },
    { area: "remedios", previsto: 7, feito: 0 },
    { area: "treino", previsto: 5, feito: 1 },
  ];

  it("sem marcação no período mostra 0 de 35, somando só suplementos e remédios", () => {
    expect(buildPatientReportView(rpc([], areas)).intakes).toEqual({ taken: 0, possible: 35, days: 0 });
  });

  it("com marcação vale a contagem da RPC; sem nada previsto a linha não aparece", () => {
    expect(buildPatientReportView(rpc([{ day: "2026-12-20", taken: 2, total: 5, possible: 35 }], areas)).intakes).toEqual({ taken: 2, possible: 35, days: 1 });
    expect(buildPatientReportView(rpc([], [])).intakes).toBeNull();
  });
});
