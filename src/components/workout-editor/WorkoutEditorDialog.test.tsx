import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

import { buildEditorIndex, prepareLibrary } from "@/lib/domain/workoutEditor";
import { sampleLibrary, suggestLibrary } from "@/lib/domain/workoutEditor.testdata";
import type { Keyword } from "@/lib/domain/workoutSuggest";

type Opts = { onSuccess?: () => void; onError?: (e: unknown) => void };
const lib = sampleLibrary();
const sugLib = suggestLibrary();
const KW: Keyword[] = [{ keyword: "costas", groups: ["Costas"] }, { keyword: "biceps", groups: ["Bíceps"] }, { keyword: "peito", groups: ["Peito"] }, { keyword: "posterior de coxa", groups: ["Posterior"] }];
const h = vi.hoisted(() => ({
  save: vi.fn(), draftSave: vi.fn(), discard: vi.fn(), stored: null as unknown, canEdit: true, saveError: null as unknown,
  suggest: false, history: new Map<string, number>(), events: vi.fn(),
}));
vi.mock("@/hooks/useEditorLibrary", () => ({
  useEditorLibrary: () => {
    const l = h.suggest ? sugLib : lib;
    return { items: l, prepared: prepareLibrary(l), index: buildEditorIndex(l), byId: new Map(l.map((i) => [i.id, i])), isSuccess: true, isError: false };
  },
}));
vi.mock("@/hooks/useWorkoutSuggest", () => ({
  useMuscleKeywords: () => (h.suggest ? KW : []),
  useSuggestHistory: () => h.history,
  useSuggestionEvents: () => h.events,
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
vi.mock("@/lib/observability/sentry", () => ({ captureException: vi.fn() }));

import { WorkoutEditorDialog } from "./WorkoutEditorDialog";

const patient = { id: "p1", professionals: [{ id: "pr1" }] } as never;
const published = {
  id: "wp", title: "Plano atual", goal: null, is_draft: false, week_blocks: [{ kind: "cardio", name: "Caminhada", times_per_week: 3, duration_seconds: 1800 }],
  workouts: [{ id: "w1", letter: "A", name: "Treino A", primary_muscle_group: null, estimated_minutes: 60,
    workout_exercises: [{ id: "e1", name: "Supino reto com barra", muscle_groups: ["chest"], sets: 3, reps: 10, load_kg: null, notes: "Cotovelos a 45°", rest_seconds: 75, order_index: 0, gif_url: null, workout_id: "w1" }] }],
} as never;
const open = (existing: unknown = null, extra: object = {}) => render(<WorkoutEditorDialog patient={patient} existing={existing as never} open onOpenChange={vi.fn()} {...extra} />);
const item = (name: string) => within(screen.getByRole("list", { name: "Exercícios da biblioteca" })).getByRole("button", { name: new RegExp(`^(Adicionar|Remover) ${name}$`) });
const cards = () => screen.queryAllByTestId("exercise-card");
const type = (label: string, value: string, i = 0) => fireEvent.change(screen.getAllByLabelText(label)[i], { target: { value } });

beforeEach(() => { for (const f of [h.save, h.draftSave, h.discard, h.events]) f.mockClear(); h.suggest = false; h.history = new Map(); h.stored = null; h.canEdit = true; h.saveError = null; });

describe("editor de treino em duas colunas", () => {
  it("clicar adiciona com os padrões e ✓; clicar de novo remove; avisa 'Adicionado ao treino A'", () => {
    open();
    expect(item("Leg press 45°")).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(item("Leg press 45°"));
    expect(item("Leg press 45°")).toHaveAttribute("aria-pressed", "true");
    expect(item("Leg press 45°").querySelector(".lucide-check")).not.toBeNull();
    expect(screen.getByTestId("toast")).toHaveTextContent("Adicionado ao treino A");
    expect(cards()).toHaveLength(1);
    expect(within(cards()[0]).getByTestId("set-warmup")).toHaveTextContent("Aquecimento");
    expect(within(cards()[0]).getByLabelText("Válidas: repetições")).toHaveValue("8-12");
    expect(within(cards()[0]).getByLabelText("RIR")).toHaveValue("1-2");
    expect(within(cards()[0]).getByLabelText("Intervalo em segundos")).toHaveValue(90);
    expect(screen.getByTestId("workout-groups")).toHaveTextContent("Quadríceps");
    expect(screen.getByTestId("workout-summary")).toHaveTextContent("1 exercício");
    expect(screen.getByTestId("workout-summary")).toHaveTextContent("3 séries válidas");
    fireEvent.click(item("Leg press 45°"));
    expect(cards()).toHaveLength(0);
    expect(screen.getByTestId("toast")).toHaveTextContent("Removido do treino A");
    expect(screen.getByTestId("treino-vazio")).toBeInTheDocument();
  });

  it("Cancelar com mudança pede confirmação; sem mudança fecha direto (D181)", () => {
    const close = vi.fn();
    const { unmount } = render(<WorkoutEditorDialog patient={patient} existing={null} open onOpenChange={close} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(close).toHaveBeenCalledWith(false);
    unmount(); close.mockClear();
    render(<WorkoutEditorDialog patient={patient} existing={null} open onOpenChange={close} />);
    fireEvent.click(item("Leg press 45°"));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByText("Sair sem salvar?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continuar editando" }));
    expect(close).not.toHaveBeenCalled();
    expect(cards()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(screen.getByRole("button", { name: "Sair sem salvar" }));
    expect(close).toHaveBeenCalledWith(false);
  });

  it("trocar de aba atualiza os ✓ e cada treino tem a sua lista", () => {
    open();
    fireEvent.click(item("Supino reto com barra"));
    fireEvent.click(screen.getByRole("button", { name: "+ Treino" }));
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(item("Supino reto com barra")).toHaveAttribute("aria-pressed", "false"); // treino B está vazio
    expect(screen.getByLabelText("Letra do treino")).toHaveValue("B");
    fireEvent.click(item("Supino reto com barra")); // o mesmo exercício em dois treinos
    fireEvent.click(screen.getAllByRole("tab")[0]);
    expect(item("Supino reto com barra")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("tab")[0]).toHaveTextContent("1");
  });

  it("digitar na busca limpa o filtro de grupo e busca na biblioteca toda; grupo e equipamento somam", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Peito" }));
    expect(screen.getAllByTestId("library-item")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Costas" }));
    expect(screen.getAllByTestId("library-item")).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "Polia" }));
    expect(screen.getAllByTestId("library-item")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText("Buscar exercício"), { target: { value: "quadriceps" } });
    expect(screen.getByRole("button", { name: "Peito" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Polia" })).toHaveAttribute("aria-pressed", "true"); // equipamento continua
    fireEvent.click(screen.getByRole("button", { name: "Polia" }));
    expect(screen.getAllByTestId("library-item").map((b) => b.textContent)).toEqual([expect.stringContaining("Agachamento livre"), expect.stringContaining("Leg press"), expect.stringContaining("Cadeira extensora")]);
    fireEvent.change(screen.getByLabelText("Buscar exercício"), { target: { value: "leg" } });
    expect(screen.getAllByTestId("library-item")).toHaveLength(3);
  });

  it("monta um treino de 7 exercícios só clicando: 7 cliques na biblioteca e 1 para salvar (nenhum campo digitado além do nome)", () => {
    open();
    type("Título", "Plano novo");
    type("Nome do treino", "Treino A");
    const picks = ["Supino reto com barra", "Supino inclinado com halteres", "Crucifixo máquina", "Puxada frontal aberta na polia", "Rosca direta com barra", "Tríceps corda na polia", "Leg press 45°"];
    let clicks = 0;
    for (const p of picks) { fireEvent.click(item(p)); clicks += 1; }
    expect(cards()).toHaveLength(7);
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" })); clicks += 1;
    expect(clicks).toBe(8);
    expect(h.save).toHaveBeenCalledTimes(1);
    const input = h.save.mock.calls[0][0] as { workouts: { exercises: unknown[]; primary_muscle_group: string }[] };
    expect(input.workouts[0].exercises).toHaveLength(7);
    expect(input.workouts[0].primary_muscle_group).toBe("Peito, Costas, Bíceps, Tríceps, Quadríceps");
  });

  it("Salvar plano chama a gravação nova com set_plan, rir e library_id; sets = válidas + última, reps = a 1ª válida", () => {
    open();
    type("Título", "Plano");
    type("Nome do treino", "Peito");
    fireEvent.click(item("Supino reto com barra"));
    const card = cards()[0];
    fireEvent.click(within(card).getByRole("button", { name: "+ Última" }));
    fireEvent.change(within(card).getByLabelText("Técnica da última série"), { target: { value: "dropset" } });
    fireEvent.change(within(card).getByLabelText("Carga (kg)"), { target: { value: "40" } });
    fireEvent.change(within(card).getByLabelText("Instrução do exercício"), { target: { value: "Controle a descida" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" }));
    const input = h.save.mock.calls[0][0] as { patientId: string; title: string; workouts: { letter: string; exercises: Record<string, unknown>[] }[] };
    expect(input).toMatchObject({ patientId: "p1", title: "Plano" });
    expect(input.workouts[0].exercises[0]).toMatchObject({
      name: "Supino reto com barra", library_id: "peito_supino-barra", sets: 4, reps: 8, load_kg: 40, rir: "1-2", rest_seconds: 90, notes: "Controle a descida",
      set_plan: [{ type: "warmup", count: 1, reps: "12-15" }, { type: "working", count: 3, reps: "8-12" }, { type: "last", count: 1, reps: "10-12", technique: "dropset" }],
    });
  });

  it("treino com nome e sem exercício bloqueia o Salvar plano, diz qual é e leva até ele", () => {
    open();
    type("Título", "Plano");
    type("Nome do treino", "Peito");
    fireEvent.click(item("Supino reto com barra"));
    fireEvent.click(screen.getByRole("button", { name: "+ Treino" }));
    type("Nome do treino", "Pernas e glúteo");
    fireEvent.click(screen.getAllByRole("tab")[0]); // sai do C e volta pelo erro
    fireEvent.change(screen.getByLabelText("Letra do treino"), { target: { value: "A" } });
    fireEvent.click(screen.getAllByRole("tab")[1]);
    fireEvent.change(screen.getByLabelText("Letra do treino"), { target: { value: "C" } });
    fireEvent.click(screen.getAllByRole("tab")[0]);
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" }));
    expect(h.save).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Treino C (Pernas e glúteo) está sem exercícios. Adicione ao menos um ou remova o treino.");
    expect(screen.getByLabelText("Nome do treino")).toHaveValue("Pernas e glúteo"); // a aba aberta é a do C
    expect(screen.getByTestId("treino-vazio")).toBeInTheDocument();
  });

  it("EMPTY_WORKOUT vindo do servidor vira a mesma mensagem, na aba certa", () => {
    h.saveError = { message: "EMPTY_WORKOUT", details: "A|Treino A" };
    open(published);
    fireEvent.click(screen.getByRole("button", { name: "+ Treino" }));
    fireEvent.click(screen.getAllByRole("tab")[0]);
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" }));
    expect(h.save).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toHaveTextContent("Treino A está sem exercícios. Adicione ao menos um ou remova o treino.");
  });

  it("no plano publicado o rodapé é Cancelar · Salvar rascunho · Salvar plano; sem publicado ou com rascunho da IA não há Salvar rascunho", () => {
    const { unmount } = open(published);
    const names = within(screen.getByRole("button", { name: "Salvar plano" }).parentElement as HTMLElement).getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["Cancelar", "Salvar rascunho", "Salvar plano"]);
    unmount();
    const r = open(null);
    expect(screen.queryByRole("button", { name: "Salvar rascunho" })).toBeNull();
    r.unmount();
    open({ ...(published as object), is_draft: true });
    expect(screen.queryByRole("button", { name: "Salvar rascunho" })).toBeNull();
  });

  it("Salvar rascunho e Ctrl+S chamam a RPC de rascunho (e não a gravação do plano); treino vazio é aceito no rascunho", () => {
    open(published);
    fireEvent.click(screen.getByRole("button", { name: "+ Treino" }));
    type("Nome do treino", "Pernas");
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    expect(h.save).not.toHaveBeenCalled();
    expect(h.draftSave).toHaveBeenCalledTimes(1);
    const p = h.draftSave.mock.calls[0][0] as { title: string; workouts: { name: string; exercises: unknown[] }[] };
    expect(p.title).toBe("Plano atual");
    expect(p.workouts.map((w) => [w.name, w.exercises.length])).toEqual([["Treino A", 1], ["Pernas", 0]]);
    fireEvent.keyDown(screen.getByLabelText("Título"), { key: "s", ctrlKey: true });
    expect(h.draftSave).toHaveBeenCalledTimes(2);
    expect(h.save).not.toHaveBeenCalled();
  });

  it("Ctrl+S sem título não grava; a mensagem pede o título", () => {
    open(published);
    type("Título", " ");
    fireEvent.keyDown(screen.getByLabelText("Título"), { key: "s", ctrlKey: true });
    expect(h.draftSave).not.toHaveBeenCalled();
    expect(screen.getByText("Dê um título ao plano.")).toBeInTheDocument();
  });

  it("plano antigo: casa pelo nome, mantém instrução e intervalo, mostra o que não casou como 'fora da biblioteca' e preserva os blocos da semana", () => {
    open({
      ...(published as object),
      workouts: [{ id: "w1", letter: "A", name: "Treino A", primary_muscle_group: null, estimated_minutes: null, workout_exercises: [
        { id: "e1", name: "supino reto com barra", muscle_groups: ["chest"], sets: 3, reps: 10, load_kg: null, notes: "Cotovelos a 45°", rest_seconds: 75, order_index: 0, gif_url: null, workout_id: "w1" },
        { id: "e2", name: "Exercício que ninguém conhece", muscle_groups: ["lats"], sets: 2, reps: 15, load_kg: 10, notes: null, rest_seconds: null, order_index: 1, gif_url: null, workout_id: "w1" },
      ] }],
    });
    expect(item("Supino reto com barra")).toHaveAttribute("aria-pressed", "true");
    const [a, free] = cards();
    expect(within(a).getByLabelText("Instrução do exercício")).toHaveValue("Cotovelos a 45°");
    expect(within(a).getByLabelText("Intervalo em segundos")).toHaveValue(75);
    expect(within(free).getByText("Fora da biblioteca")).toBeInTheDocument();
    expect(within(free).getByLabelText("Nome do exercício")).toHaveValue("Exercício que ninguém conhece");
    expect(within(free).getByLabelText("Carga (kg)")).toHaveValue("10");
    expect(screen.getByTestId("workout-groups")).toHaveTextContent(/Peito.*Costas/);
    expect(screen.getByTestId("blocos-semana-aviso")).toHaveTextContent("1 bloco da semana toda");
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" }));
    const saved = (h.save.mock.calls[0][0] as { weekBlocks: unknown[] });
    expect(saved.weekBlocks).toHaveLength(1);
  });

  it("'Adicionar exercício fora da biblioteca' abre a linha livre neste treino e ela vai ao banco sem library_id", () => {
    open();
    type("Título", "P");
    type("Nome do treino", "A");
    fireEvent.click(screen.getByRole("button", { name: /Adicionar exercício fora da biblioteca/ }));
    const card = cards()[0];
    fireEvent.change(within(card).getByLabelText("Nome do exercício"), { target: { value: "Remada no TRX" } });
    fireEvent.change(within(card).getByLabelText("Grupo muscular"), { target: { value: "Costas" } });
    expect(screen.getByTestId("workout-groups")).toHaveTextContent("Costas");
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" }));
    const ex = (h.save.mock.calls[0][0] as { workouts: { exercises: Record<string, unknown>[] }[] }).workouts[0].exercises[0];
    expect(ex).toMatchObject({ name: "Remada no TRX", library_id: null, muscle_groups: ["lats"] });
  });

  it("mobilidade e cardio entram como blocos e nunca somam séries de força", () => {
    open();
    fireEvent.click(item("Supino reto com barra"));
    fireEvent.click(item("Gato-camelo"));
    fireEvent.click(item("Bicicleta ergométrica"));
    expect(screen.getAllByTestId("block-row")).toHaveLength(2);
    expect(screen.getByTestId("workout-summary")).toHaveTextContent("3 séries válidas");
    expect(screen.getByTestId("workout-summary")).toHaveTextContent("2 blocos");
    expect(screen.getByTestId("workout-groups")).toHaveTextContent("Peito");
    expect(screen.getByTestId("workout-groups")).not.toHaveTextContent("Mobilidade");
  });

  it("com rascunho guardado: carrega o rascunho, mostra a faixa e Descartar volta ao publicado", () => {
    h.stored = {
      saved_at: "2026-12-09T17:05:00Z", saved_by_name: "Edu Treinador", based_on_plan: "wp",
      payload: { title: "Plano em edição", goal: null, weekBlocks: [], workouts: [{ letter: "B", name: "Costas", primary_muscle_group: null, estimated_minutes: null, exercises: [{ name: "Remada baixa na polia", muscle_groups: [], sets: 3, reps: 10, load_kg: null }] }] },
    };
    open(published);
    expect(screen.getByLabelText("Título")).toHaveValue("Plano em edição");
    expect(screen.getByDisplayValue("Costas")).toBeInTheDocument();
    expect(screen.getByTestId("rascunho-guardado")).toHaveTextContent("Rascunho salvo em 09/12 14:05 por Edu Treinador. O paciente ainda vê a versão publicada.");
    fireEvent.click(screen.getByRole("button", { name: "Descartar rascunho" }));
    expect(h.discard).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sim, descartar" }));
    expect(h.discard).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Título")).toHaveValue("Plano atual");
    expect(screen.queryByTestId("rascunho-guardado")).toBeNull();
  });

  it("avisa depois de salvar (onSaved) e leva o alerta do treino vazio para a área visível", () => {
    const onSaved = vi.fn();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const r = open(published, { onSaved });
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    expect(onSaved).toHaveBeenLastCalledWith("Rascunho guardado. O paciente continua vendo a versão publicada.");
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" }));
    expect(onSaved).toHaveBeenLastCalledWith("Plano salvo. O paciente já vê esta versão no app.");
    r.unmount();
    open(null, { onSaved });
    type("Título", "P");
    type("Nome do treino", "Pernas");
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Treino A (Pernas) está sem exercícios");
    expect(scroll).toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledTimes(2); // nada foi salvo
  });

  it("quem não tem a disciplina vê o motivo e não salva", () => {
    h.canEdit = false;
    open(published);
    expect(screen.getByRole("button", { name: "Salvar plano" })).toBeDisabled();
    expect(screen.getByRole("note")).toBeInTheDocument();
  });
});


describe("caixa de sugestão pelo nome do treino (#2695)", () => {
  const box = () => screen.queryByTestId("sugestao");
  const names = () => within(box() as HTMLElement).getAllByRole("listitem").map((li) => li.querySelector(".font-semibold")?.textContent);
  const nameIt = (v: string) => { h.suggest = true; open(); type("Título", "Plano"); type("Nome do treino", v); };

  it("'Costas e bíceps' mostra o detectado, costas primeiro (multiarticular antes do isolado) e filtra a biblioteca pelos mesmos grupos", () => {
    nameIt("Costas e bíceps");
    expect(box()).toHaveTextContent(/Detectado no nome:\s*Costas\s*Bíceps/);
    expect(names()).toEqual(["Puxada frontal aberta na polia", "Puxada com triângulo na polia", "Remada baixa na polia", "Remada curvada com barra", "Rosca direta com barra", "Rosca martelo com halteres", "Rosca inclinada com halteres", "Rosca na máquina"]);
    expect(within(box() as HTMLElement).getByRole("button", { name: "Adicionar todos (8)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Costas" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Bíceps" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Peito" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getAllByTestId("library-item").every((b) => /Costas|Bíceps/.test(b.textContent ?? ""))).toBe(true);
    expect(cards()).toHaveLength(0); // nada entra sem clique
    expect(h.events).toHaveBeenCalledWith({ kind: "shown", n: 8 });
  });

  it("nome sem grupo reconhecido: a caixa não aparece e a biblioteca não é filtrada", () => {
    nameIt("Treino do domingo");
    expect(box()).toBeNull();
    expect(screen.getByRole("button", { name: "Costas" })).toHaveAttribute("aria-pressed", "false");
    expect(h.events).not.toHaveBeenCalled();
  });

  it("Adicionar todos (N) põe tudo no fim do treino com o aviso e conta como 'added_all'; a caixa passa a dizer que já está tudo", () => {
    nameIt("Costas e bíceps");
    fireEvent.click(screen.getByRole("button", { name: "Adicionar todos (8)" }));
    expect(cards()).toHaveLength(8);
    expect(screen.getByTestId("toast")).toHaveTextContent("Sugestão adicionada ao treino A");
    expect(box()).toHaveTextContent("Tudo que sugerimos já está no treino.");
    expect(h.events).toHaveBeenCalledWith({ kind: "added_all", n: 8 });
    expect(screen.getByTestId("workout-groups")).toHaveTextContent(/Costas.*Bíceps/);
  });

  it("item a item: + Adicionar entra no treino, some da sugestão e o botão 'Adicionar todos' encolhe", () => {
    nameIt("Costas e bíceps");
    fireEvent.click(within(box() as HTMLElement).getByRole("button", { name: "Adicionar Remada baixa na polia" }));
    expect(cards()).toHaveLength(1);
    expect(screen.getByTestId("toast")).toHaveTextContent("Adicionado ao treino A");
    expect(names()).not.toContain("Remada baixa na polia");
    expect(within(box() as HTMLElement).getByRole("button", { name: "Adicionar todos (7)" })).toBeInTheDocument();
    expect(h.events).toHaveBeenCalledWith({ kind: "added", libraryId: "c3" });
    fireEvent.click(within(box() as HTMLElement).getByRole("button", { name: "Adicionar todos (7)" }));
    expect(cards()).toHaveLength(8);
  });

  it("Trocar lista só o mesmo padrão fora do treino (outro equipamento antes), troca no lugar e registra 'swapped'", () => {
    nameIt("Costas");
    fireEvent.click(screen.getByRole("button", { name: "Trocar Puxada frontal aberta na polia" }));
    const alts = within(screen.getByTestId("alternativas")).getAllByRole("button").map((b) => b.textContent);
    expect(alts).toEqual(["Barra fixa pronada · Peso corporal"]); // puxar_vertical fora da caixa e do treino (pulldown e triângulo já estão na caixa)
    fireEvent.click(within(screen.getByTestId("alternativas")).getByRole("button", { name: /Barra fixa pronada/ }));
    expect(names()?.[0]).toBe("Barra fixa pronada");
    expect(names()).not.toContain("Puxada frontal aberta na polia");
    expect(h.events).toHaveBeenCalledWith({ kind: "swapped", libraryId: "c7", fromLibraryId: "c1" });
    fireEvent.click(within(box() as HTMLElement).getByRole("button", { name: "Adicionar Barra fixa pronada" }));
    expect(cards()).toHaveLength(1);
  });

  it("o que já está no treino não aparece nas alternativas", () => {
    nameIt("Costas");
    fireEvent.click(within(screen.getByRole("list", { name: "Exercícios da biblioteca" })).getByRole("button", { name: "Adicionar Barra fixa pronada" }));
    fireEvent.click(screen.getByRole("button", { name: "Trocar Puxada frontal aberta na polia" }));
    expect(within(screen.getByTestId("alternativas")).queryByRole("button", { name: /Barra fixa/ })).toBeNull();
    expect(screen.getByTestId("alternativas")).toHaveTextContent("Sem outra opção");
  });

  it("histórico do profissional passa na frente e a fonte avisa", () => {
    h.history = new Map([["c6", 5]]);
    nameIt("Costas");
    expect(names()?.[names().length - 1]).toBe("Pulldown com corda"); // usado, mas isolado: depois dos multiarticulares
    expect(box()).toHaveTextContent("Baseado nos exercícios que você mais usa");
  });

  it("Salvar plano registra o tempo de montagem (saved, em ms) e quantos exercícios", () => {
    nameIt("Costas e bíceps");
    fireEvent.click(screen.getByRole("button", { name: "Adicionar todos (8)" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" }));
    const saved = h.events.mock.calls.map((c) => c[0]).find((e: { kind: string }) => e.kind === "saved");
    expect(saved).toMatchObject({ kind: "saved", n: 8 });
    expect(saved.ms).toBeGreaterThanOrEqual(0);
  });
});
