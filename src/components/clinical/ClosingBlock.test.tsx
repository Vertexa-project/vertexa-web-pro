import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ exams: [] as Array<{ id: string; title: string; items: string[] }> }));
vi.mock("@/lib/api/closing", () => ({ listEncounterExams: () => Promise.resolve(h.exams) }));
vi.mock("@/components/exams/ExamRequestButton", () => ({ ExamRequestButton: () => <button>Novo pedido de exames</button> }));

import { closingAsRecord, closingPayload, EMPTY_CLOSING, type ClosingData } from "@/lib/domain/closing";
import { ClosingBlock } from "./ClosingBlock";

const update = vi.fn();
const view = (data: ClosingData | null, readOnly = false) => render(
  <QueryClientProvider client={new QueryClient()}>
    <ClosingBlock closing={{ data, update, flush: vi.fn(), state: "idle", error: null, isLoading: false, isError: false, refetch: vi.fn() } as never}
      encounterId="e1" patientId="p1" patientName="Paciente Teste" readOnly={readOnly} />
  </QueryClientProvider>,
);

beforeEach(() => { update.mockReset(); h.exams = []; });

describe("fechamento da consulta (#3428)", () => {
  it("hipótese nova nasce oculta ao paciente", () => {
    view(EMPTY_CLOSING);
    fireEvent.click(screen.getByRole("button", { name: /Adicionar hipótese/ }));
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ hypotheses: [{ text: "", visible: false }] }));
  });
  it("CID começa vazio (nada é sugerido); retorno em 30, 60, 90 ou data; nenhum exame", () => {
    view({ ...EMPTY_CLOSING, diagnoses: [{ text: "Sobrepeso", cid: "" }] });
    expect(screen.getByLabelText("CID do diagnóstico 1")).toHaveValue("");
    fireEvent.click(screen.getByLabelText("60 dias"));
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ returnDays: 60, returnOn: null }));
    fireEvent.click(screen.getByLabelText("Data"));
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ returnDays: null, returnOn: "" }));
    fireEvent.click(screen.getByLabelText("Nenhum exame"));
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ noExams: true }));
  });
  it("com pedido emitido mostra os exames e some o 'Nenhum exame'", async () => {
    h.exams = [{ id: "d1", title: "Pedido", items: ["Hemograma"] }];
    view(EMPTY_CLOSING);
    expect(await screen.findByText("Hemograma")).toBeInTheDocument();
    expect(screen.queryByLabelText("Nenhum exame")).toBeNull();
  });
  it("consulta antiga finalizada, sem fechamento, não mostra o bloco", () => {
    view(EMPTY_CLOSING, true);
    expect(screen.queryByTestId("closing-block")).toBeNull();
  });
  it("payload e PDF: data vazia vira nula; PDF sem dados não ganha seção", () => {
    expect(closingPayload({ ...EMPTY_CLOSING, returnOn: "" }).return_on).toBeNull();
    expect(closingAsRecord(EMPTY_CLOSING)).toBeNull();
    expect(closingAsRecord({ ...EMPTY_CLOSING, diagnoses: [{ text: "A", cid: "E66" }], noExams: true, returnDays: 30 })?.fields["fechamento.diagnosticos"]?.value).toBe("A (CID E66)");
  });
});
