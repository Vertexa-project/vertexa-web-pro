import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

const origin = vi.hoisted(() => ({ value: null as null | { source_filename: string; imported_at: string } }));
const empty = async () => [];
vi.mock("@/lib/api/timeline", () => ({ getPatientTimeline: vi.fn(empty) }));
vi.mock("@/lib/api/patientImportExport", () => ({ getPatientImportOrigin: vi.fn(async () => origin.value) }));
vi.mock("@/lib/api/clinical", () => ({ listEncounters: vi.fn(empty) }));
vi.mock("@/lib/api/clinicalDocs", () => ({ listDocuments: vi.fn(empty) }));
vi.mock("@/lib/api/documents", () => ({ listPatientDocuments: vi.fn(empty) }));
vi.mock("@/lib/api/assessments", () => ({ getBodyAssessments: vi.fn(empty) }));
vi.mock("@/lib/supabase", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
  q.then = (r: (v: unknown) => unknown) => r({ data: [], error: null });
  return { supabase: { from: () => q } };
});
const { HistoryTab } = await import("./HistoryTab");

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <HistoryTab patientId="p1" patientName="Paciente Fictício" clinicId="c1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("HistoryTab — fontes reais do app (sem mock da API do histórico)", () => {
  it("paciente importado mostra 'Importado de <arquivo>' mesmo sem outras atividades", async () => {
    origin.value = { source_filename: "pacientes_teste.csv", imported_at: "2026-11-16T15:00:00Z" };
    show();
    expect(await screen.findByText("Importado de pacientes_teste.csv")).toBeInTheDocument();
    expect(screen.getByText(/Cadastro criado por importação de planilha/)).toBeInTheDocument();
    expect(screen.queryByText("Sem histórico ainda")).toBeNull();
  });
  it("paciente cadastrado à mão e sem nada: vazio, sem origem", async () => {
    origin.value = null;
    show();
    expect(await screen.findByText("Sem histórico ainda")).toBeInTheDocument();
    expect(screen.queryByText(/Importado de/)).toBeNull();
  });
});
