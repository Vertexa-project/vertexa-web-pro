import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

const state = vi.hoisted(() => ({ data: null as unknown, error: false, loading: false, days: [] as number[], refetch: vi.fn() }));
vi.mock("@/hooks/useWorkoutHistory", () => ({
  useWorkoutHistory: (_id: string, d: number) => { state.days.push(d); return { data: state.error || state.loading ? undefined : state.data, isLoading: state.loading, isError: state.error, refetch: state.refetch }; },
}));

import { WorkoutHistoryCard } from "./WorkoutHistoryCard";
import { doneText, prescribedText, sessionSummary, setsDiffText, setText } from "@/lib/domain/workoutHistory";
import type { HistorySession, WorkoutHistory } from "@/lib/domain/workoutHistory";

const session = (over: Partial<HistorySession> = {}): HistorySession => ({
  id: "s1", workout_id: "w1", workout_name: "Treino A · Costas", performed_on: "2026-12-15", started_at: "2026-12-15T14:00:00Z", completed_at: "2026-12-15T14:40:00Z", duration_min: 40,
  exercises: [
    { workout_exercise_id: "x1", exercise_name: "Supino reto", prescribed: { sets: 3, reps: 12, load_kg: 20 },
      done: [{ set_index: 1, weight_kg: 20, reps_done: 12 }, { set_index: 2, weight_kg: 22.5, reps_done: 10 }, { set_index: 3, weight_kg: 22.5, reps_done: 8 }], note: "Ombro direito incomodou" },
    { workout_exercise_id: "x2", exercise_name: "Flexão", prescribed: { sets: 3, reps: "8-12", load_kg: null },
      done: [{ set_index: 1, weight_kg: 0, reps_done: 12 }, { set_index: 2, weight_kg: 0, reps_done: 10 }, { set_index: 3, weight_kg: 0, reps_done: 9 }, { set_index: 4, weight_kg: 0, reps_done: 6 }], note: null },
  ], ...over,
});
const history = (sessions: HistorySession[]): WorkoutHistory => ({ days: 30, sessions });

describe("textos do histórico", () => {
  it("prescrito e feito no formato da ficha", () => {
    expect(prescribedText({ sets: 3, reps: 12, load_kg: 20 })).toBe("Prescrito 3 × 12 · 20 kg");
    expect(prescribedText({ sets: 3, reps: "8-12", load_kg: null })).toBe("Prescrito 3 × 8-12");
    expect(prescribedText({ sets: 3, reps: 12, load_kg: 22.5 })).toBe("Prescrito 3 × 12 · 22,5 kg");
    expect(prescribedText(null)).toMatch(/saiu do plano/);
    expect(doneText([{ set_index: 1, weight_kg: 20, reps_done: 12 }, { set_index: 2, weight_kg: 22.5, reps_done: 10 }, { set_index: 3, weight_kg: 22.5, reps_done: 8 }])).toBe("Feito 20 × 12, 22,5 × 10, 22,5 × 8");
    expect(doneText([])).toBe("Nenhuma série marcada");
    expect(setText({ set_index: 1, weight_kg: 0, reps_done: 15 })).toBe("corpo × 15");
  });
  it("diferença de séries em palavras", () => {
    const d = (n: number) => Array.from({ length: n }, (_, i) => ({ set_index: i + 1, weight_kg: 1, reps_done: 1 }));
    expect(setsDiffText({ sets: 3, reps: 12, load_kg: 20 }, d(4))).toBe("1 série extra");
    expect(setsDiffText({ sets: 3, reps: 12, load_kg: 20 }, d(5))).toBe("2 séries extras");
    expect(setsDiffText({ sets: 3, reps: 12, load_kg: 20 }, d(2))).toBe("2 de 3 séries");
    expect(setsDiffText({ sets: 3, reps: 12, load_kg: 20 }, d(3))).toBeNull();
    expect(setsDiffText(null, d(3))).toBeNull();
  });
  it("resumo da sessão", () => {
    expect(sessionSummary(session())).toBe("7 séries · 1 nota · 40 min");
  });
});

