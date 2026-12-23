import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ReturnReportSource } from "@/lib/domain/returnReport";

const h = vi.hoisted(() => ({
  state: { isLoading: false, isSuccess: true, isError: false, data: { draft: null as unknown, lastIssuedOn: null as string | null } },
  source: { isLoading: false, isError: false, data: null as unknown },
  save: vi.fn(), issue: vi.fn(), build: vi.fn(),
}));
vi.mock("./docimport/PdfPagesPreview", () => ({ PdfPagesPreview: () => <div data-testid="pdf-preview" /> }));
vi.mock("@/hooks/useReturnReport", () => ({
  useReturnReportState: () => h.state,
  useReturnReportSource: () => h.source,
  useSaveReturnReport: () => ({ mutateAsync: h.save, isPending: false }),
  useIssueReturnReport: () => ({ mutate: h.issue, isPending: false }),
}));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { id: "pr1" } }), useCurrentProfessionalName: () => ({ data: "Dra. Teste" }) }));
vi.mock("@/lib/pdf/generateReturnReportPdf", () => ({ buildReturnReportPdf: h.build }));
vi.mock("@/lib/observability/sentry", () => ({ captureException: vi.fn() }));

import { ReturnReportDialog } from "./ReturnReportDialog";

const SOURCE: ReturnReportSource = {
  patientName: "Mariana Teste", goal: "Melhorar a rotina", weightKg: 80, targetKg: null, heightCm: null, weights: [],
  exams: [{ name: "Hemograma", status: "pending", orderDate: null }], examDocs: [], facts: { "Plano e condutas": ["Manter a dieta"] },
  workout: null, nutrition: null, supplements: [], periodFrom: null,
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T15:00:00Z"));
  h.state.data = { draft: null, lastIssuedOn: null };
  h.state.isError = false;
  h.source.data = SOURCE; h.source.isError = false; h.source.isLoading = false;
  h.save.mockReset().mockResolvedValue("rid1");
  h.issue.mockReset();
  const blob = new Blob(["%PDF"], { type: "application/pdf" });
  (blob as { arrayBuffer?: () => Promise<ArrayBuffer> }).arrayBuffer = () => Promise.resolve(new ArrayBuffer(4));
  h.build.mockReset().mockResolvedValue(blob);
});
afterEach(() => vi.useRealTimers());

function setup() {
  const onIssued = vi.fn(), onOpenChange = vi.fn();
  render(<ReturnReportDialog open onOpenChange={onOpenChange} patientId="p1" patientName="Mariana Teste" encounterId="e1" onIssued={onIssued} />);
  return { onIssued, onOpenChange };
}

