import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const state = vi.hoisted(() => ({ week: null as unknown }));
vi.mock("@/hooks/useMobility", () => ({
  useMobilityWeek: () => ({ data: state.week, isLoading: false, isError: false, refetch: vi.fn() }),
}));

import { MobilityWeekCard } from "./MobilityWeekCard";

const base = { week_start: "2026-11-30", week_end: "2026-12-06", done: 0, minutes: 0, goal: null, pct: null, extra: 0, sessions: [], can_set_goal: true };
const session = { id: "s1", performed_on: "2026-12-02", duration_min: 10, regions: ["quadril", "tornozelo"], difficulty: 4, context: "aquecimento", workout_name: "Treino A", exercises: [{ id: "x", name: "Quadril 90/90", version: 1 }] };

describe("MobilityWeekCard", () => {
  it("sem meta mostra 'Sem meta', sem porcentagem e sem barra, mesmo com 0 sessões", () => {
    state.week = { ...base };
    const { container } = render(<MobilityWeekCard patientId="p" />);
    expect(screen.getByTestId("mobility-progress")).toHaveTextContent("Sem meta");
    expect(container.textContent).not.toMatch(/\d\s*%/);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByText("Nenhuma sessão de mobilidade registrada nesta semana.")).toBeInTheDocument();
  });
  it("com meta mostra realizado de meta, as sessões e o contexto", () => {
    state.week = { ...base, done: 1, minutes: 10, goal: 3, pct: 33, sessions: [session] };
    render(<MobilityWeekCard patientId="p" />);
    expect(screen.getByTestId("mobility-progress")).toHaveTextContent("1 de 3 sessões");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
    expect(screen.getByText(/dificuldade 4\/10/)).toBeInTheDocument();
    expect(screen.getByText("Aquecimento do treino")).toBeInTheDocument();
    expect(screen.getByText(/Quadril, Tornozelo · Quadril 90\/90/)).toBeInTheDocument();
    expect(screen.getByText(/Não mede nem sugere ganho de amplitude/)).toBeInTheDocument();
  });
  it("treino extra: mostra além da meta e a barra não passa de 100%", () => {
    state.week = { ...base, done: 5, goal: 3, pct: 100, extra: 2, sessions: [session] };
    render(<MobilityWeekCard patientId="p" />);
    expect(screen.getByText(/2 além da meta/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "3");
  });
  it("a meta não se define mais aqui (fica na Semana de treinamento)", () => {
    state.week = { ...base, goal: 3, pct: 0, done: 0 };
    render(<MobilityWeekCard patientId="p" />);
    expect(screen.queryByLabelText(/Meta semanal/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Salvar meta" })).toBeNull();
  });
});
