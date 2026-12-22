import { describe, expect, it, vi } from "vitest";

import { confirmImport, defaultDeps } from "@/lib/api/docImportConfirm";
import { initConference, type DocReadResult } from "@/lib/domain/docImport";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

describe("treino ditado: confirmar sem arquivo (Quadro #3428)", () => {
  it("salva o plano e não registra documento", async () => {
    const base = { group: "d0", unit: null, required: false, uncertain: false, reason: null, options: null, source: "x", page: null, confidence: 1 };
    const result: DocReadResult = { kind: "treino", mode: "demo", groups: [{ id: "d0", title: "Treino A" }], fields: [{ ...base, key: "d0.e0.sets", label: "Leg press · séries", value: "3" }], notice: null, warnings: [], unrecognized: [], legible: true };
    const deps = { ...defaultDeps, saveWorkout: vi.fn(async () => undefined), registerDocument: vi.fn(async () => ({ id: "d" })), resolve: vi.fn(async () => ({ ok: true })) };
    const out = await confirmImport({ kind: "treino", patientId: "p", professionalId: null, canWrite: true, readId: "r", path: "", mime: null, size: null, result, state: initConference(result), today: "2026-12-22" }, undefined, deps);
    expect(out.documentId).toBeNull();
    expect(deps.saveWorkout).toHaveBeenCalledOnce();
    expect(deps.registerDocument).not.toHaveBeenCalled();
  });
});
