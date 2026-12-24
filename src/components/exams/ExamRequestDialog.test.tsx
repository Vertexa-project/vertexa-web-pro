import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DocAccess } from "@/lib/api/clinicalDocs";
import type { ExamTemplateRow } from "@/lib/api/examTemplates";

const h = vi.hoisted(() => ({
  access: {} as import("@/lib/api/clinicalDocs").DocAccess,
  rows: [] as unknown[],
  past: vi.fn(), generate: vi.fn(), facts: vi.fn(), known: vi.fn(), issue: vi.fn(), saveLayout: vi.fn(async () => undefined), getDocument: vi.fn(), download: vi.fn(), clipboard: vi.fn(async (_t: string) => undefined),
}));
vi.mock("@/hooks/useFin", () => ({ useFinContext: () => ({ clinicId: "c1", isLoading: false, access: { isAdmin: false, roles: [], can: {} } }) }));
vi.mock("@/hooks/useClinicalDocs", () => ({ useDocContext: () => ({ clinicId: "c1", access: h.access, isLoading: false }), useDocMutations: () => ({ refresh: async () => undefined }) }));
vi.mock("@/hooks/useExamTemplates", () => ({ useExamTemplates: () => ({ data: h.rows, isLoading: false, isError: false, refetch: vi.fn() }), useSaveExamTemplate: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock("@/lib/api/examLabFavorites", () => ({ listLabFavorites: async () => [], toggleLabFavorite: async () => true }));
vi.mock("@/lib/api/examHistory", () => ({ listPastExams: h.past }));
vi.mock("@/lib/api/examPacks", () => ({ listExamPacks: async () => [], saveExamPack: vi.fn(), archiveExamPack: vi.fn() }));
vi.mock("@/lib/api/examRequest", () => ({ generateJustifications: h.generate, issueExamRequest: h.issue, knownCids: h.known, loadExamFacts: h.facts, saveExamLayout: h.saveLayout }));
vi.mock("@/lib/api/clinicalDocs", async (orig) => ({ ...(await orig<typeof import("@/lib/api/clinicalDocs")>()), getDocument: h.getDocument }));
vi.mock("@/lib/pdf/generateClinicalDocumentPdf", () => ({ downloadClinicalDocumentPdf: h.download }));

import { ExamRequestButton } from "./ExamRequestButton";

const A = (o: Partial<DocAccess>): DocAccess => ({ kind: "none", can_emit: false, can_list: false, can_content: false, can_resend: false, registry_missing: false, provider: "demo", provider_ready: true, is_demo: true, ...o });
const CLINICAL = A({ kind: "clinical", can_emit: true, can_list: true, can_content: true, can_resend: true });

const tpl = (id: string, title: string, over: Partial<ExamTemplateRow> = {}): ExamTemplateRow => ({
  id, origin: "plataforma", scope: "institutional", title, requests: `Solicito ${title}.`, evaluates: `Avalia ${title}.`, base_justification: `Base de ${title}.`,
  cids: [{ code: "Z13.6", label: "Rastreamento cardiovascular" }], orientations: ["Jejum de 8 horas."], version: 1, archived_at: null, owner_name: null, can_edit: false, used_count: 0, updated_at: "2026-12-01T10:00:00Z", ...over,
});

function open(props: { encounterId?: string | null } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter><ExamRequestButton patientId="p1" patientName="Paciente Fictício" {...props} /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: /Novo pedido de exames/ }));
}
const confirmCid = () => fireEvent.click(screen.getByRole("checkbox", { name: /Conferi o CID/ }));
const choose = (...names: string[]) => names.forEach((n) => fireEvent.click(screen.getByRole("checkbox", { name: n })));

beforeEach(() => {
  h.access = CLINICAL;
  h.rows = [tpl("t1", "MAPA de 24 horas"), tpl("t2", "Ecocardiograma"), tpl("t3", "Meu Holter", { origin: "pessoal" })];
  for (const f of [h.generate, h.issue, h.getDocument, h.download, h.clipboard]) f.mockReset();
  h.generate.mockImplementation(async (_p: string, ids: string[]) => ({
    mode: "demo", missing: ["idade"], encounter_date: "05/12/2026", facts: [{ label: "Impressão clínica", text: "Sobrepeso." }, { label: "Peso", text: "81,5 kg" }],
    items: ids.map((id) => ({ template_id: id, justification: `Justificativa de ${id} com Sobrepeso.`, mode: "demo", notes: id === "t2" ? ["Aviso do exame t2."] : [] })),
  }));
  h.issue.mockResolvedValue({ document_id: "d1", order_id: "o1", already: false });
  h.past.mockReset();
  h.past.mockResolvedValue({ orders: [], results: [] });
  h.known.mockImplementation(async (c: string[]) => c);
  h.getDocument.mockResolvedValue({ id: "d1", content: "1. MAPA de 24 horas\n..." });
  Object.assign(navigator, { clipboard: { writeText: h.clipboard } });
});

