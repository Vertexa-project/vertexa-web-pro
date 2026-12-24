import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { pointsData } from "@/lib/pdf/preview/fixtures";

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api/weekPoints", () => ({ getWeekPoints: api.get }));
vi.mock("@/hooks/useClinic", () => ({ useClinic: () => ({ data: { name: "Clínica" } }) }));
vi.mock("@/hooks/usePdfWarmup", () => ({ usePdfWarmup: () => undefined }));

const { PointsCard } = await import("./PointsCard");
const wrap = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PointsCard patient={{ id: "p1", clinic_id: "c1", goal: null, profile: { full_name: "Paciente Sintético" } } as never} />
    </QueryClientProvider>,
  );
const full = pointsData().points;
beforeEach(() => {
  api.get.mockReset().mockResolvedValue(full);
});

describe("card de pontos no painel", () => {
  it("mostra o que o servidor mandou, sem recalcular", async () => {
    wrap();
    expect(await screen.findByTestId("points-strong")).toHaveTextContent(full.strong!.text);
    expect(screen.getByTestId("points-improve")).toHaveTextContent(full.improve!.text);
    expect(screen.getByText("1 de 3")).toBeInTheDocument();
    expect(screen.getByTestId("points-note")).toHaveTextContent("15/12/2026");
  });
  it("sem dado: falta registro, nunca 0% nem elogio", async () => {
    api.get.mockResolvedValue({ ...full, vri: null, streak: null, goals: [], goals_met: 0, goals_total: 0, strong: null, strong_empty: "Ainda não há registro suficiente para apontar um ponto forte.", improve: null, improve_empty: "Ainda não há registro suficiente.", note: null });
    wrap();
    const card = await screen.findByTestId("points-card");
    expect(await screen.findAllByText("sem registro suficiente")).toHaveLength(3);
    expect(card).not.toHaveTextContent(/(^|[^0-9])0%|consistente|excelente/);
  });
  it("sem acesso clínico o card não aparece", async () => {
    api.get.mockRejectedValue({ code: "42501" });
    wrap();
    await vi.waitFor(() => expect(screen.queryByTestId("points-card")).not.toBeInTheDocument());
  });
});