describe("WorkoutHistoryCard (ficha, aba Treino)", () => {
  beforeEach(() => { state.error = false; state.loading = false; state.days = []; state.data = history([session()]); state.refetch.mockClear(); });

  it("sem treino registrado pelo app: texto de vazio", () => {
    state.data = history([]);
    render(<WorkoutHistoryCard patientId="p" />);
    expect(screen.getByTestId("wh-empty")).toHaveTextContent("Ainda sem treino registrado pelo app");
    expect(screen.queryByTestId("wh-session")).toBeNull();
  });

  it("mostra a sessão (data, treino, duração) e por exercício o prescrito ao lado do feito", () => {
    render(<WorkoutHistoryCard patientId="p" />);
    expect(screen.getByText("Feito pelo paciente")).toBeInTheDocument();
    const s = screen.getByTestId("wh-session");
    expect(within(s).getByRole("heading")).toHaveTextContent("15/12/2026 · Treino A · Costas");
    expect(screen.getByTestId("wh-summary")).toHaveTextContent("40 min");
    const [supino, flexao] = screen.getAllByTestId("wh-exercise");
    expect(within(supino).getByTestId("wh-prescribed")).toHaveTextContent("Prescrito 3 × 12 · 20 kg");
    expect(within(supino).getByTestId("wh-done")).toHaveTextContent("Feito 20 × 12, 22,5 × 10, 22,5 × 8");
    expect(within(flexao).getByTestId("wh-done")).toHaveTextContent("Feito corpo × 12, corpo × 10, corpo × 9, corpo × 6 (1 série extra)");
  });

  it("a nota do paciente aparece em destaque, só no exercício que tem nota", () => {
    render(<WorkoutHistoryCard patientId="p" />);
    const notes = screen.getAllByTestId("wh-note");
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveTextContent("Nota do paciente: Ombro direito incomodou");
    expect(within(screen.getAllByTestId("wh-exercise")[1]).queryByTestId("wh-note")).toBeNull();
  });

  it("exercício que saiu do plano mostra o feito e avisa que não há prescrição atual", () => {
    state.data = history([session({ exercises: [{ workout_exercise_id: null, exercise_name: "Remada", prescribed: null, done: [{ set_index: 1, weight_kg: 10, reps_done: 10 }], note: null }] })]);
    render(<WorkoutHistoryCard patientId="p" />);
    expect(screen.getByTestId("wh-prescribed")).toHaveTextContent("saiu do plano");
    expect(screen.getByTestId("wh-done")).toHaveTextContent("Feito 10 × 10");
  });

  it("5 sessões à vista e 'Mostrar todos' abre o resto", () => {
    state.data = history(Array.from({ length: 8 }, (_, i) => session({ id: `s${i}`, performed_on: `2026-12-${String(15 - i).padStart(2, "0")}` })));
    render(<WorkoutHistoryCard patientId="p" />);
    expect(screen.getAllByTestId("wh-session")).toHaveLength(5);
    fireEvent.click(screen.getByTestId("wh-more"));
    expect(screen.getAllByTestId("wh-session")).toHaveLength(8);
    expect(screen.getByTestId("wh-more")).toHaveTextContent("Mostrar só os mais recentes");
  });

  it("trocar para 90 dias pede 90 dias", () => {
    render(<WorkoutHistoryCard patientId="p" />);
    expect(state.days[0]).toBe(30);
    fireEvent.click(screen.getByRole("button", { name: "Últimos 90 dias" }));
    expect(state.days[state.days.length - 1]).toBe(90);
    expect(screen.getByRole("button", { name: "Últimos 90 dias" })).toHaveAttribute("aria-pressed", "true");
  });

  it("erro: mensagem e 'Tentar de novo'; carregando: aviso", () => {
    state.error = true;
    const { unmount } = render(<WorkoutHistoryCard patientId="p" />);
    expect(screen.getByText("Não foi possível carregar os treinos feitos.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(state.refetch).toHaveBeenCalled();
    unmount();
    state.error = false; state.loading = true;
    render(<WorkoutHistoryCard patientId="p" />);
    expect(screen.getByText(/Carregando os treinos feitos/)).toBeInTheDocument();
  });

  it("cartões, sem tabela larga (cabe em 390 px)", () => {
    const { container } = render(<WorkoutHistoryCard patientId="p" />);
    expect(container.querySelector("table")).toBeNull();
    expect(container.querySelector("[class*='overflow-x']")).toBeNull();
  });
});
