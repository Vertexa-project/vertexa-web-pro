// Quadro #3428, D269: ao finalizar sem retorno e sem exames, avisar de tudo o que falta de uma vez, sem ir ao servidor.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ finalize: vi.fn(), closing: {} as Record<string, unknown>, exams: [] as unknown[] }));
const none = { data: undefined, isLoading: false, isError: false };
vi.mock("@/hooks/useClinical", () => ({
  clinicalKeys: { record: () => ["r"] },
  useEncounter: () => ({ data: { id: "e1", clinic_id: "c", patient_id: "p1", status: "rascunho", started_at: "2026-12-22T13:00:00Z", consent_given_at: null, is_demo: false, template_snapshot: { sections: [] }, kind: "inicial" }, isLoading: false, isError: false, refetch: vi.fn() }),
  useRecord: () => ({ ...none, data: { fields: {}, ai_warning: null } }),
  useSegments: () => ({ ...none, data: [] }), useChunks: () => ({ ...none, data: [] }), usePeople: () => none,
}));
vi.mock("@/hooks/useClinic", () => ({ useClinic: () => none }));
vi.mock("@/hooks/useClinicFeatures", () => ({ useClinicFeature: () => true }));
vi.mock("@/hooks/useClosing", () => ({ useClosing: () => ({ data: h.closing, update: vi.fn(), flush: vi.fn(), state: "idle", error: null, isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/usePatients", () => ({ usePatient: () => ({ data: { profile: { full_name: "Paciente Teste" } } }) }));
vi.mock("@/hooks/useEncounterRecording", () => ({ useEncounterRecording: () => ({ structuring: false, working: null, reprocess: vi.fn() }) }));
vi.mock("@/lib/api/closing", () => ({ listEncounterExams: () => Promise.resolve(h.exams) }));
vi.mock("@/lib/api/clinical", async (orig) => ({ ...(await orig<typeof import("@/lib/api/clinical")>()), finalizeEncounter: h.finalize }));
vi.mock("@/components/exams/ExamRequestButton", () => ({ ExamRequestButton: () => null }));
vi.mock("@/components/clinical/ConsentCard", () => ({ ConsentCard: () => null }));
vi.mock("@/components/clinical/RecordEditor", () => ({ RecordEditor: () => null }));
vi.mock("@/components/clinical/TranscriptPanel", () => ({ TranscriptPanel: () => null }));
vi.mock("@/components/documents/ClinicalDocumentsPanel", () => ({ ClinicalDocumentsPanel: () => null }));

import { EMPTY_CLOSING } from "@/lib/domain/closing";
import { EncounterPage } from "./EncounterPage";

const view = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={["/pacientes/p1/atendimentos/e1"]}>
      <Routes><Route path="/pacientes/:id/atendimentos/:encounterId" element={<EncounterPage />} /></Routes>
    </MemoryRouter>
  </QueryClientProvider>,
);
const finalizar = () => fireEvent.click(screen.getByRole("button", { name: "Finalizar atendimento" }));

beforeEach(() => { h.finalize.mockReset().mockResolvedValue(undefined); h.closing = { ...EMPTY_CLOSING }; h.exams = []; });

describe("finalizar com o fechamento incompleto", () => {
  it("lista retorno e exames juntos, sem abrir a confirmação nem chamar o servidor", async () => {
    view();
    await screen.findByLabelText("Nenhum exame");
    finalizar();
    const avisos = await screen.findAllByRole("alert");
    const texto = avisos.map((x) => x.textContent).join(" ");
    expect(texto).toContain("prazo de retorno");
    expect(texto).toContain("pedido de exames");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(h.finalize).not.toHaveBeenCalled();
    expect(screen.getByTestId("closing-exams-missing")).toBeInTheDocument();
    expect(screen.getByTestId("closing-return-missing")).toBeInTheDocument();
  });
  it("com retorno e exames resolvidos, pede a confirmação e finaliza", async () => {
    h.closing = { ...EMPTY_CLOSING, noExams: true, returnDays: 30 };
    view();
    await screen.findByLabelText("Nenhum exame");
    finalizar();
    fireEvent.click(await screen.findByRole("button", { name: "Finalizar" }));
    await waitFor(() => expect(h.finalize).toHaveBeenCalledWith("e1"));
  });
  it("pedido de exames emitido conta como resolvido: só falta o retorno", async () => {
    h.exams = [{ id: "d", title: "Pedido", items: ["Hemograma"] }];
    view();
    await screen.findByText("Hemograma");
    finalizar();
    const texto = (await screen.findAllByRole("alert")).map((x) => x.textContent).join(" ");
    expect(texto).toContain("prazo de retorno");
    expect(texto).not.toContain("pedido de exames");
  });
});
