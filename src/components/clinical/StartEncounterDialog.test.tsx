import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { StartOptions } from "@/lib/api/clinicalTemplates";

const h = vi.hoisted(() => ({ data: null as unknown, start: vi.fn(async (..._a: unknown[]) => "enc-9"), nav: vi.fn() }));
vi.mock("@/hooks/useClinicalTemplates", () => ({ useStartOptions: () => ({ data: h.data, isLoading: false, isError: false }) }));
vi.mock("@/hooks/useDisciplines", () => ({ useDisciplinesList: () => ({ data: [{ code: "nutricionista", label: "Nutricionista", isClinical: true }] }) }));
vi.mock("@/lib/api/clinical", () => ({ startEncounter: (...a: unknown[]) => h.start(...a), clinicalErrorMessage: () => "erro" }));
vi.mock("react-router-dom", async (orig) => ({ ...(await orig<typeof import("react-router-dom")>()), useNavigate: () => h.nav }));

import { reusableSummary, templatesForKind } from "@/lib/clinical/startChoice";
import { StartEncounterDialog } from "./StartEncounterDialog";

const tpl = (id: string, kind: "inicial" | "retorno", extra: Partial<StartOptions["templates"][number]> = {}) => ({
  id, name: `Modelo ${id}`, description: null, origin: "clinica" as const, discipline: null, kind, version: 1, is_default: false, reusable_labels: [], ...extra,
});

function opts(over: Partial<StartOptions> = {}): StartOptions {
  return {
    suggested_kind: "retorno",
    last: { id: "e0", finalized_at: "2026-11-20T15:00:00Z", professional_name: "Dra. Ana" },
    disciplines: ["nutricionista"],
    defaults: { inicial: "i1", retorno: "r1" },
    templates: [tpl("i1", "inicial", { is_default: true }), tpl("r1", "retorno", { is_default: true, reusable_labels: ["Doenças", "Medicações em uso"] }), tpl("r2", "retorno")],
    ...over,
  };
}

const renderIt = () => render(<MemoryRouter><StartEncounterDialog patientId="p1" open onOpenChange={() => undefined} /></MemoryRouter>);

beforeEach(() => { h.start.mockClear(); h.nav.mockClear(); });

describe("Iniciar atendimento — escolha do modelo", () => {
  it("com consulta anterior sugere Retorno, já escolhe o padrão do tipo e oferece reaproveitar só o relato", async () => {
    h.data = opts();
    renderIt();
    expect(screen.getByLabelText(/Retorno/)).toBeChecked();
    expect(screen.getByLabelText(/Modelo r1/)).toBeChecked();
    expect(screen.getByText(/Última consulta finalizada em 20\/11\/2026/)).toBeInTheDocument();
    const reuse = screen.getByTestId("reuse-option");
    expect(reuse).toHaveTextContent("Reaproveitar da última consulta");
    expect(reuse).toHaveTextContent("Traz só: Doenças, Medicações em uso.");
    expect(reuse).toHaveTextContent("Exame físico, hipóteses e conduta da consulta anterior não voltam");
    fireEvent.click(screen.getByRole("button", { name: /Iniciar atendimento/ }));
    await waitFor(() => expect(h.start).toHaveBeenCalledWith("p1", { kind: "retorno", blank: false, templateId: "r1", reuse: true }));
    expect(h.nav).toHaveBeenCalledWith("/pacientes/p1/atendimento/enc-9");
  });

  it("dá para desmarcar o reaproveitamento", async () => {
    h.data = opts();
    renderIt();
    fireEvent.click(screen.getByLabelText(/Reaproveitar da última consulta/));
    fireEvent.click(screen.getByRole("button", { name: /Iniciar atendimento/ }));
    await waitFor(() => expect(h.start).toHaveBeenCalledWith("p1", expect.objectContaining({ reuse: false })));
  });

  it("sem consulta anterior: primeira consulta, nenhuma opção de reaproveitar", () => {
    h.data = opts({ suggested_kind: "inicial", last: null });
    renderIt();
    expect(screen.getByLabelText(/Primeira consulta/)).toBeChecked();
    expect(screen.getByLabelText(/Modelo i1/)).toBeChecked();
    expect(screen.queryByTestId("reuse-option")).toBeNull();
  });

  it("começar vazio não traz nada da consulta anterior", async () => {
    h.data = opts();
    renderIt();
    fireEvent.click(screen.getByLabelText(/Começar vazio/));
    expect(screen.queryByTestId("reuse-option")).toBeNull();
    expect(screen.getByText(/nada é trazido da consulta anterior/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Iniciar atendimento/ }));
    await waitFor(() => expect(h.start).toHaveBeenCalledWith("p1", { kind: "retorno", blank: true, templateId: null, reuse: false }));
  });

  it("modelo sem campo reaproveitável avisa que a consulta começa em branco", () => {
    h.data = opts();
    renderIt();
    fireEvent.click(screen.getByLabelText(/Modelo r2/));
    expect(screen.queryByTestId("reuse-option")).toBeNull();
    expect(screen.getByText(/não tem campos marcados para reaproveitar/)).toBeInTheDocument();
  });

  it("mostra o erro do servidor e não navega", async () => {
    h.data = opts();
    h.start.mockRejectedValueOnce(new Error("x"));
    renderIt();
    fireEvent.click(screen.getByRole("button", { name: /Iniciar atendimento/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("erro");
    expect(h.nav).not.toHaveBeenCalled();
  });
});

describe("helpers da escolha", () => {
  it("templatesForKind põe o padrão primeiro e cai para todos se o tipo não tem modelo", () => {
    const all = opts().templates;
    expect(templatesForKind(all, "retorno", "r1").map((t) => t.id)).toEqual(["r1", "r2"]);
    expect(templatesForKind(all, "retorno", "r2").map((t) => t.id)).toEqual(["r2", "r1"]);
    expect(templatesForKind([all[0]], "retorno", null).map((t) => t.id)).toEqual(["i1"]);
  });
  it("resumo curto do que volta", () => {
    expect(reusableSummary(["a", "b"])).toBe("a, b");
    expect(reusableSummary(["1", "2", "3", "4", "5", "6", "7", "8"])).toBe("1, 2, 3, 4, 5, 6 e mais 2");
  });
});
