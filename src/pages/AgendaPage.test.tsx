import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({ access: { can_manage: false, is_admin: false, professional_id: "p1", can_config_own: true } as Record<string, unknown> | undefined, open: [] as unknown[], viaRpc: undefined as unknown }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { clinicId: "c1", id: "p1" } }) }));
vi.mock("@/hooks/useAgendaOnline", () => ({ useAgendaAccess: () => ({ data: h.access }), useAgendaRequests: () => ({ data: h.open }) }));
vi.mock("@/components/dashboard/AgendaCard", () => ({ AgendaCard: (p: { viaRpc?: boolean }) => { h.viaRpc = p.viaRpc; return <div data-testid="calendario" />; } }));
import { AgendaPage } from "./AgendaPage";

const view = () => render(<MemoryRouter initialEntries={["/agenda"]}><AgendaPage /></MemoryRouter>);
beforeEach(() => { h.open = []; h.viaRpc = undefined; });

describe("Agenda (abas e acesso por perfil)", () => {
  it("Recepção: calendário pela RPC da equipe e aba de pedidos com a contagem em aberto", () => {
    h.access = { can_manage: true, is_admin: false, professional_id: "p1", can_config_own: false }; h.open = [{}, {}];
    view();
    expect(screen.getByTestId("calendario")).toBeInTheDocument();
    expect(h.viaRpc).toBe(true);
    expect(screen.getByRole("link", { name: /Pedidos de agendamento/ })).toHaveTextContent("2");
    expect(screen.getByRole("link", { name: "Disponibilidade" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Lista de espera" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Locais" })).toBeInTheDocument();
  });
  it("Admin: calendário pelo caminho de sempre (não pela RPC) e as seis abas (com Mensagens automáticas)", () => {
    h.access = { can_manage: true, is_admin: true, professional_id: "p1", can_config_own: true };
    view();
    expect(h.viaRpc).toBe(false);
    expect(screen.getAllByRole("link").map((l) => l.textContent?.replace(/\d+$/, ""))).toEqual(["Agenda", "Pedidos de agendamento", "Lista de espera", "Disponibilidade", "Locais", "Mensagens automáticas"]);
  });
  it("Profissional comum: calendário e só a aba Disponibilidade (sem Pedidos)", () => {
    h.access = { can_manage: false, is_admin: false, professional_id: "p1", can_config_own: true };
    view();
    expect(screen.getByRole("link", { name: "Disponibilidade" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Lista de espera" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Pedidos de agendamento/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Locais" })).toBeNull();
  });
  it("Financeiro e Estoque: sem calendário, com explicação", () => {
    h.access = { can_manage: false, is_admin: false, professional_id: "p2", can_config_own: false };
    view();
    expect(screen.queryByTestId("calendario")).toBeNull();
    expect(screen.getByText("Seu perfil não acessa a agenda da clínica.")).toBeInTheDocument();
  });
  it("enquanto o acesso carrega, mostra o calendário de sempre (não esconde por engano)", () => {
    h.access = undefined;
    view();
    expect(screen.getByTestId("calendario")).toBeInTheDocument();
  });
});