describe("ReturnReportDialog", () => {
  it("monta o rascunho com o que está registrado e o padrão de marcos (retorno em 4 e exames em 6 semanas, com as datas)", async () => {
    setup();
    expect(await screen.findByDisplayValue(/Hemograma — ainda pendente/)).toBeInTheDocument();
    expect(screen.getByDisplayValue("Manter a dieta")).toBeInTheDocument();
    expect(screen.getByText("Em 4 semanas · 06/01/2027")).toBeInTheDocument();
    expect(screen.getByText("Em 6 semanas · 20/01/2027")).toBeInTheDocument();
    expect(screen.getAllByTestId("rr-milestone-row")).toHaveLength(2);
  });
  it("mudar as semanas recalcula a data; remover tira o marco; adicionar cria outro", async () => {
    setup();
    await screen.findByTestId("rr-milestones");
    fireEvent.change(screen.getAllByLabelText("Semanas")[0], { target: { value: "3" } });
    expect(screen.getByText("Em 3 semanas · 30/12/2026")).toBeInTheDocument();
    fireEvent.change(screen.getAllByLabelText("Semanas")[0], { target: { value: "60" } });
    expect(screen.getByText("Use de 1 a 52 semanas")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remover marco Consulta de retorno" }));
    expect(screen.getAllByTestId("rr-milestone-row")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Adicionar marco/ }));
    expect(screen.getAllByTestId("rr-milestone-row")).toHaveLength(2);
    expect(screen.getByText("Em 2 semanas · 23/12/2026")).toBeInTheDocument();
  });
  it("desmarcar a seção esconde os campos dela", async () => {
    setup();
    await screen.findByTestId("rr-section-exames");
    expect(screen.getByLabelText("Lista (uma linha por item)", { selector: "#rr-items-exames" })).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Incluir "Exames e resultados" no PDF'));
    expect(document.querySelector("#rr-items-exames")).toBeNull();
  });
  it("relatório vazio e sem marcos não segue: avisa e não salva nem monta PDF", async () => {
    h.source.data = { ...SOURCE, goal: null, weightKg: null, exams: [], facts: {} };
    setup();
    await screen.findByTestId("rr-milestones");
    fireEvent.click(screen.getByRole("button", { name: "Remover marco Consulta de retorno" }));
    fireEvent.click(screen.getByRole("button", { name: "Remover marco Reavaliar exames" }));
    fireEvent.click(screen.getByRole("button", { name: "Conferir o PDF" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("O relatório está vazio");
    expect(h.save).not.toHaveBeenCalled();
    expect(h.build).not.toHaveBeenCalled();
  });
  it("conferir salva o rascunho (com marcos) e mostra a prévia; emitir envia o MESMO PDF com o relatório salvo", async () => {
    const { onIssued, onOpenChange } = setup();
    await screen.findByTestId("rr-milestones");
    fireEvent.click(screen.getByRole("button", { name: "Conferir o PDF" }));
    await screen.findByTestId("pdf-preview");
    expect(h.save).toHaveBeenCalledWith({ encounterId: "e1", content: expect.objectContaining({ version: 1 }), milestones: [{ kind: "consult", weeks: 4 }, { kind: "exams", weeks: 6 }] });
    expect(h.build).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /Emitir e enviar ao paciente/ }));
    const [input, opts] = h.issue.mock.calls[0];
    expect(input).toMatchObject({ patientId: "p1", professionalId: "pr1", reportId: "rid1", fileName: "relatorio-retorno-mariana-teste-2026-12-09.pdf", title: "Relatório de retorno · 09/12/2026", documentId: null });
    opts.onSuccess({ documentId: "d1", milestones: 2, already: false });
    expect(onIssued).toHaveBeenCalledWith("Relatório enviado. Ele já está no app do paciente e 2 lembretes foram criados para a equipe e para o paciente.");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
  it("falha ao emitir depois do arquivo salvo: a nova tentativa reaproveita o documento (não duplica o PDF)", async () => {
    setup();
    await screen.findByTestId("rr-milestones");
    fireEvent.click(screen.getByRole("button", { name: "Conferir o PDF" }));
    await screen.findByTestId("pdf-preview");
    fireEvent.click(screen.getByRole("button", { name: /Emitir e enviar ao paciente/ }));
    act(() => h.issue.mock.calls[0][1].onError(Object.assign(new Error("boom"), { documentId: "doc9" })));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível concluir");
    fireEvent.click(screen.getByRole("button", { name: /Emitir e enviar ao paciente/ }));
    expect(h.issue.mock.calls[1][0]).toMatchObject({ documentId: "doc9", reportId: "rid1" });
  });
  it("rascunho salvo tem prioridade sobre a ficha: abre com o texto editado antes", async () => {
    h.state.data = { draft: { id: "rd1", encounterId: null, updatedAt: "x", milestones: [{ kind: "contact", weeks: 2 }], content: { sections: [{ key: "condutas", text: "Texto que a médica já escreveu", items: [], include: true }] } }, lastIssuedOn: "2026-10-01" };
    h.source.data = null;
    setup();
    expect(await screen.findByDisplayValue("Texto que a médica já escreveu")).toBeInTheDocument();
    expect(screen.getByText("Em 2 semanas · 23/12/2026")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    await waitFor(() => expect(h.save).toHaveBeenCalled());
    const saved = await screen.findByRole("status");
    expect(saved).toHaveTextContent("Rascunho salvo");
    expect(saved.closest(".overflow-y-auto")).toBeNull(); // D283: fora da área que rola, senão ninguém vê
  });
  it("não conseguiu ler a ficha: mostra aviso, não tela vazia", async () => {
    h.source.data = null; h.source.isError = true;
    setup();
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível ler a ficha");
  });
});

describe("retorno do fechamento no cronograma (Quadro #3428, D269)", () => {
  it("o marco de consulta cai na data do fechamento (30 dias), não em 4 semanas", async () => {
    h.source.data = { ...SOURCE, closingReturn: { encounterId: "e1", dueOn: "2027-01-08" } };
    setup();
    expect(await screen.findByText("Em 30 dias · 08/01/2027")).toBeInTheDocument();
    expect(screen.getByText(/prazo do fechamento da consulta/i)).toBeInTheDocument();
    expect(screen.getAllByLabelText("Semanas")).toHaveLength(1); // só o de exames é editável
    fireEvent.click(screen.getByRole("button", { name: "Conferir o PDF" }));
    await screen.findByTestId("pdf-preview");
    expect(h.build.mock.calls[0][0].milestones).toContainEqual({ kind: "consult", weeks: 4, dueOn: "2027-01-08" });
  });
});
