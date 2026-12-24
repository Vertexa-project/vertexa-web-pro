import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ q: { isLoading: false, isError: false, data: { draft: null as unknown, lastIssuedOn: null as string | null } } }));
vi.mock("@/hooks/useReturnReport", () => ({ useReturnReportState: () => h.q }));

import { ReturnReportCard } from "./ReturnReportCard";

const draw = (encounterId?: string) => render(<MemoryRouter><ReturnReportCard patientId="p1" encounterId={encounterId} /></MemoryRouter>);
beforeEach(() => { h.q.isError = false; h.q.isLoading = false; h.q.data = { draft: null, lastIssuedOn: null }; });

describe("ReturnReportCard", () => {
  it("quem não tem acesso clínico (a leitura recusa) não vê o bloco", () => {
    h.q.isError = true;
    const { container } = draw();
    expect(container).toBeEmptyDOMElement();
  });
  it("leva à tela de revisão, com o atendimento de origem", () => {
    draw("e7");
    expect(screen.getByRole("link", { name: "Revisar o plano" })).toHaveAttribute("href", "/pacientes/p1/plano?atendimento=e7");
  });
  it("com rascunho e versão anterior avisa e oferece continuar", () => {
    h.q.data = { draft: { id: "r1" }, lastIssuedOn: "2026-11-03" };
    draw();
    expect(screen.getByText(/rascunho salvo/)).toBeInTheDocument();
    expect(screen.getByText("Último plano aprovado em 03/11/2026.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continuar o plano" })).toHaveAttribute("href", "/pacientes/p1/plano");
  });
});
