import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  rows: [] as unknown[], files: [] as unknown[], loading: false,
  send: vi.fn(async (): Promise<{ id: string; created: boolean; appointment_id: string | null; appointment_starts_at: string | null }> => ({ id: "n", created: true, appointment_id: null, appointment_starts_at: null })), cancel: vi.fn(async () => undefined),
  openFile: vi.fn(async () => "https://signed.example/x"),
  ai: [] as unknown[], aiError: false, aiLoading: false as boolean, gen: vi.fn(async () => ({ mode: "demo" })),
}));
vi.mock("@/hooks/usePreConsulta", () => ({
  usePreConsultas: () => ({ data: h.rows, isLoading: h.loading, isError: false, refetch: vi.fn() }),
  usePreConsultaFiles: () => ({ data: h.files }),
  useSendPreConsulta: () => ({ mutateAsync: h.send, isPending: false }),
  useCancelPreConsulta: () => ({ mutateAsync: h.cancel, isPending: false }),
  useOpenPreConsultaFile: () => ({ mutateAsync: h.openFile, isPending: false }),
}));

vi.mock("@/hooks/useAiSummary", () => ({
  useAiSummaries: () => ({ data: h.ai, isLoading: h.aiLoading ?? false, isError: h.aiError }),
  useGenerateAiSummary: () => ({ mutateAsync: h.gen, isPending: false }),
}));

import { PreConsultaCard } from "./PreConsultaCard";
import { DEFAULT_QUESTIONS } from "@/lib/domain/preConsulta";

const row = (o: object) => ({ id: "r1", patient_id: "p", appointment_id: "a", appointment_starts_at: "2026-11-25T15:00:00Z", status: "enviada", source: "auto", questions: DEFAULT_QUESTIONS, answers: {}, sent_at: "2026-11-20T12:00:00Z", answered_at: null, canceled_at: null, ...o });

beforeEach(() => { h.ai = []; h.aiError = false; h.aiLoading = false; h.gen.mockClear(); h.rows = []; h.files = []; h.loading = false; h.send.mockClear(); h.cancel.mockClear(); h.openFile.mockClear(); });

