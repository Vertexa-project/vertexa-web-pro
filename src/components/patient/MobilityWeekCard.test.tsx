import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const state = vi.hoisted(() => ({ week: null as unknown, save: vi.fn() }));
vi.mock("@/hooks/useMobility", () => ({
  useMobilityWeek: () => ({ data: state.week, isLoading: false, isError: false, refetch: vi.fn() }),
  useSetMobilityGoal: () => ({ mutate: state.save, isPending: false, isError: false }),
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
  it("quem pode define a meta; número inválido não salva; tirar meta manda nulo", () => {
    state.save.mockClear();
    state.week = { ...base, goal: 3, pct: 0, done: 0 };
    render(<MobilityWeekCard patientId="p" />);
    const input = screen.getByLabelText(/Meta semanal/);
    fireEvent.change(input, { target: { value: "20" } });
    expect(screen.getByRole("button", { name: "Salvar meta" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("1 a 14");
    fireEvent.change(input, { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar meta" }));
    expect(state.save).toHaveBeenCalledWith(4, expect.anything());
    fireEvent.click(screen.getByRole("button", { name: "Tirar meta" }));
    expect(state.save).toHaveBeenCalledWith(null, expect.anything());
  });
  it("quem não pode não vê o campo da meta", () => {
    state.week = { ...base, can_set_goal: false };
    render(<MobilityWeekCard patientId="p" />);
    expect(screen.queryByLabelText(/Meta semanal/)).toBeNull();
  });
});
