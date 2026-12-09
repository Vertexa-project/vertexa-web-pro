import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  ai: [] as unknown[], aiError: false, aiLoading: false, last: "2026-11-10T14:00:00Z" as string | null, lastLoading: false,
  gen: vi.fn(async (_v: unknown) => ({ mode: "demo" })),
}));
vi.mock("@/hooks/useAiSummary", () => ({
  useAiSummaries: () => ({ data: h.ai, isLoading: h.aiLoading, isError: h.aiError }),
  useGenerateAiSummary: () => ({ mutateAsync: h.gen, isPending: false }),
  useLastFinalizedConsult: () => ({ data: h.last, isLoading: h.lastLoading }),
}));

import { ReturnSummaryCard } from "./ReturnSummaryCard";

const saved = (o: object = {}) => ({
  id: "s1", kind: "retorno", pre_consulta_id: null, mode: "demo", model: null, generated_at: "2026-12-09T13:05:00Z", generated_by_name: "Dr. Beto", stale: false,
  content: { bullets: [
    { topic: "Queixa", text: "Cansaço ao final do dia", date: "10/11/2026", sources: ["enc.1"] },
    { topic: "Plano e condutas", text: "Retorno em 30 dias", date: "10/11/2026", sources: ["enc.1"] },
    { topic: "Queixa", text: "Ganho de peso", date: "01/10/2026", sources: ["enc.0"] },
    { topic: "Peso", text: "92 kg em 01/10/2026 → 88,5 kg em 10/11/2026 (−3,5 kg, 4 registros)", date: "10/11/2026", sources: ["peso"] },
  ], notes: [] },
  sources: [{ id: "enc.1", kind: "atendimento", label: "Atendimento de 10/11/2026", date: "10/11/2026" }, { id: "enc.0", kind: "atendimento", label: "Atendimento de 01/10/2026", date: "01/10/2026" }, { id: "peso", kind: "peso", label: "Registros de peso", date: "10/11/2026" }], ...o,
});

beforeEach(() => { h.ai = []; h.aiError = false; h.aiLoading = false; h.last = "2026-11-10T14:00:00Z"; h.lastLoading = false; h.gen.mockClear(); });

describe("Resumo para o retorno (#2576)", () => {
  it("com atendimento anterior e sem resumo: explica e só gera no clique", async () => {
    render(<ReturnSummaryCard patientId="p" />);
    expect(screen.getByText("Resumo para o retorno")).toBeInTheDocument();
    expect(h.gen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Gerar resumo/ }));
    await waitFor(() => expect(h.gen).toHaveBeenCalledWith({ kind: "retorno" }));
  });
  it("com resumo: tópicos por data, fontes, quem gerou, selo e Atualizar resumo", () => {
    h.ai = [saved()];
    render(<ReturnSummaryCard patientId="p" />);
    expect(screen.getByText("10/11/2026")).toBeInTheDocument();
    expect(screen.getByText("01/10/2026")).toBeInTheDocument();
    expect(screen.getByText("Cansaço ao final do dia")).toBeInTheDocument();
    expect(screen.getByText(/−3,5 kg/)).toBeInTheDocument();
    expect(screen.getByText("Gerado por Dr. Beto em 09/12 às 10:05")).toBeInTheDocument();
    expect(screen.getByText("Fontes usadas: Atendimento de 10/11/2026 · Atendimento de 01/10/2026 · Registros de peso")).toBeInTheDocument();
    expect(screen.getByText("Modo demonstração")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Atualizar resumo/ })).toBeInTheDocument();
  });
  it("atendimento novo depois do resumo: avisa que está desatualizado", () => {
    h.ai = [saved({ stale: true })];
    render(<ReturnSummaryCard patientId="p" />);
    expect(screen.getByText(/Há informação nova desde que este resumo foi gerado/)).toBeInTheDocument();
  });
  it("paciente sem atendimento finalizado: texto claro e nenhum botão", () => {
    h.last = null;
    render(<ReturnSummaryCard patientId="p" />);
    expect(screen.getByText(/ainda não tem atendimento finalizado/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("sem acesso clínico (Recepção, Financeiro, Estoque): o cartão não aparece", () => {
    h.aiError = true;
    const { container } = render(<ReturnSummaryCard patientId="p" />);
    expect(container).toBeEmptyDOMElement();
  });
  it("carregando: esqueleto, sem texto de erro", () => {
    h.aiLoading = true;
    render(<ReturnSummaryCard patientId="p" />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("sem dados na hora de gerar: mensagem clara", async () => {
    h.gen.mockRejectedValueOnce(new Error("sem_dados"));
    render(<ReturnSummaryCard patientId="p" compact />);
    fireEvent.click(screen.getByRole("button", { name: /Gerar resumo/ }));
    expect(await screen.findByText("Ainda não há atendimento finalizado deste paciente para resumir.")).toBeInTheDocument();
  });
  it("sem permissão na hora de gerar: mensagem clara", async () => {
    h.gen.mockRejectedValueOnce(new Error("sem_acesso"));
    render(<ReturnSummaryCard patientId="p" />);
    fireEvent.click(screen.getByRole("button", { name: /Gerar resumo/ }));
    expect(await screen.findByText("Você não tem acesso ao prontuário deste paciente.")).toBeInTheDocument();
  });
});
