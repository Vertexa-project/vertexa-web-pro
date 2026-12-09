// #2576: o "Resumo para o retorno" aparece no início de um atendimento de RETORNO em andamento (e só nele).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const h = vi.hoisted(() => ({ enc: {} as Record<string, unknown> }));
const none = { data: undefined, isLoading: false, isError: false };
vi.mock("@/hooks/useClinical", () => ({
  clinicalKeys: { record: () => ["r"] },
  useEncounter: () => ({ data: h.enc, isLoading: false, isError: false, refetch: vi.fn() }),
  useRecord: () => ({ ...none, data: { fields: {}, ai_warning: null } }),
  useSegments: () => ({ ...none, data: [] }), useChunks: () => ({ ...none, data: [] }), usePeople: () => none,
}));
vi.mock("@/hooks/useClinic", () => ({ useClinic: () => none }));
vi.mock("@/hooks/usePatients", () => ({ usePatient: () => ({ data: { profile: { full_name: "Mariana Teste" } } }) }));
vi.mock("@/hooks/useEncounterRecording", () => ({ useEncounterRecording: () => ({ structuring: false, working: null, reprocess: vi.fn() }) }));
vi.mock("@/components/clinical/ConsentCard", () => ({ ConsentCard: () => <div>CONSENTIMENTO</div> }));
vi.mock("@/components/clinical/FinalizedActions", () => ({ FinalizedActions: () => null }));
vi.mock("@/components/clinical/RecordEditor", () => ({ RecordEditor: () => null }));
vi.mock("@/components/clinical/RecorderPanel", () => ({ RecorderPanel: () => null }));
vi.mock("@/components/clinical/TranscriptPanel", () => ({ TranscriptPanel: () => null }));
vi.mock("@/components/documents/ClinicalDocumentsPanel", () => ({ ClinicalDocumentsPanel: () => null }));
vi.mock("@/components/patient/ReturnReportCard", () => ({ ReturnReportCard: ({ patientId, encounterId }: { patientId: string; encounterId: string | null }) => <div>RELATORIO-RETORNO {patientId} {encounterId}</div> }));
vi.mock("@/components/patient/ReturnSummaryCard", () => ({ ReturnSummaryCard: ({ patientId, compact }: { patientId: string; compact?: boolean }) => <div>RESUMO-RETORNO {patientId} {compact ? "compacto" : ""}</div> }));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EncounterPage } from "./EncounterPage";

const base = { id: "e1", clinic_id: "c", patient_id: "p1", status: "rascunho", started_at: "2026-12-09T13:00:00Z", consent_given_at: null, is_demo: false, template_snapshot: { sections: [] }, kind: "retorno" };
const view = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={["/pacientes/p1/atendimentos/e1"]}>
      <Routes><Route path="/pacientes/:id/atendimentos/:encounterId" element={<EncounterPage />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => { h.enc = { ...base }; });

describe("Atendimento: resumo para o retorno (#2576)", () => {
  it("retorno em andamento mostra o resumo no início, antes do consentimento", () => {
    view();
    expect(screen.getByText(/RESUMO-RETORNO p1 compacto/)).toBeInTheDocument();
    expect(screen.getByText("Retorno")).toBeInTheDocument();
  });
  it("primeira consulta não mostra", () => {
    h.enc = { ...base, kind: "inicial" };
    view();
    expect(screen.queryByText(/RESUMO-RETORNO/)).toBeNull();
  });
  it("retorno já finalizado não mostra no atendimento", () => {
    h.enc = { ...base, status: "finalizado" };
    view();
    expect(screen.queryByText(/RESUMO-RETORNO/)).toBeNull();
  });
  it("atendimento finalizado oferece o relatório de retorno, já ligado a ele; em andamento não (#2660 E5)", () => {
    h.enc = { ...base, status: "finalizado" };
    view();
    expect(screen.getByText("RELATORIO-RETORNO p1 e1")).toBeInTheDocument();
  });
  it("atendimento em andamento ainda não oferece o relatório", () => {
    view();
    expect(screen.queryByText(/RELATORIO-RETORNO/)).toBeNull();
  });
});
