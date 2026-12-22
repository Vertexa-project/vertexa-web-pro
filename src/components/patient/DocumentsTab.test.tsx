import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({ upload: vi.fn(async (i: unknown) => i), update: vi.fn(async () => undefined), exam: vi.fn(async () => undefined), extra: [] as unknown[] }));
vi.mock("@/lib/api/documents", () => ({
  ALLOWED_DOCUMENT_MIME: ["application/pdf"],
  MAX_DOCUMENT_SIZE_BYTES: 15 * 1024 * 1024,
  getDocumentSignedUrl: vi.fn(),
  listPatientDocuments: vi.fn(async () => [
    { id: "d1", patient_id: "p", uploaded_by_role: "professional", uploaded_by_professional_id: "pr", kind: "exam", title: "Relatório de progresso.pdf", file_path: "p/1.pdf", mime_type: "application/pdf", file_size_bytes: 10, uploaded_at: "2026-11-10T12:00:00Z", created_at: "2026-11-10T12:00:00Z", uploaded_by_name: "Dra. Ana" },
    ...api.extra,
  ]),
  uploadPatientDocument: api.upload,
  updatePatientDocumentKind: api.update,
  updatePatientDocumentExam: api.exam,
}));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { id: "pr" } }) }));
vi.mock("@/hooks/useBodyAssessments", () => ({ usePatientDocuments: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn(), isFetching: false }) }));
vi.mock("@/components/documents/ClinicalDocumentsPanel", () => ({ ClinicalDocumentsPanel: () => null }));

import { DocumentsTab } from "./DocumentsTab";

const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DocumentsTab patientId="p" /></QueryClientProvider>);

describe("DocumentsTab: tipo do documento", () => {
  it("relatório de progresso enviado NÃO vira Exame", async () => {
    const { container } = wrap();
    await screen.findByText("Exame sem nome"); // exame antigo: nunca o nome do arquivo
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["x"], "evolucao-ana-2026-11-12.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(api.upload).toHaveBeenCalled());
    expect(api.upload).toHaveBeenCalledWith(expect.objectContaining({ kind: "report", title: "evolucao-ana-2026-11-12.pdf" }));
  });
  it("cada documento enviado tem seletor para o profissional trocar o tipo", async () => {
    wrap();
    expect(await screen.findByRole("combobox", { name: /Tipo do documento Exame sem nome/ })).toBeInTheDocument();
  });
  it("celular (390 px): a coluna de botões do documento quebra linha e encolhe — não empurra 'Retirar do app' para fora da tela", async () => {
    wrap();
    await screen.findByRole("combobox", { name: /Tipo do documento Exame sem nome/ });
    const actions = screen.getAllByTestId("doc-actions")[0];
    expect(actions.className).toContain("flex-wrap");
    expect(actions.className).toContain("min-w-0");
    expect(actions.className).not.toContain("shrink-0"); // shrink-0 + flex-wrap fazia a coluna passar da borda (right=413 em 390 px)
    expect(screen.getAllByTestId("doc-row")[0].className).toContain("flex-wrap");
  });
  it("exame pede nome e data antes de subir; data futura não envia", async () => {
    api.upload.mockClear();
    const { container } = wrap();
    await screen.findByText("Exame sem nome");
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "hemograma-exame.pdf", { type: "application/pdf" })] } });
    const enviar = await screen.findByRole("button", { name: "Enviar exame" });
    expect(api.upload).not.toHaveBeenCalled();
    expect(enviar).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Nome do exame"), { target: { value: "Hemograma" } });
    fireEvent.change(screen.getByLabelText("Data do exame"), { target: { value: "2099-01-01" } });
    expect(enviar).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Data do exame"), { target: { value: "2026-01-05" } });
    fireEvent.click(enviar);
    await waitFor(() => expect(api.upload).toHaveBeenCalledWith(expect.objectContaining({ kind: "exam", title: "Hemograma", examName: "Hemograma", examDate: "2026-01-05" })));
  });
});

describe("DocumentsTab: nome e data de exame já anexado (Quadro #3428, D268)", () => {
  it("edita pela lista o exame sem nome", async () => {
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: "Informar nome e data" }));
    const salvar = screen.getByRole("button", { name: "Salvar" });
    expect(salvar).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Nome do exame"), { target: { value: "Hemograma" } });
    fireEvent.change(screen.getByLabelText("Data do exame"), { target: { value: "2026-01-05" } });
    fireEvent.click(salvar);
    await waitFor(() => expect(api.exam).toHaveBeenCalledWith("d1", { name: "Hemograma", date: "2026-01-05" }));
  });
  it("mudar o tipo para Exame pede nome e data antes de gravar", async () => {
    api.exam.mockClear();
    api.update.mockClear();
    api.extra = [{ id: "d2", patient_id: "p", uploaded_by_role: "professional", uploaded_by_professional_id: "pr", kind: "other", title: "anexo.pdf", file_path: "p/2.pdf", mime_type: "application/pdf", file_size_bytes: 10, uploaded_at: "2026-11-11T12:00:00Z", created_at: "2026-11-11T12:00:00Z" }];
    wrap();
    Element.prototype.scrollIntoView = vi.fn(); // o seletor (Radix) usa ao abrir; o jsdom não tem
    const tipo = await screen.findByRole("combobox", { name: /Tipo do documento anexo.pdf/ });
    fireEvent.keyDown(tipo, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "Exame" }));
    fireEvent.change(await screen.findByLabelText("Nome do exame"), { target: { value: "TSH" } });
    expect(api.update).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Data do exame"), { target: { value: "2026-02-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.exam).toHaveBeenCalledWith("d2", { name: "TSH", date: "2026-02-01", kind: "exam" }));
    api.extra = [];
  });
});
