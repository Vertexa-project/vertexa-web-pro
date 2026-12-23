import { describe, expect, it } from "vitest";

import type { ReportExportResponse } from "@/lib/api/report";
import { buildPatientReportModel } from "./patientReportModel";

// Quadro #3428, D268: o exame aparece no PDF com o nome e a data do exame.
const rpc = {
  meta: { patient_id: "p", from: "2026-09-24", to: "2026-12-22", sections: ["documents"], record_count: 2, truncated: false, generated_at: "", exported_by: { profile_id: null, name: null } },
  patient: { full_name: "Teste" },
  sections: { documents: [
    { kind: "exam", title: "Hemograma de teste", exam_date: "2026-12-10", uploaded_at: "2026-12-22T18:00:00Z" },
    { kind: "contract", title: "contrato.pdf", uploaded_at: "2026-12-22T18:00:00Z" },
  ] },
} as unknown as ReportExportResponse;

describe("exames no relatório completo", () => {
  const model = buildPatientReportModel(rpc, new Date("2026-12-22T18:00:00Z"));
  it("seção Exames com nome e data do exame, sem os demais documentos", () => {
    const s = model.sections.find((x) => x.key === "documents");
    expect(s?.title).toBe("Exames");
    expect(s?.table?.rows).toEqual([{ date: "10/12/2026", title: "Hemograma de teste" }]);
  });
  it("linha do tempo usa a data do exame e ignora outros documentos", () => {
    expect(model.view.events.filter((e) => e.kind === "docs")).toEqual([{ date: "2026-12-10", label: "Exame", kind: "docs" }]);
  });
});
