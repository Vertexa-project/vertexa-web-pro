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
