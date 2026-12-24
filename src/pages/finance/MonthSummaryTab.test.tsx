import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import { occupancy, occupancyVariation, variation, type MonthSummary } from "@/lib/domain/monthSummary";
import { rowToAccess } from "@/lib/domain/finAccess";

const h = vi.hoisted(() => ({ data: undefined as unknown, can: {} as Record<string, boolean> }));
vi.mock("@/hooks/useFin", () => ({ useFinContext: () => ({ clinicId: "c1", isLoading: false, access: { isAdmin: false, roles: [], can: h.can } }) }));
vi.mock("@/lib/api/monthSummary", () => ({ getMonthSummary: () => Promise.resolve(h.data) }));
import { MonthSummaryTab } from "./MonthSummaryTab";

const pro = (id: string, name: string, revenue: number) => ({ id, name, current: { consultas: 2, revenue_cents: revenue, material_cents: 1000, repasse_cents: 4000, available_min: 600, booked_min: 300 }, previous: { consultas: 1, revenue_cents: 5000 } });
const month = { received_cents: 10000, fees_cents: 0, tax_cents: 0, material_cents: 1000, repasse_cents: 4000, products_cost_cents: 0, margin_cents: 5000, consultas: 2 };
const summary = (scope: "clinic" | "own"): MonthSummary => ({ period: "2026-12", previous_period: "2026-11", today: "2026-12-24", scope, all_units: true,
  clinic: scope === "clinic" ? { current: month, previous: { ...month, received_cents: 8000 } } : null, professionals: [pro("p1", "Profissional Alfa", 20000)] });
const view = () => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><MonthSummaryTab /></MemoryRouter></QueryClientProvider>);
beforeEach(() => { h.can = { dash_read: true }; h.data = summary("clinic"); });

describe("Resumo do mês", () => {
  it("contas de variação e ocupação", () => {
    expect(variation(125, 100)).toBe("+25% que no mês anterior");
    expect(variation(50, 100)).toBe("−50% que no mês anterior");
    expect(variation(5, 0)).toBe("sem valor no mês anterior");
    expect(occupancy({ available_min: 0 })).toBeNull();
    expect(occupancyVariation(50, 40)).toBe("+10 pontos que no mês anterior");
  });
  it("clínica: totais, profissionais, PDF e o aviso de que despesa geral não é dividida", async () => {
    view();
    expect(await screen.findByLabelText("Totais da clínica")).toHaveTextContent("+25% que no mês anterior");
    expect(screen.getByText("Profissional Alfa")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Baixar PDF/ })).toBeInTheDocument();
    expect(screen.getByText(/Despesas gerais da clínica .* não entram nem são divididas/)).toBeInTheDocument();
  });
  it("profissional: só a própria linha, sem totais nem PDF", async () => {
    h.can = { own_share: true }; h.data = summary("own");
    view();
    expect(await screen.findByText("Profissional Alfa")).toBeInTheDocument();
    expect(screen.queryByLabelText("Totais da clínica")).toBeNull();
    expect(screen.queryByRole("button", { name: /Baixar PDF/ })).toBeNull();
  });
  it("Recepção não entra", () => {
    h.can = rowToAccess({ can: { sales_read: true } }).can;
    view();
    expect(screen.queryByLabelText("Mês")).toBeNull();
  });
});
