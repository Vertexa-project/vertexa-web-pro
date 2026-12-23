// Quadro #3428, D269: a conduta do fechamento entra em "O que ficou decidido" e o retorno parte do prazo do fechamento.
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ tables: {} as Record<string, unknown[]> }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: (table: string) => {
      let rows = (h.tables[table] ?? []) as Array<Record<string, unknown>>;
      let single = false;
      const q: Record<string, unknown> = {};
      const chain = () => q;
      Object.assign(q, {
        select: chain, order: chain, limit: chain, not: chain,
        eq: (k: string, v: unknown) => { rows = rows.filter((r) => !(k in r) || r[k] === v); return q; },
        in: (k: string, v: unknown[]) => { rows = rows.filter((r) => !(k in r) || v.includes(r[k])); return q; },
        maybeSingle: () => { single = true; return q; },
        then: (ok: (x: unknown) => unknown) => Promise.resolve({ data: single ? rows[0] ?? null : rows, error: null }).then(ok),
      });
      return q;
    },
  },
}));
vi.mock("@/lib/api/weight", () => ({ getWeightSeries: async () => [] }));
vi.mock("@/lib/api/plans", () => ({ getWorkoutPlan: async () => null, getNutritionPlan: async () => null }));
vi.mock("@/lib/api/supplements", () => ({ listPatientSupplements: async () => [] }));

import { buildReturnReportDraft } from "@/lib/domain/returnReport";
import { fetchReturnReportSource } from "./returnReport";

h.tables = {
  clinical_encounters: [{ id: "e1", finalized_at: "2026-12-22T15:00:00Z", template_snapshot: { sections: [] }, final_fields: {}, return_in_days: 30, return_on: "2027-01-21" }],
  clinical_encounter_items: [
    { kind: "diagnostico", text: "Obesidade", patient_visible: false, position: 1 },
    { kind: "hipotese", text: "Hipótese oculta", patient_visible: false, position: 1 },
    { kind: "hipotese", text: "Hipótese visível", patient_visible: true, position: 2 },
    { kind: "conduta", text: "Ajustar o plano", patient_visible: false, position: 1 },
  ],
};

describe("relatório de retorno a partir do fechamento", () => {
  it("leva a conduta e a hipótese visível; diagnóstico e hipótese oculta ficam fora", async () => {
    const src = await fetchReturnReportSource({ patientId: "p1", patientName: "T", encounterId: "e1", periodFrom: null });
    const s = buildReturnReportDraft(src, "2026-12-22").sections.find((x) => x.key === "condutas")!;
    expect(s.items).toContain("Ajustar o plano");
    expect(s.text).toContain("Hipótese visível");
    const all = JSON.stringify(s);
    expect(all).not.toContain("Obesidade");
    expect(all).not.toContain("Hipótese oculta");
    expect(src.closingReturn).toEqual({ encounterId: "e1", dueOn: "2027-01-21" });
  });
});
