import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const listAnalysisPhotos = vi.fn();
const downloadAnalysisReport = vi.fn();
vi.mock("@/lib/api/analysisReport", () => ({ listAnalysisPhotos: (...a: unknown[]) => listAnalysisPhotos(...a) }));
vi.mock("@/lib/pdf/analysis/generate", () => ({ downloadAnalysisReport: (...a: unknown[]) => downloadAnalysisReport(...a) }));
vi.mock("@/lib/pdf/photoUri", () => ({ resolvePhotoUri: async (path: string) => `data:image/png;base64,${path}` }));

import { AnalysisReportDialog } from "./AnalysisReportDialog";

const photo = (id: string, taken_at: string) => ({ id, taken_at, pose: "front", storage_path: id, photo_url: null, crop_x: null, crop_y: null, crop_zoom: null });

function open() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AnalysisReportDialog patientId="p1" />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Relatório de análise" }));
}

describe("AnalysisReportDialog", () => {
  beforeEach(() => {
    listAnalysisPhotos.mockReset().mockResolvedValue([photo("a", "2026-10-01"), photo("b", "2026-11-01"), photo("c", "2026-12-01")]);
    downloadAnalysisReport.mockReset().mockResolvedValue(undefined);
  });

  it("visual de 90 dias é o padrão e as marcas ajustadas vão para o PDF", async () => {
    open();
    expect(screen.getByRole("radio", { name: /Visual/ })).toBeChecked();
    fireEvent.change(await screen.findByLabelText(/Topo da cabeça, Frente, antes/), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("radio", { name: /Técnica/ }));
    fireEvent.click(screen.getByRole("button", { name: "Gerar PDF" }));
    await waitFor(() => expect(downloadAnalysisReport).toHaveBeenCalled());
    const req = downloadAnalysisReport.mock.calls[0]![0];
    expect(req).toMatchObject({ patientId: "p1", version: "tecnica", pairMode: "first", views: ["front", "side", "back"], marks: { a: { top: 0.2 } } });
    expect(req.period.days).toBe(90);
  });

  it("acesso negado mostra o aviso e permite tentar de novo", async () => {
    downloadAnalysisReport.mockRejectedValue({ code: "42501" });
    open();
    await screen.findByLabelText(/Pés, Frente, agora/);
    fireEvent.click(screen.getByRole("button", { name: "Gerar PDF" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Você não tem permissão");
    expect(screen.getByRole("button", { name: "Gerar PDF" })).toBeEnabled();
  });
});
