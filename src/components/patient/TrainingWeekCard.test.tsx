import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const state = vi.hoisted(() => ({ week: null as unknown, save: vi.fn(), weekArg: [] as (string | null)[] }));
vi.mock("@/hooks/useTrainingWeek", () => ({
  useTrainingWeek: (_id: string, w: string | null) => { state.weekArg.push(w); return { data: state.week, isLoading: false, isError: false, refetch: vi.fn() }; },
  useSaveTrainingGoals: () => ({ mutate: state.save, isPending: false, isError: false }),
}));

import { TrainingWeekCard } from "./TrainingWeekCard";
import type { TrainingDay, TrainingWeek } from "@/lib/domain/trainingWeek";

const days = (states: TrainingDay["state"][]): TrainingDay[] => states.map((s, i) => ({ date: `2026-12-0${i + 1}`, dow: i + 1, state: s, planned: 1, planned_names: [], strength_done: s === "realizado" ? 1 : 0, cardio_min: 0, mobility_done: 0, rest: s === "descanso", is_today: false, is_future: s === "planejado" }));
const base: TrainingWeek = {
  week_start: "2026-11-30", week_end: "2026-12-06", is_current: true, prev_week: "2026-11-23", next_week: null, has_plan: true,
  strength: { done: 0, goal: null, goal_source: null, pct: null, extra: 0, partial: 0 },
  cardio: { minutes: 0, sessions: 0, goal: null, pct: null, extra_minutes: 0 },
  mobility: { done: 0, minutes: 0, goal: null, pct: null, extra: 0 },
  coverage: { valid: 0, opportunities: 0, pct: null },
  days: days(["nada_previsto", "nada_previsto", "nada_previsto", "nada_previsto", "nada_previsto", "nada_previsto", "nada_previsto"]), can_set_goal: true,
};

describe("TrainingWeekCard (ficha)", () => {
  it("sem meta: 'Sem meta' nos três blocos, nenhuma porcentagem e nenhuma barra", () => {
    state.week = base;
    const { container } = render(<TrainingWeekCard patientId="p" />);
    for (const id of ["tw-strength", "tw-cardio", "tw-mobility"]) expect(screen.getByTestId(`${id}-main`)).toHaveTextContent("Sem meta");
    expect(container.textContent).not.toMatch(/\d\s*%/);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
  it("5 de 4: 100% travado, 1 extra à parte; cardio em minutos; mobilidade em sessões", () => {
    state.week = { ...base, strength: { done: 5, goal: 4, goal_source: "definida", pct: 100, extra: 1, partial: 0 }, cardio: { minutes: 65, sessions: 2, goal: 90, pct: 72, extra_minutes: 0 }, mobility: { done: 1, minutes: 10, goal: 3, pct: 33, extra: 0 } };
    render(<TrainingWeekCard patientId="p" />);
    expect(screen.getByTestId("tw-strength-main")).toHaveTextContent("5 de 4 sessões");
    expect(screen.getByTestId("tw-strength")).toHaveTextContent("1 a mais que a meta");
    expect(screen.getAllByRole("progressbar")[0]).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByTestId("tw-cardio-main")).toHaveTextContent("65 de 90 min");
    expect(screen.getByTestId("tw-mobility-main")).toHaveTextContent("1 de 3 sessões");
  });
  it("meta de força que veio do plano é explicada na tela", () => {
    state.week = { ...base, strength: { done: 1, goal: 3, goal_source: "plano", pct: 33, extra: 0, partial: 0 } };
    render(<TrainingWeekCard patientId="p" />);
    expect(screen.getByTestId("tw-strength")).toHaveTextContent(/Meta tirada do plano de treino ativo: 3 dias previstos/);
  });
  it("calendário mostra os 5 estados com texto (não só cor) e a legenda", () => {
    state.week = { ...base, days: days(["realizado", "parcial", "planejado", "sem_registro", "descanso", "planejado", "planejado"]) };
    render(<TrainingWeekCard patientId="p" />);
    const items = screen.getAllByRole("listitem");
    expect(items.map((i) => i.getAttribute("data-state"))).toEqual(["realizado", "parcial", "planejado", "sem_registro", "descanso", "planejado", "planejado"]);
    for (const t of ["Feito", "Parcial", "Previsto", "Sem registro", "Descanso"]) expect(screen.getAllByText(t).length).toBeGreaterThan(0);
    expect(screen.getByTestId("tw-legend")).toHaveTextContent("Sem registro: tinha treino previsto e nada foi registrado");
  });
  it("cobertura aparece e a nota diz que falta de registro não prova falta de treino", () => {
    state.week = { ...base, coverage: { valid: 2, opportunities: 3, pct: 67 } };
    render(<TrainingWeekCard patientId="p" />);
    expect(screen.getByTestId("tw-coverage")).toHaveTextContent("2 de 3 dias previstos com registro (67%)");
    expect(screen.getByText(/Falta de registro não prova/)).toBeInTheDocument();
  });
  it("navega para a semana anterior; na atual não há próxima", () => {
    state.week = base; state.weekArg.length = 0;
    render(<TrainingWeekCard patientId="p" />);
    expect(screen.getByRole("button", { name: "Próxima semana" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Semana anterior" }));
    expect(state.weekArg.at(-1)).toBe("2026-11-23");
  });
  it("quem pode define as metas: vazio = sem meta, número fora da faixa não salva", () => {
    state.save.mockClear();
    state.week = { ...base, strength: { done: 0, goal: 3, goal_source: "plano", pct: 0, extra: 0, partial: 0 } };
    render(<TrainingWeekCard patientId="p" />);
    const strength = screen.getByLabelText(/Força \(sessões por semana\)/);
    const cardio = screen.getByLabelText(/Cardio \(minutos por semana\)/);
    expect(strength).toHaveValue(null);
    expect(strength).toHaveAttribute("placeholder", "Do plano: 3");
    fireEvent.change(cardio, { target: { value: "5" } });
    expect(screen.getByRole("button", { name: "Salvar metas" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Cardio: de 10 a 1500");
    fireEvent.change(cardio, { target: { value: "90" } });
    fireEvent.change(strength, { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar metas" }));
    expect(state.save).toHaveBeenCalledWith({ strength: 4, cardio: 90, mobility: null, mobilityChanged: false }, expect.anything());
  });
  it("quem não pode não vê o formulário de metas", () => {
    state.week = { ...base, can_set_goal: false };
    render(<TrainingWeekCard patientId="p" />);
    expect(screen.queryByLabelText(/Força \(sessões por semana\)/)).toBeNull();
  });
});
