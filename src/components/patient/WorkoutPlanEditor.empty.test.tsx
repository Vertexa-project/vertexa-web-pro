import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

type Opts = { onSuccess?: () => void; onError?: (e: unknown) => void };
const h = vi.hoisted(() => ({
  save: vi.fn(), draftSave: vi.fn(), discard: vi.fn(),
  stored: null as unknown, canEdit: true,
  saveError: null as unknown,
}));
vi.mock("@/hooks/usePlanMutations", () => ({
  useSaveWorkoutPlan: () => ({ mutate: (i: unknown, o: Opts) => { h.save(i); if (h.saveError) o.onError?.(h.saveError); else o.onSuccess?.(); }, isPending: false }),
}));
vi.mock("@/hooks/useWorkoutPlanDraft", () => ({
  useWorkoutPlanDraft: () => ({ data: h.stored, isSuccess: true, isFetching: false }),
  useSaveWorkoutPlanDraft: () => ({ mutate: (i: unknown, o: Opts) => { h.draftSave(i); o.onSuccess?.(); }, isPending: false }),
  useDiscardWorkoutPlanDraft: () => ({ mutate: (_: unknown, o: Opts) => { h.discard(); o.onSuccess?.(); }, isPending: false }),
}));
vi.mock("@/hooks/useDisciplines", () => ({ useDisciplinePermissions: () => ({ perms: { canEditWorkout: h.canEdit } }) }));
vi.mock("@/hooks/useExerciseLibrary", () => ({ useExerciseLibrary: () => ({ index: new Map(), items: [] }) }));
vi.mock("@/lib/observability/sentry", () => ({ captureException: vi.fn() }));
vi.mock("@/components/exercise/ExerciseMedia", () => ({ ExerciseMedia: () => null }));
vi.mock("@/components/exercise/ExerciseNameInput", () => ({
  ExerciseNameInput: (p: { value: string; onChange: (v: string) => void }) => <input aria-label="Nome do exercício" value={p.value} onChange={(e) => p.onChange(e.target.value)} />,
}));

import { WorkoutPlanEditor } from "./WorkoutPlanEditor";

const patient = { id: "p1", professionals: [{ id: "pr1" }] } as never;
const published = {
  id: "wp", title: "Plano atual", goal: null, is_draft: false, week_blocks: [],
  workouts: [{ id: "w1", letter: "A", name: "Treino A", primary_muscle_group: null, estimated_minutes: null,
    workout_exercises: [{ id: "e1", name: "Supino", muscle_groups: [], sets: 3, reps: 10, load_kg: null, notes: null, rest_seconds: null }] }],
} as never;
const scroll = vi.fn();
const open = (existing: unknown = null, extra: object = {}) => render(<WorkoutPlanEditor patient={patient} existing={existing as never} open onOpenChange={vi.fn()} {...extra} />);
const MSG = "Treino C (Pernas e glúteo) está sem exercícios. Adicione ao menos um ou remova o treino.";

/** Plano novo com o treino A (Supino) e o treino C (Pernas e glúteo) só com linha em branco. */
function fillWithEmptyC() {
  fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Plano 2" } });
  fireEvent.change(screen.getByLabelText("Letra do treino"), { target: { value: "A" } });
  fireEvent.change(screen.getByLabelText("Nome do treino"), { target: { value: "Treino A" } });
  fireEvent.change(screen.getByLabelText("Nome do exercício"), { target: { value: "Supino" } });
  fireEvent.click(screen.getByRole("button", { name: "Adicionar treino" }));
  const letras = screen.getAllByLabelText("Letra do treino");
  const nomes = screen.getAllByLabelText("Nome do treino");
  fireEvent.change(letras[1], { target: { value: "C" } });
  fireEvent.change(nomes[1], { target: { value: "Pernas e glúteo" } });
}

beforeEach(() => {
  for (const f of [h.save, h.draftSave, h.discard, scroll]) f.mockClear();
  h.stored = null; h.canEdit = true; h.saveError = null;
  Element.prototype.scrollIntoView = scroll;
});

