// Fontes do plano (#3428 C15): prescrição vigente, hipóteses ocultas e leitura de exame. Dados sintéticos.
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { examReadings, prescriptionsOf, splitClosing } from "./carePlan";

const med = (name: string, over: Record<string, unknown> = {}) => ({
  id: name, name, kind: "medication" as const, status: "active" as const, current: { dose: 2.5, unit: "mg", route: null, frequency: "1x por semana", valid_from: null, valid_to: null }, ...over,
});

describe("prescrições do plano", () => {
  it("só o que está ativo e vigente, com a dose do cadastro; o nome repetido na lista simples não duplica", () => {
    const out = prescriptionsOf(
      [
        { name: "Creatina", dose: "5 g", time_label: "Manhã", kind: "supplement" },
        { name: "Velho", dose: "1 g", time_label: null, kind: "supplement", ends_on: "2026-01-01" },
        { name: "remédio a", dose: "99 mg", time_label: null, kind: "medication" },
      ] as never,
      { items: [med("Remédio A"), med("Suspenso", { status: "suspended" }), med("Sem receita", { current: null })] as never },
      "2026-12-24",
    );
    expect(out.map((p) => p.text)).toEqual(["Creatina: 5 g · Manhã", "Remédio A: 2,5 mg · 1x por semana"]);
  });
});

describe("o que o paciente não pode ver", () => {
  it("vale a marca mais nova de cada hipótese e os campos de hipótese do prontuário", () => {
    const item = (text: string, patient_visible: boolean, created_at: string) => ({ kind: "hipotese", text, patient_visible, created_at });
    const r = splitClosing(
      [item("Anemia", true, "2026-01-01"), item("anemia", false, "2026-02-01"), item("SOP", false, "2026-01-01"), item("Sop", true, "2026-02-01")],
      [{ final_fields: { "avaliacao.impressao": { value: "Texto reservado" }, "plano.conduta": { value: "Caminhar" } } }],
    );
    expect(r.hidden).toEqual(["anemia", "Texto reservado"]);
  });
});

describe("leitura automática de exame", () => {
  it("liga pelo nome do arquivo e usa o resumo mais novo que o leu", () => {
    const row = (text: string) => ({ sources: [{ id: "ex1", kind: "exame", label: "Hemograma" }], content: { bullets: [{ text, sources: ["ex1"] }, { text: "outro", sources: ["ficha"] }] } });
    expect(examReadings([row("novo"), row("velho")] as never, [{ id: "d1", title: "hemograma" }, { id: "d2", title: "ECG" }])).toEqual([{ docId: "d1", lines: ["novo"] }]);
  });
});
