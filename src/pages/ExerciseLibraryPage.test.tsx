import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

import { UNCLASSIFIED, type ExerciseLibraryItem } from "@/lib/domain/exerciseLibrary";

const state = vi.hoisted(() => ({ canEdit: true, save: vi.fn() }));
const mk = (over: Partial<ExerciseLibraryItem>): ExerciseLibraryItem => ({
  id: "x", name: "X", groupKey: "g", groupLabel: "G", groupOrder: 0, sortOrder: 0, aliases: [], muscleGroups: [], mediaUrl: "", gifUrl: "", ...UNCLASSIFIED, ...over,
});
const items = [
  mk({ id: "peito_supino", name: "Supino reto", groupKey: "peito", groupLabel: "Peito", modality: "forca", primaryMuscle: "chest", secondaryMuscles: ["triceps"], equipment: "halteres", movementPattern: "empurrar_horizontal", status: "classificado" }),
  mk({ id: "biceps_scott", name: "Rosca Scott", groupKey: "biceps", groupLabel: "Bíceps", groupOrder: 1, modality: "forca", primaryMuscle: "biceps", status: "pendente" }),
  mk({ id: "mob_quadril", name: "Quadril 90/90", groupKey: "mobilidade", groupLabel: "Mobilidade", groupOrder: 2, modality: "mobilidade", equipment: "colchonete", movementPattern: "mobilidade", mobilityRegions: ["quadril"], status: "classificado" }),
];
vi.mock("@/hooks/useExerciseLibrary", () => ({ useExerciseLibrary: () => ({ items, isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useExerciseLibraryEdit", () => ({ useCanEditExerciseLibrary: () => state.canEdit }));
vi.mock("@/hooks/useExerciseClassification", () => ({ useUpdateExerciseClassification: () => ({ mutate: state.save, isPending: false, isError: false }) }));
vi.mock("@/components/exercise/ExerciseMedia", () => ({ ExerciseMedia: () => <span data-testid="media" /> }));

import { ExerciseLibraryPage } from "./ExerciseLibraryPage";

const cards = () => screen.getAllByTestId(/^exercicio-/).map((e) => e.getAttribute("data-testid"));
const pick = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("ExerciseLibraryPage (cartão 2055)", () => {
  it("lista tudo e mostra a contagem de pendentes", () => {
    render(<ExerciseLibraryPage />);
    expect(cards()).toHaveLength(3);
    expect(screen.getByRole("button", { name: /Pendentes de classificação/ })).toHaveTextContent("1");
  });
  it("filtra por modalidade, músculo, equipamento e região", () => {
    render(<ExerciseLibraryPage />);
    pick(/Modalidade/, "mobilidade");
    expect(cards()).toEqual(["exercicio-mob_quadril"]);
    pick(/Modalidade/, "todas");
    pick(/Músculo/, "triceps");
    expect(cards()).toEqual(["exercicio-peito_supino"]);
    pick(/Músculo/, "todos");
    pick(/Equipamento/, "colchonete");
    expect(cards()).toEqual(["exercicio-mob_quadril"]);
    pick(/Equipamento/, "todos");
    pick(/Região de mobilidade/, "quadril");
    expect(cards()).toEqual(["exercicio-mob_quadril"]);
  });
  it("a lista de pendentes de classificação mostra só o que falta", () => {
    render(<ExerciseLibraryPage />);
    fireEvent.click(screen.getByRole("button", { name: /Pendentes de classificação/ }));
    expect(cards()).toEqual(["exercicio-biceps_scott"]);
    expect(within(screen.getByTestId("exercicio-biceps_scott")).getByText("Pendente")).toBeInTheDocument();
  });
  it("abre o exercício com a classificação e a versão", () => {
    render(<ExerciseLibraryPage />);
    fireEvent.click(screen.getByTestId("exercicio-peito_supino"));
    const dlg = within(screen.getByRole("dialog"));
    expect(dlg.getByText(/Peito · versão 1/)).toBeInTheDocument();
    expect(dlg.getByText("Empurrar (horizontal)")).toBeInTheDocument();
    expect(dlg.getByText("Halteres")).toBeInTheDocument();
    expect(dlg.getByText("Classificado")).toBeInTheDocument();
  });
  it("quem pode edita a classificação e salva pela RPC; quem não pode não vê o botão", () => {
    state.canEdit = true;
    state.save.mockClear();
    const { unmount } = render(<ExerciseLibraryPage />);
    fireEvent.click(screen.getByTestId("exercicio-biceps_scott"));
    const dlg = within(screen.getByRole("dialog"));
    expect(dlg.getByText("Pendente de classificação")).toBeInTheDocument();
    fireEvent.click(dlg.getByRole("button", { name: "Editar classificação" }));
    fireEvent.change(dlg.getByLabelText(/Equipamento/), { target: { value: "barra" } });
    fireEvent.change(dlg.getByLabelText(/Padrão de movimento/), { target: { value: "isolador" } });
    fireEvent.click(dlg.getByRole("button", { name: "Salvar classificação" }));
    expect(state.save).toHaveBeenCalledWith(expect.objectContaining({ id: "biceps_scott", modality: "forca", primaryMuscle: "biceps", equipment: "barra", movementPattern: "isolador" }), expect.anything());
    unmount();
    state.canEdit = false;
    render(<ExerciseLibraryPage />);
    fireEvent.click(screen.getByTestId("exercicio-biceps_scott"));
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: "Editar classificação" })).toBeNull();
  });
});
