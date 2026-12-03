import { render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getExpeditionsStats: vi.fn() }));
vi.mock("@/lib/api/expedicoesPainel", async (orig) => ({ ...(await orig<typeof import("@/lib/api/expedicoesPainel")>()), getExpeditionsStats: api.getExpeditionsStats }));
const acc = vi.hoisted(() => ({ admin: true, roles: [] as Array<{ role: string }> }));
vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { clinicId: "c1" }, isLoading: false }) }));
vi.mock("@/hooks/useFin", () => ({ useFinContext: () => ({ clinicId: "c1", access: { isAdmin: false, roles: acc.roles, can: {} }, isLoading: false }) }));
vi.mock("@/hooks/useIsClinicAdmin", () => ({ useIsClinicAdmin: () => ({ isClinicAdmin: acc.admin, isLoading: false }) }));
const { ExpedicoesAcompanhamentoPage } = await import("./ExpedicoesAcompanhamentoPage");

const ITEM = (id: string, o: Record<string, unknown> = {}) => ({
  expedition_id: id, title: `Expedição ${id}`, kind: "clinica", from_clinic: true, is_active: true, window_start: "2026-12-10", window_end: "2026-12-30", mode: "ambos",
  enrolled: 5, active: 3, completed: 1, cordadas: 2, cordadas_active: 1, days_7: 12, days_30: 40, ...o,
});
const STATS = (o: Record<string, unknown> = {}) => ({
  today: "2026-12-15", totals: { patients: 7, active_patients: 4, days_7: 15, days_30: 52, cordadas_active: 2 },
  items: [ITEM("a"), ITEM("b", { from_clinic: false, kind: "temporada", is_active: false, window_start: null, window_end: null })],
  collective: { goal: 8848, meters: 2212, contributors: 4, reached: false, remaining: 6636, month_start: "2026-12-01", month_end: "2026-12-31" }, ...o,
});
const renderPage = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={["/expedicoes/acompanhamento"]}><Routes><Route path="/expedicoes/acompanhamento" element={<ExpedicoesAcompanhamentoPage />} /></Routes></MemoryRouter></QueryClientProvider>);

beforeEach(() => { acc.admin = true; acc.roles = []; api.getExpeditionsStats.mockReset().mockResolvedValue(STATS()); });

describe("Expedições › Acompanhamento", () => {
  it("totais da clínica: pacientes, subindo, cordadas e dias cumpridos em 7 e 30 dias", async () => {
    renderPage();
    expect(await screen.findByTestId("t-patients")).toHaveTextContent("7");
    expect(api.getExpeditionsStats).toHaveBeenCalledWith("c1");
    expect(screen.getByTestId("t-active")).toHaveTextContent("4");
    expect(screen.getByTestId("t-cordadas")).toHaveTextContent("2");
    expect(screen.getByTestId("t-days7")).toHaveTextContent("15");
    expect(screen.getByTestId("t-days30")).toHaveTextContent("52");
  });
  it("por expedição: inscritos, subindo, concluídos, cordadas e dias; sem nome de paciente", async () => {
    renderPage();
    const items = await screen.findAllByTestId("stats-item");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByTestId("stats-title")).toHaveTextContent("Expedição a");
    expect(within(items[0]).getByText("Da clínica")).toBeInTheDocument();
    for (const [k, v] of [["enrolled", "5"], ["active", "3"], ["completed", "1"], ["cordadas", "2"], ["days7", "12"], ["days30", "40"]]) expect(within(items[0]).getByTestId(`s-${k}`)).toHaveTextContent(v);
    expect(within(items[1]).getByText("Arquivada")).toBeInTheDocument();
    expect(screen.getByText(/nomes e fotos ficam com o paciente e a equipe/)).toBeInTheDocument();
  });
  it("meta coletiva: metros, contribuintes, quanto falta e a barra de progresso", async () => {
    renderPage();
    expect(await screen.findByTestId("collective-text")).toHaveTextContent("2.212 m de 8.848 m · 4 pacientes contribuíram. Faltam 6.636 m.");
    const bar = screen.getByRole("progressbar", { name: "Meta coletiva do mês" });
    expect(bar).toHaveAttribute("aria-valuenow", "2212"); expect(bar).toHaveAttribute("aria-valuemax", "8848");
    expect(screen.queryByTestId("collective-reached")).toBeNull();
  });
  it("meta batida: aviso e selo", async () => {
    api.getExpeditionsStats.mockResolvedValue(STATS({ collective: { goal: 8848, meters: 9000, contributors: 1, reached: true, remaining: 0, month_start: "2026-12-01", month_end: "2026-12-31" } }));
    renderPage();
    expect(await screen.findByTestId("collective-reached")).toHaveTextContent("Meta batida");
    expect(screen.getByTestId("collective-text")).toHaveTextContent("1 paciente contribuiu. Quem contribuiu ganhou o selo Cume Coletivo.");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "8848");
  });
  it("sem participação: estado vazio; Recepção/Financeiro/Estoque: aviso sem chamar o servidor", async () => {
    api.getExpeditionsStats.mockResolvedValue(STATS({ items: [] }));
    const { unmount } = renderPage();
    expect(await screen.findByTestId("stats-empty")).toHaveTextContent("Ainda não há participação");
    unmount();
    api.getExpeditionsStats.mockClear(); acc.admin = false; acc.roles = [{ role: "financeiro" }];
    renderPage();
    expect(await screen.findByRole("note")).toHaveTextContent("só para a equipe clínica");
    await waitFor(() => expect(api.getExpeditionsStats).not.toHaveBeenCalled());
  });
});