describe("WorkoutPlanEditor — treino sem exercício (#2693)", () => {
  it("Salvar plano bloqueia o treino vazio, diz qual é, rola até o cartão, foca o 1º exercício e marca o cartão", () => {
    open();
    fillWithEmptyC();
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" }));
    expect(h.save).not.toHaveBeenCalled();
    const cards = screen.getAllByTestId("cartao-treino");
    expect(cards[0]).not.toHaveAttribute("aria-invalid");
    expect(cards[1]).toHaveAttribute("aria-invalid", "true");
    expect(within(cards[1]).getByRole("alert")).toHaveTextContent(MSG);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.instances[0]).toBe(within(cards[1]).getByRole("alert")); // o alerta fica visível, também no celular
    expect(within(cards[1]).getByLabelText("Nome do exercício")).toHaveFocus();
  });
  it("a marca some quando a pessoa corrige o cartão, e então salva", () => {
    open();
    fillWithEmptyC();
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" }));
    const card = screen.getAllByTestId("cartao-treino")[1];
    fireEvent.change(within(card).getByLabelText("Nome do exercício"), { target: { value: "Agachamento" } });
    expect(screen.getAllByTestId("cartao-treino")[1]).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByText(MSG)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" }));
    expect(h.save).toHaveBeenCalledTimes(1);
  });
  it("ignora linha de exercício sem nome ao salvar", () => {
    open();
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: "Plano" } });
    fireEvent.change(screen.getByLabelText("Nome do treino"), { target: { value: "Treino A" } });
    fireEvent.change(screen.getByLabelText("Nome do exercício"), { target: { value: "Supino" } });
    fireEvent.click(screen.getByRole("button", { name: "Exercício" }));
    fireEvent.click(screen.getByRole("button", { name: "Exercício" }));
    expect(screen.getAllByLabelText("Nome do exercício")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" }));
    expect(h.save).toHaveBeenCalledTimes(1);
    expect((h.save.mock.calls[0][0] as { workouts: { exercises: unknown[] }[] }).workouts[0].exercises).toHaveLength(1);
  });
  it("EMPTY_WORKOUT vindo do servidor vira a mesma mensagem, no cartão certo", () => {
    h.saveError = { message: "EMPTY_WORKOUT", details: "C|Pernas e glúteo" };
    open();
    fillWithEmptyC();
    // o cliente já barra o vazio; para exercitar o caminho do servidor, preenche o exercício e simula a recusa do banco
    fireEvent.change(within(screen.getAllByTestId("cartao-treino")[1]).getByLabelText("Nome do exercício"), { target: { value: "Agachamento" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" }));
    expect(h.save).toHaveBeenCalledTimes(1);
    expect(within(screen.getAllByTestId("cartao-treino")[1]).getByRole("alert")).toHaveTextContent(MSG);
    expect(screen.getAllByTestId("cartao-treino")[1]).toHaveAttribute("aria-invalid", "true");
  });
});

describe("WorkoutPlanEditor — Salvar rascunho do plano publicado (#2693)", () => {
  it("rodapé: Cancelar · Salvar rascunho · Salvar plano, e a descrição nova", () => {
    open(published);
    const names = within(screen.getByRole("button", { name: "Salvar plano" }).parentElement as HTMLElement).getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["Cancelar", "Salvar rascunho", "Salvar plano"]);
    expect(screen.getByText("Este plano já está publicado. Salvar rascunho guarda sem mudar o que o paciente vê; Salvar plano publica na hora.")).toBeInTheDocument();
  });
  it("sem plano publicado, ou com rascunho da IA, não há Salvar rascunho", () => {
    const { unmount } = open(null);
    expect(screen.queryByRole("button", { name: "Salvar rascunho" })).toBeNull();
    unmount();
    const { unmount: u2 } = open({ ...(published as object), is_draft: true });
    expect(screen.queryByRole("button", { name: "Salvar rascunho" })).toBeNull();
    u2();
    const ai = { id: "d", kind: "treino", payload: { kind: "treino", title: "IA", goal: "g", workouts: [] }, status: "pendente", mode: "demo", created_at: "x", patient_type: "a", patient_type_label: "A" };
    open(published, { draft: ai });
    expect(screen.queryByRole("button", { name: "Salvar rascunho" })).toBeNull();
  });
  it("guarda treino vazio e ignora linha sem nome, pela RPC de rascunho e SEM chamar o salvar de verdade", () => {
    open(published);
    fireEvent.click(screen.getByRole("button", { name: "Adicionar treino" }));
    fireEvent.change(screen.getAllByLabelText("Nome do treino")[1], { target: { value: "Pernas" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Exercício" })[0]); // linha em branco extra no treino A
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    expect(h.save).not.toHaveBeenCalled();
    expect(h.draftSave).toHaveBeenCalledTimes(1);
    const p = h.draftSave.mock.calls[0][0] as { title: string; workouts: { name: string; exercises: { name: string }[] }[] };
    expect(p.title).toBe("Plano atual");
    expect(p.workouts.map((w) => [w.name, w.exercises.length])).toEqual([["Treino A", 1], ["Pernas", 0]]);
  });
  it("exige só o título", () => {
    open(published);
    fireEvent.change(screen.getByLabelText("Título"), { target: { value: " " } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    expect(h.draftSave).not.toHaveBeenCalled();
    expect(screen.getByText("Dê um título ao plano.")).toBeInTheDocument();
  });
  it("Salvar plano no publicado também bloqueia o treino vazio", () => {
    open(published);
    fireEvent.click(screen.getByRole("button", { name: "Adicionar treino" }));
    fireEvent.change(screen.getAllByLabelText("Letra do treino")[1], { target: { value: "C" } });
    fireEvent.change(screen.getAllByLabelText("Nome do treino")[1], { target: { value: "Pernas e glúteo" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" }));
    expect(h.save).not.toHaveBeenCalled();
    expect(screen.getAllByTestId("cartao-treino")[1]).toHaveAttribute("aria-invalid", "true");
  });
  it("com rascunho guardado: carrega o rascunho, mostra a faixa e Descartar volta ao publicado", () => {
    h.stored = {
      saved_at: "2026-12-09T17:05:00Z", saved_by_name: "Edu Treinador", based_on_plan: "wp",
      payload: { title: "Plano em edição", goal: null, weekBlocks: [], workouts: [{ letter: "B", name: "Costas", primary_muscle_group: null, estimated_minutes: null, exercises: [{ name: "Remada", muscle_groups: [], sets: 3, reps: 10, load_kg: null }] }] },
    };
    open(published);
    expect(screen.getByLabelText("Título")).toHaveValue("Plano em edição");
    expect(screen.getByDisplayValue("Costas")).toBeInTheDocument();
    expect(screen.getByTestId("rascunho-guardado")).toHaveTextContent("Rascunho salvo em 09/12 14:05 por Edu Treinador. O paciente ainda vê a versão publicada.");
    fireEvent.click(screen.getByRole("button", { name: "Descartar rascunho" }));
    expect(h.discard).not.toHaveBeenCalled(); // pede confirmação
    fireEvent.click(screen.getByRole("button", { name: "Sim, descartar" }));
    expect(h.discard).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Título")).toHaveValue("Plano atual");
    expect(screen.queryByTestId("rascunho-guardado")).toBeNull();
  });
  it("sem rascunho guardado não há faixa", () => {
    open(published);
    expect(screen.queryByTestId("rascunho-guardado")).toBeNull();
  });
});
