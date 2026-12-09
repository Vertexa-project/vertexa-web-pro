import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const tables: Record<string, { data: unknown[]; error: unknown }> = {};
  const calls: string[] = [];
  const builder = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "in", "order", "limit"]) q[k] = (...a: unknown[]) => { calls.push(`${table}.${k}(${a.map(String).join(",")})`); return q; };
    q.then = (r: (v: unknown) => unknown) => r(tables[table] ?? { data: [], error: null });
    return q;
  };
  return { tables, calls, builder };
});
vi.mock("@/lib/supabase", () => ({ supabase: { from: (t: string) => m.builder(t) } }));
vi.mock("@/lib/api/clinical", () => ({ listEncounters: vi.fn() }));
vi.mock("@/lib/api/clinicalDocs", () => ({ listDocuments: vi.fn() }));
vi.mock("@/lib/api/documents", () => ({ listPatientDocuments: vi.fn() }));
vi.mock("@/lib/api/assessments", () => ({ getBodyAssessments: vi.fn() }));
vi.mock("@/lib/api/timeline", () => ({ getPatientTimeline: vi.fn() }));
vi.mock("@/lib/api/patientImportExport", () => ({ getPatientImportOrigin: vi.fn() }));

import { getBodyAssessments } from "@/lib/api/assessments";
import { listEncounters } from "@/lib/api/clinical";
import { listDocuments } from "@/lib/api/clinicalDocs";
import { listPatientDocuments } from "@/lib/api/documents";
import { getPatientImportOrigin } from "@/lib/api/patientImportExport";
import { getPatientTimeline } from "@/lib/api/timeline";
import { getEncountersForPrint, getPatientHistory, SOURCE_LIMITS } from "./patientHistory";

const enc = { id: "e1", status: "finalizado", started_at: "2026-12-01T13:00:00Z", ended_at: null, finalized_at: null, professional_name: "Profissional Fictício", is_demo: false, agreements_sent_at: null, kind: "inicial", template_name: "Modelo", template_version: 1, reused: false };

beforeEach(() => {
  vi.clearAllMocks();
  m.calls.length = 0;
  for (const k of Object.keys(m.tables)) delete m.tables[k];
  vi.mocked(listEncounters).mockResolvedValue([enc] as never);
  vi.mocked(listDocuments).mockResolvedValue([]);
  vi.mocked(listPatientDocuments).mockResolvedValue([]);
  vi.mocked(getBodyAssessments).mockResolvedValue([]);
  vi.mocked(getPatientTimeline).mockResolvedValue([]);
  vi.mocked(getPatientImportOrigin).mockResolvedValue(null);
});

describe("getPatientHistory", () => {
  it("junta as fontes em ordem de data, sem duplicar pedido de exame que já tem documento", async () => {
    m.tables.clinical_addenda = { data: [{ id: "a1", encounter_id: "e1", text: "Ajuste", created_at: "2026-12-02T10:00:00Z", author: { profile: { full_name: "Dra. Teste" } } }], error: null };
    m.tables.exam_orders = { data: [
      { id: "o1", title: null, created_at: "2026-12-03T10:00:00Z", document_id: "d1", items: [] },
      { id: "o2", title: "Pedido sem documento", created_at: "2026-12-04T10:00:00Z", document_id: null, items: [{ name: "TSH", status: "pending", position: 0 }] },
    ], error: null };
    m.tables.weight_logs = { data: [{ id: "w1", patient_id: "p", weight_kg: 80, measured_at: "2026-12-05T10:00:00Z", source: "app", created_at: "2026-12-05T10:00:00Z" }], error: null };
    const r = await getPatientHistory("p1", "c1");
    expect(r.failed).toEqual([]);
    expect(r.items.map((i) => i.key)).toEqual(["wt-w1", "ord-o2", "add-a1", "enc-e1"]);
    expect(r.items.find((i) => i.key === "add-a1")).toMatchObject({ title: "Adendo ao atendimento de 01/12/2026", author: "Dra. Teste" });
    expect(listDocuments).toHaveBeenCalledWith("c1", { patientId: "p1" });
  });

  it("uma fonte que falha vira aviso e não derruba as outras; limite batido é sinalizado", async () => {
    vi.mocked(listDocuments).mockRejectedValue(new Error("sem acesso"));
    m.tables.weight_logs = { data: Array.from({ length: SOURCE_LIMITS.weights }, (_, i) => ({ id: `w${i}`, patient_id: "p", weight_kg: 80, measured_at: `2026-11-${String((i % 28) + 1).padStart(2, "0")}T10:00:00Z`, source: "web", created_at: "2026-11-01T00:00:00Z" })), error: null };
    const r = await getPatientHistory("p1", "c1");
    expect(r.failed).toEqual(["documentos clínicos"]);
    expect(r.truncated).toEqual(["pesos"]);
    expect(r.items.some((i) => i.key === "enc-e1")).toBe(true);
  });

  it("sem N+1: cada fonte é lida uma vez, em paralelo, e o histórico não depende de id de atendimento", async () => {
    await getPatientHistory("p1", "c1");
    expect(listEncounters).toHaveBeenCalledTimes(1);
    expect(listPatientDocuments).toHaveBeenCalledTimes(1);
    expect(m.calls.filter((c) => c.startsWith("clinical_addenda.select"))).toHaveLength(1);
    expect(m.calls.some((c) => c.includes(".in("))).toBe(false);
    expect(m.calls.find((c) => c.startsWith("weight_logs.limit"))).toContain(String(SOURCE_LIMITS.weights));
  });
});

describe("getEncountersForPrint", () => {
  it("3 leituras no total, seja qual for o número de atendimentos; junta registro e adendos por atendimento", async () => {
    m.tables.clinical_encounters = { data: [{ id: "e1", started_at: "2026-12-01T13:00:00Z", finalized_at: null, is_demo: false, template_snapshot: { sections: [] } }, { id: "e2", started_at: "2026-12-02T13:00:00Z", finalized_at: null, is_demo: true, template_snapshot: { sections: [] } }], error: null };
    m.tables.clinical_records = { data: [{ encounter_id: "e1", fields: { "a.b": { value: "x", sources: [], locked: false } } }], error: null };
    m.tables.clinical_addenda = { data: [{ id: "a1", encounter_id: "e2", text: "Ok", created_at: "2026-12-03T10:00:00Z", author: null }], error: null };
    const rows = await getEncountersForPrint(["e1", "e2"]);
    expect(m.calls.filter((c) => c.includes(".select("))).toHaveLength(3);
    expect(rows.find((r) => r.id === "e1")?.fields).toHaveProperty("a.b");
    expect(rows.find((r) => r.id === "e2")?.fields).toEqual({});
    expect(rows.find((r) => r.id === "e2")?.addenda).toHaveLength(1);
    expect(await getEncountersForPrint([])).toEqual([]);
  });
});
