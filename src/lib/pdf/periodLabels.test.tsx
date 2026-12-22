// Quadro #3428, D268: a variação do PDF é a do período; o rótulo diz isso e a data de partida.
import { describe, expect, it } from "vitest";
import { isValidElement, type ReactNode } from "react";

import type { ReportExportResponse } from "@/lib/api/report";
import { buildPatientReportModel } from "./patientReportModel";
import { PointsReportDoc, type PointsReportData } from "./PointsReport";
import { buildWeightFacts, WeightHero } from "./weightBlocks";

const points = [{ date: "2026-10-16", weight: 70.1, source: "app" }, { date: "2026-12-08", weight: 68, source: "app" }];
function texts(node: ReactNode): string[] {
  if (typeof node === "string") return [node];
  if (Array.isArray(node)) return node.flatMap(texts);
  if (!isValidElement(node)) return [];
  return Object.values(node.props as Record<string, unknown>).flatMap((v) => texts(v as ReactNode));
}

describe("rótulos da variação no período", () => {
  it("destaque do relatório completo e de evolução", () => {
    const el = WeightHero({ facts: buildWeightFacts(points, null), label: "", title: "", subtitle: "" });
    expect((el.props as { big: { caption: string } }).big.caption).toContain("No período, desde 16/10/2026");
  });
  it("indicador de peso do relatório completo", () => {
    const m = buildPatientReportModel({
      meta: { patient_id: "p", from: "2026-09-24", to: "2026-12-22", sections: ["weight"], record_count: 2, truncated: false, generated_at: "", exported_by: { profile_id: null, name: null } },
      patient: {},
      sections: { weight: points.map((p) => ({ measured_at: p.date, weight_kg: p.weight, source: "app" })) },
    } as unknown as ReportExportResponse);
    expect(m.sections.find((s) => s.key === "evolution")?.kpis?.[0].sub).toContain("no período, desde 70,1 kg em 16/10/2026");
  });
  it("relatório de pontos", () => {
    const data = { patientName: "T", goal: null, professionalName: null, professionalType: null, clinicName: "C", periodLabel: "24/09/2026 – 22/12/2026", emittedAt: "22/12/2026", vri: null, positiveFactors: [], riskFactors: [], startWeight: 72.5, currentWeight: 68, targetWeight: 65, weightPoints: points, motivationalMessage: "" } as unknown as PointsReportData;
    const all = texts(PointsReportDoc({ data })).join(" | ");
    expect(all).toContain("Peso no período");
    expect(all).toContain("No período, desde 16/10/2026: 70,1 kg");
    expect(all).not.toContain("Início 70,1");
  });
});
