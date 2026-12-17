import { describe, expect, it } from "vitest";

import { buildReport, type PlanRow } from "./blockedReport";

const rows: PlanRow[] = [
  { id: "p1", patient_id: "x1", title: "A", status: "active", created_at: "2026-12-01", meals: [{ id: "m1", name: "Café", time: "07:00", calories: 300, items: ["Opção 1", "2 ovos", "Opção 2", "Iogurte"] }, { id: "m2", name: "Almoço", time: null, calories: null, items: ["Arroz"] }] },
  { id: "p1b", patient_id: "x1", title: "A antigo", status: "archived", created_at: "2026-11-01", meals: [{ id: "m5", name: "Café", time: null, calories: null, items: ["Opção 1", "Pão", "Opção 2", "Ovo"] }] },
  { id: "p2", patient_id: "x2", title: "B", status: "active", created_at: "2026-12-02", meals: [{ id: "m3", name: "Café", time: null, calories: null, items: ["2 ovos"] }] },
  { id: "p3", patient_id: "x3", title: "C", status: "active", created_at: "2026-12-02", meals: [{ id: "m4", name: "Ceia", time: null, calories: null, items: [] }] },
];

describe("relatório da migração das dietas bloqueadas", () => {
  it("simulação: conta bloqueadas, convertíveis e a revisar, sem tocar nos dados", () => {
    const before = JSON.stringify(rows);
    const r = buildReport(rows, "teste", false);
    expect(JSON.stringify(rows)).toBe(before);
    expect(r.modo).toBe("simulacao");
    expect(r.totais).toEqual({ planos: 4, bloqueados: 3, convertiveis: 2, revisar: 1, refeicoes_a_alterar: 2 });
    expect(r.planos.find((p) => p.plan_id === "p1")?.refeicoes_alteradas[0].after.options).toEqual([{ items: ["Iogurte"], calories: null }]);
    expect(r.planos.find((p) => p.plan_id === "p3")?.resultado).toBe("revisar");
  });
  it("--so-ativo ignora planos antigos do mesmo paciente e o relatório não leva nome de paciente", () => {
    const r = buildReport(rows, "teste", true);
    expect(r.planos.map((p) => p.plan_id)).toEqual(["p1", "p2", "p3"]);
    expect(JSON.stringify(r)).not.toMatch(/full_name|nome_paciente/);
  });
});
