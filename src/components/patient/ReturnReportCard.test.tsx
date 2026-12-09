import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ q: { isLoading: false, isError: false, data: { draft: null as unknown, lastIssuedOn: null as string | null } } }));
vi.mock("@/hooks/useReturnReport", () => ({ useReturnReportState: () => h.q }));
vi.mock("./ReturnReportDialog", () => ({ ReturnReportDialog: ({ open, encounterId }: { open: boolean; encounterId: string | null }) => (open ? <div data-testid="dlg">{String(encounterId)}</div> : null) }));

import { ReturnReportCard } from "./ReturnReportCard";

beforeEach(() => { h.q.isError = false; h.q.isLoading = false; h.q.data = { draft: null, lastIssuedOn: null }; });

describe("ReturnReportCard", () => {
  it("quem não tem acesso clínico (a leitura recusa) não vê o bloco", () => {
    h.q.isError = true;
    const { container } = render(<ReturnReportCard patientId="p1" patientName="Mariana Teste" />);
    expect(container).toBeEmptyDOMElement();
  });
  it("sem rascunho oferece gerar; abre o diálogo com o atendimento de origem", () => {
    render(<ReturnReportCard patientId="p1" patientName="Mariana Teste" encounterId="e7" />);
    fireEvent.click(screen.getByRole("button", { name: "Gerar relatório de retorno" }));
    expect(screen.getByTestId("dlg")).toHaveTextContent("e7");
  });
  it("com rascunho e relatório anterior avisa e oferece continuar", () => {
    h.q.data = { draft: { id: "r1" }, lastIssuedOn: "2026-11-03" };
    render(<ReturnReportCard patientId="p1" patientName="Mariana Teste" />);
    expect(screen.getByText(/rascunho salvo/)).toBeInTheDocument();
    expect(screen.getByText("Último relatório emitido em 03/11/2026.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continuar o relatório" })).toBeInTheDocument();
  });
});