describe("Cartão Pré-consulta na ficha (A1)", () => {
  it("sem pedido: explica e oferece Enviar pré-consulta", async () => {
    render(<PreConsultaCard patientId="p" />);
    expect(screen.getByText(/Nenhuma pré-consulta enviada/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Enviar pré-consulta/ }));
    await waitFor(() => expect(h.send).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Pré-consulta enviada ao app do paciente.")).toBeInTheDocument();
  });
  it("enviada: status com data, consulta, e botão vira Cancelar pedido", async () => {
    h.rows = [row({})];
    render(<PreConsultaCard patientId="p" />);
    expect(screen.getByText("Enviada em 20/11")).toBeInTheDocument();
    expect(screen.getByText("Consulta de 25/11")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Enviar pré-consulta/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Cancelar pedido/ }));
    await waitFor(() => expect(h.cancel).toHaveBeenCalledWith("r1"));
  });
  it("respondida e resumo salvo ainda carregando: não pisca o Modo demonstração (D217)", () => {
    h.aiLoading = true;
    h.rows = [row({ status: "respondida", answered_at: "2026-11-21T15:00:00Z", answers: { objetivo: "Emagrecer" } })];
    render(<PreConsultaCard patientId="p" />);
    expect(screen.getByTestId("pre-ai-loading")).toBeInTheDocument();
    expect(screen.queryByText("Modo demonstração")).toBeNull();
  });
  it("respondida: mostra respostas, exames, resumo com selo Modo demonstração", async () => {
    h.rows = [row({ status: "respondida", answered_at: "2026-11-21T15:00:00Z", answers: { objetivo: "Emagrecer", saude: "Gastrite" } })];
    h.files = [{ document_id: "d1", title: "Hemograma.pdf", exam_name: "Hemograma de rotina", file_path: "p/pre-consulta/x.pdf", mime_type: "application/pdf" }];
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(<PreConsultaCard patientId="p" />);
    expect(screen.getByText("Respondida em 21/11")).toBeInTheDocument();
    expect(screen.getByText("Modo demonstração")).toBeInTheDocument();
    expect(screen.getByText("Objetivo: Emagrecer")).toBeInTheDocument();
    expect(screen.getByText("Exames: 1 arquivo anexado")).toBeInTheDocument();
    expect(screen.getByText("Gastrite", { selector: "dd" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Hemograma de rotina/ }));
    await waitFor(() => expect(open).toHaveBeenCalledWith("https://signed.example/x", "_blank", "noopener,noreferrer"));
    open.mockRestore();
  });
  it("reenvio com pedido já existente avisa em vez de duplicar", async () => {
    h.rows = [row({ status: "respondida", answered_at: "2026-11-21T15:00:00Z" })];
    h.send.mockResolvedValueOnce({ id: "r1", created: false, appointment_id: "a", appointment_starts_at: null });
    render(<PreConsultaCard patientId="p" />);
    fireEvent.click(screen.getByRole("button", { name: /Enviar pré-consulta/ }));
    expect(await screen.findByText("Já existe uma pré-consulta para esta consulta.")).toBeInTheDocument();
  });

  describe("Resumo por IA (#2576)", () => {
    const saved = (o: object = {}) => ({
      id: "s1", kind: "pre_consulta", pre_consulta_id: "r1", mode: "demo", model: null, generated_at: "2026-12-09T17:30:00Z", generated_by_name: "Dra. Ana", stale: false,
      content: { bullets: [{ topic: "Objetivo", text: "Emagrecer 10 kg", date: null, sources: ["pre"] }, { topic: "Exame: Hemograma", text: "Trecho lido do arquivo: glicose 92", date: null, sources: ["ex1"] }], notes: ["O exame \"Foto\" é uma foto e não foi lido neste resumo."] },
      sources: [{ id: "pre", kind: "pre_consulta", label: "Respostas da pré-consulta", date: "21/11/2026" }, { id: "ex1", kind: "exame", label: "Hemograma.pdf", date: null }], ...o,
    });
    const answered = () => { h.rows = [row({ status: "respondida", answered_at: "2026-11-21T15:00:00Z", answers: { objetivo: "Emagrecer" } })]; };

    it("sem resumo guardado: mostra o resumo por regras e o botão Gerar resumo, que gera só no clique", async () => {
      answered();
      render(<PreConsultaCard patientId="p" />);
      expect(h.gen).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: /Gerar resumo/ }));
      await waitFor(() => expect(h.gen).toHaveBeenCalledWith({ kind: "pre_consulta", preConsultaId: "r1" }));
    });
    it("com resumo guardado: tópicos, fontes usadas, quem gerou, selo e Atualizar resumo", async () => {
      answered();
      h.ai = [saved()];
      render(<PreConsultaCard patientId="p" />);
      expect(screen.getByText("Emagrecer 10 kg")).toBeInTheDocument();
      expect(screen.getByText("Gerado por Dra. Ana em 09/12 às 14:30")).toBeInTheDocument();
      expect(screen.getByText("Fontes usadas: Respostas da pré-consulta · Hemograma.pdf")).toBeInTheDocument();
      expect(screen.getByText("Modo demonstração")).toBeInTheDocument();
      expect(screen.getByText(/não foi lido neste resumo/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Gerar resumo/ })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /Atualizar resumo/ }));
      await waitFor(() => expect(h.gen).toHaveBeenCalledTimes(1));
    });
    it("gerado pela IA mostra o selo certo; desatualizado avisa", () => {
      answered();
      h.ai = [saved({ mode: "openai", model: "gpt-4.1-mini", stale: true })];
      render(<PreConsultaCard patientId="p" />);
      expect(screen.getByText("Gerado por IA")).toBeInTheDocument();
      expect(screen.queryByText("Modo demonstração")).toBeNull();
      expect(screen.getByText(/Há informação nova desde que este resumo foi gerado/)).toBeInTheDocument();
    });
    it("resumo de outro pedido não aparece neste", () => {
      answered();
      h.ai = [saved({ pre_consulta_id: "outro" })];
      render(<PreConsultaCard patientId="p" />);
      expect(screen.queryByText("Emagrecer 10 kg")).toBeNull();
      expect(screen.getByRole("button", { name: /Gerar resumo/ })).toBeInTheDocument();
    });
    it("falha ao gerar: mensagem em português, sem termo técnico", async () => {
      answered();
      h.gen.mockRejectedValueOnce(new Error("function_error"));
      render(<PreConsultaCard patientId="p" />);
      fireEvent.click(screen.getByRole("button", { name: /Gerar resumo/ }));
      expect(await screen.findByText("Não foi possível gerar o resumo agora. Tente de novo.")).toBeInTheDocument();
    });
    it("sem acesso clínico (a leitura é recusada): sem botão de IA, o restante segue igual", () => {
      answered();
      h.aiError = true;
      render(<PreConsultaCard patientId="p" />);
      expect(screen.queryByRole("button", { name: /Gerar resumo/ })).toBeNull();
      expect(screen.getByText("Objetivo: Emagrecer")).toBeInTheDocument();
    });
    it("pré-consulta ainda não respondida: não oferece resumo", () => {
      h.rows = [row({})];
      render(<PreConsultaCard patientId="p" />);
      expect(screen.queryByRole("button", { name: /Gerar resumo/ })).toBeNull();
    });
  });
  it("respostas agrupadas por seção, com a especialidade escolhida; pula a área não escolhida", () => {
    const questions = [
      { id: "g1", label: "Qual é a sua profissão?", type: "short", section: "Identificação do paciente", area: "geral" },
      { id: "c1", label: "Sente dor ou desconforto no peito?", type: "long", section: "Cardiologia — A. Queixa principal e sintomas", area: "cardio" },
      { id: "n1", label: "Quantos litros de água costuma beber por dia?", type: "short", section: "Nutrição — E. Hidratação", area: "nutri" },
    ];
    h.rows = [row({ status: "respondida", answered_at: "2026-11-21T15:00:00Z", questions, area_escolhida: "cardio", answers: { g1: "Professora", c1: "Não sei", n1: "2 litros" } })];
    render(<PreConsultaCard patientId="p" />);
    expect(screen.getByText(/Especialidade escolhida pelo paciente:/)).toHaveTextContent("Cardiologia");
    expect(screen.getByRole("heading", { name: "Identificação do paciente" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Cardiologia — A. Queixa principal e sintomas" })).toBeInTheDocument();
    expect(screen.getByText("Não sei", { selector: "dd" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Nutrição/ })).toBeNull();
    expect(screen.queryByText("2 litros", { selector: "dd" })).toBeNull();
  });
});