describe("botão «Novo pedido de exames»", () => {
  it("Recepção, Financeiro e Estoque não veem o botão", () => {
    for (const kind of ["front", "none"] as const) {
      h.access = A({ kind, can_list: true });
      const { container, unmount } = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ExamRequestButton patientId="p1" /></MemoryRouter></QueryClientProvider>);
      expect(container.querySelector("button")).toBeNull();
      unmount();
    }
  });
  it("sem registro profissional fica desabilitado e explica o motivo", () => {
    h.access = A({ kind: "clinical", can_list: true, can_content: true, registry_missing: true });
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ExamRequestButton patientId="p1" /></MemoryRouter></QueryClientProvider>);
    const b = screen.getByRole("button", { name: /Novo pedido de exames/ });
    expect(b).toBeDisabled();
    expect(b).toHaveAttribute("title", expect.stringMatching(/Cadastre seu conselho/));
  });
});

describe("pedido de exames pelos modelos", () => {
  it("escolhe vários modelos, a IA escreve cada justificativa, ela edita e emite; depois baixa o PDF e copia o texto", async () => {
    open({ encounterId: "e1" });
    expect(screen.getByRole("button", { name: /Escrever as justificativas/ })).toBeDisabled();
    choose("MAPA de 24 horas", "Ecocardiograma");
    expect(screen.getByText("2 exames escolhidos")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Escrever as justificativas/ }));
    expect(await screen.findAllByTestId("exam-block")).toHaveLength(2);
    expect(h.generate).toHaveBeenCalledWith("p1", ["t1", "t2"], "e1");
    expect(screen.getByText(/Modo demonstração/)).toBeInTheDocument();
    expect(screen.getByText(/atendimento de 05\/12\/2026/)).toBeInTheDocument();
    expect((screen.getByLabelText(/Dados usados/) as HTMLTextAreaElement).value).toContain("Peso: 81,5 kg");
    expect(screen.getByText("Aviso do exame t2.")).toBeInTheDocument();
    expect(screen.getByRole("note", { name: "Dados que faltam" }).textContent).toContain("Falta no prontuário: idade.");
    const first = screen.getAllByLabelText(/Justificativa clínica/)[0] as HTMLTextAreaElement;
    expect(first.value).toBe("Justificativa de t1 com Sobrepeso.");
    fireEvent.change(first, { target: { value: "Justificativa revisada pela médica." } });
    fireEvent.change(screen.getByLabelText("Prazo para trazer os exames (opcional)"), { target: { value: "2027-01-10" } });
    confirmCid();
    fireEvent.click(screen.getByRole("button", { name: "Emitir pedido" }));
    await waitFor(() => expect(h.issue).toHaveBeenCalledTimes(1));
    const arg = h.issue.mock.calls[0]![0];
    expect(arg).toMatchObject({ patientId: "p1", encounterId: "e1", dueOn: "2027-01-10" });
    expect(arg.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(arg.blocks).toHaveLength(2);
    expect(arg.blocks[0]).toEqual({ templateId: "t1", title: "MAPA de 24 horas", requests: "Solicito MAPA de 24 horas.", justification: "Justificativa revisada pela médica.", cids: [{ code: "Z13.6", label: "Rastreamento cardiovascular" }], orientations: ["Jejum de 8 horas."] });
    expect(arg.blocks[1].justification).toBe("Justificativa de t2 com Sobrepeso.");
    expect(await screen.findByText(/Pedido emitido com 2 exames/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Copiar texto/ }));
    await waitFor(() => expect(h.clipboard).toHaveBeenCalledWith("1. MAPA de 24 horas\n..."));
    expect(await screen.findByText("Texto copiado.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Baixar PDF" }));
    await waitFor(() => expect(h.download).toHaveBeenLastCalledWith(expect.anything(), "separate"));
    fireEvent.click(screen.getByRole("radio", { name: "Tudo junto" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Baixar PDF" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Baixar PDF" }));
    await waitFor(() => expect(h.download).toHaveBeenLastCalledWith(expect.anything(), "together"));
    expect(h.saveLayout).toHaveBeenLastCalledWith(expect.any(String), "together"); // vale depois em Documentos
  });

  it("uma busca só acha modelo, laboratorial e avulso sem trocar de aba", () => {
    open();
    const search = screen.getByLabelText("Buscar exame, modelo ou bloco");
    const results = () => within(screen.getByRole("region", { name: "Resultados da busca" }));
    fireEvent.change(search, { target: { value: "holter" } });
    fireEvent.click(results().getByRole("button", { name: /Meu Holter/ }));
    expect(results().queryByRole("button", { name: /Ecocardiograma/ })).toBeNull();
    fireEvent.change(search, { target: { value: "tgp" } });
    fireEvent.click(results().getByRole("button", { name: "TGP (ALT)" }));
    fireEvent.change(search, { target: { value: "Tomografia de tórax" } });
    fireEvent.click(results().getByRole("button", { name: /como exame avulso/ }));
    expect(screen.getByText("3 exames escolhidos")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Meu Holter" })).toBeChecked();
  });

  it("justificativa em branco barra a emissão e aponta o exame; nada é enviado", async () => {
    open();
    choose("MAPA de 24 horas");
    fireEvent.click(screen.getByRole("button", { name: /Escrever as justificativas/ }));
    await screen.findByTestId("exam-block");
    fireEvent.change(screen.getByLabelText(/Justificativa clínica/), { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "Emitir pedido" }));
    expect(await screen.findByText("Escreva a justificativa clínica deste exame.")).toBeInTheDocument();
    expect(h.issue).not.toHaveBeenCalled();
  });

  it("CID mal escrito barra a emissão", async () => {
    open();
    choose("MAPA de 24 horas");
    fireEvent.click(screen.getByRole("button", { name: /Escrever as justificativas/ }));
    const block = await screen.findByTestId("exam-block");
    fireEvent.click(within(block).getByText("CID-10 e orientações"));
    fireEvent.change(within(block).getByLabelText("CID-10, um por linha"), { target: { value: "sobrepeso" } });
    fireEvent.click(screen.getByRole("button", { name: "Emitir pedido" }));
    expect(await screen.findByText(/CID não reconhecido/)).toBeInTheDocument();
    expect(h.issue).not.toHaveBeenCalled();
  });

  it("tirar um exame do pedido; o último não pode ser tirado", async () => {
    open();
    choose("MAPA de 24 horas", "Ecocardiograma");
    fireEvent.click(screen.getByRole("button", { name: /Escrever as justificativas/ }));
    await screen.findAllByTestId("exam-block");
    fireEvent.click(screen.getByRole("button", { name: "Tirar do pedido: MAPA de 24 horas" }));
    expect(screen.getAllByTestId("exam-block")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Tirar do pedido/ })).toBeNull();
    confirmCid();
    fireEvent.click(screen.getByRole("button", { name: "Emitir pedido" }));
    await waitFor(() => expect(h.issue).toHaveBeenCalled());
    expect(h.issue.mock.calls[0]![0].blocks.map((b: { title: string }) => b.title)).toEqual(["Ecocardiograma"]);
  });

  it("se a IA falhar, parte da justificativa do modelo e avisa, sem travar", async () => {
    h.generate.mockRejectedValue(new Error("function_error"));
    open();
    choose("MAPA de 24 horas");
    fireEvent.click(screen.getByRole("button", { name: /Escrever as justificativas/ }));
    await screen.findByTestId("exam-block");
    expect(screen.getByText(/Não consegui escrever as justificativas agora/)).toBeInTheDocument();
    expect((screen.getByLabelText(/Justificativa clínica/) as HTMLTextAreaElement).value).toBe("Base de MAPA de 24 horas.");
  });

  it("erro do servidor ao emitir aparece e permite tentar de novo com a mesma chave", async () => {
    h.issue.mockRejectedValueOnce({ message: "REGISTRY_REQUIRED" });
    open();
    choose("MAPA de 24 horas");
    fireEvent.click(screen.getByRole("button", { name: /Escrever as justificativas/ }));
    await screen.findByTestId("exam-block");
    confirmCid();
    fireEvent.click(screen.getByRole("button", { name: "Emitir pedido" }));
    expect(await screen.findByText(/Cadastre seu conselho/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Emitir pedido" }));
    await waitFor(() => expect(h.issue).toHaveBeenCalledTimes(2));
    expect(h.issue.mock.calls[1]![0].requestId).toBe(h.issue.mock.calls[0]![0].requestId);
  });

  it("voltar leva à escolha dos modelos", async () => {
    open();
    choose("MAPA de 24 horas");
    fireEvent.click(screen.getByRole("button", { name: /Escrever as justificativas/ }));
    await screen.findByTestId("exam-block");
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(screen.getByRole("checkbox", { name: "MAPA de 24 horas" })).toBeChecked();
  });

  it("CID sugerido não entra sozinho; usado, vale para todos os exames (com ajuste por exame) e só emite depois de confirmar", async () => {
    h.generate.mockResolvedValue({ mode: "demo", encounter_date: null, facts: [], items: [], cid: { suggestions: [{ code: "E66.9", label: "Obesidade não especificada", source: "Obesidade" }], note: null } });
    open();
    choose("MAPA de 24 horas", "Ecocardiograma");
    fireEvent.click(screen.getByRole("button", { name: /Escrever as justificativas/ }));
    await screen.findAllByTestId("exam-block");
    expect((screen.getByLabelText(/CID do pedido \(vale/) as HTMLTextAreaElement).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Usar E66.9 no pedido" }));
    fireEvent.change(screen.getAllByLabelText("CID-10, um por linha")[1]!, { target: { value: "I10" } });
    fireEvent.click(screen.getByRole("button", { name: "Emitir pedido" }));
    expect(await screen.findByText("Confirme o CID antes de emitir.")).toBeInTheDocument();
    expect(h.issue).not.toHaveBeenCalled();
    confirmCid();
    fireEvent.click(screen.getByRole("button", { name: "Emitir pedido" }));
    await waitFor(() => expect(h.issue).toHaveBeenCalled());
    expect(h.issue.mock.calls[0]![0].blocks.map((b: { cids: Array<{ code: string }> }) => b.cids.map((c) => c.code))).toEqual([["E66.9"], ["I10"]]);
  });

  it("dados usados editados antes de escrever vão para a IA; escrever de novo não troca texto editado à mão sem confirmar", async () => {
    h.facts.mockResolvedValue({ mode: "demo", encounter_date: null, facts: [{ label: "Peso", text: "81 kg" }], items: [] });
    open();
    choose("MAPA de 24 horas");
    const det = screen.getByText("Ver e ajustar os dados que a IA vai usar").closest("details")!;
    det.open = true; fireEvent(det, new Event("toggle"));
    await waitFor(() => expect((screen.getByLabelText(/Dados usados/) as HTMLTextAreaElement).value).toBe("Peso: 81 kg"));
    fireEvent.change(screen.getByLabelText(/Dados usados/), { target: { value: "Peso: 90 kg" } });
    fireEvent.click(screen.getByRole("button", { name: /Escrever as justificativas/ }));
    await screen.findByTestId("exam-block");
    expect(h.generate).toHaveBeenLastCalledWith("p1", ["t1"], undefined, [], "Peso: 90 kg");
    const just = () => screen.getByLabelText(/Justificativa clínica/) as HTMLTextAreaElement;
    fireEvent.change(just(), { target: { value: "Texto escrito à mão pela médica." } });
    fireEvent.click(screen.getByRole("button", { name: "Escrever de novo" }));
    expect(screen.getByRole("alertdialog", { name: "Textos editados à mão" })).toBeInTheDocument();
    expect(h.generate).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Manter o meu texto" }));
    await waitFor(() => expect(h.generate).toHaveBeenCalledTimes(2));
    expect((await screen.findByLabelText(/Justificativa clínica/) as HTMLTextAreaElement).value).toBe("Texto escrito à mão pela médica.");
    fireEvent.click(screen.getByRole("button", { name: "Escrever de novo" }));
    fireEvent.click(screen.getByRole("button", { name: "Trocar pelo novo" }));
    await waitFor(() => expect(just().value).toBe("Justificativa de t1 com Sobrepeso."));
  });

  it("pedido anterior: repetir marca os mesmos exames e avisa a data, sem travar", async () => {
    const date = new Date(Date.now() - 5 * 86_400_000).toISOString();
    h.past.mockResolvedValue({ orders: [{ id: "o1", date, title: "x", received: [], blocks: [{ templateId: "t2", title: "Ecocardiograma", requests: "x" }] }], results: [] });
    open();
    fireEvent.click(await screen.findByText(/Pedidos anteriores \(1\)/));
    fireEvent.click(screen.getByRole("button", { name: /Repetir pedido de/, hidden: true }));
    expect(screen.getByRole("checkbox", { name: "Ecocardiograma" })).toBeChecked();
    expect(screen.getByRole("status", { name: "Pedidos há pouco" }).textContent).toMatch(/Ecocardiograma: pedido em \d{2}\/\d{2}\/\d{4}/);
    fireEvent.click(screen.getByRole("button", { name: /Escrever as justificativas/ }));
    expect(((await screen.findByLabelText(/Justificativa clínica/)) as HTMLTextAreaElement).value).toBe("Justificativa de t2 com Sobrepeso.");
  });
});
