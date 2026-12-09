import { readFileSync } from "node:fs";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { readDemo } from "../../../../supabase/functions/_shared/docread/demo";
import { attachMatches, initConference, matchWorkout, type ConferenceState } from "@/lib/domain/docImport";
import { UNCLASSIFIED, type ExerciseLibraryItem } from "@/lib/domain/exerciseLibrary";
import { ConferencePanel } from "./ConferencePanel";

const pages: string[] = JSON.parse(readFileSync(`${__dirname}/../../../../supabase/functions/_shared/docread/fixtures/treino-superiores-inferiores.json`, "utf8"));
const item = (id: string, name: string, groupLabel: string, aliases: string[] = []): ExerciseLibraryItem => ({
  id, name, groupKey: groupLabel, groupLabel, groupOrder: 0, sortOrder: 0, aliases, muscleGroups: [], mediaUrl: "", gifUrl: "", ...UNCLASSIFIED,
});
const LIBRARY = [
  item("a", "Supino inclinado com halteres", "Peito"),
  item("b", "Remada baixa na polia", "Costas", ["Remada baixa sentada na polia"]),
  item("c", "Supino reto com halteres", "Peito"),
];
const result = readDemo({ kind: "treino", pages, isImage: false, patientName: null, today: "2026-11-16" });

function setup(state?: ConferenceState) {
  const onChange = vi.fn();
  const st = state ?? attachMatches(initConference(result), matchWorkout(result, LIBRARY));
  render(
    <ConferencePanel
      kind="treino" result={result} state={st} onChange={onChange} today="2026-11-16" fileName="treino.pdf" previewUrl={null} isImage={false}
      library={LIBRARY} busy={false} error={null} confirmLabel="Confirmar" onConfirm={vi.fn()} onDiscard={vi.fn()}
    />,
  );
  return { onChange };
}

describe("Conferência do treino — divisões e biblioteca", () => {
  it("mostra as divisões lidas com a quantidade de exercícios", () => {
    setup();
    const div = screen.getByTestId("conf-divisoes");
    expect(div.textContent).toContain("2 divisões no documento");
    expect(div.textContent).toContain("Superiores (3)");
    expect(div.textContent).toContain("Inferiores · quadríceps e glúteos (2)");
  });
  it("ligado à biblioteca mostra o nome oficial; sem correspondência fica 'conferir' e explica o 'digitado'", () => {
    setup();
    expect(screen.getByTestId("lib-d0.e0").textContent).toContain("Biblioteca: Supino inclinado com halteres");
    expect(screen.getByTestId("lib-d0.e1").textContent).toContain("Biblioteca: Remada baixa na polia");
    expect(screen.getByTestId("lib-d0.e1").textContent).toContain("reconhecido por apelido");
    const none = screen.getByTestId("lib-d0.e2");
    expect(none.getAttribute("data-state")).toBe("free");
    expect(none.textContent).toContain("conferir");
    expect(none.textContent).toContain("como digitado");
    expect(none.textContent).toContain("Digitado");
    expect(within(none).getByRole("option", { name: /^Manter «.+» como digitado$/ })).toBeInTheDocument();
    expect(none.textContent).not.toContain("nome do documento");
  });
  it("escolher outro exercício na lista avisa a mudança do vínculo", () => {
    const { onChange } = setup();
    const sel = within(screen.getByTestId("lib-d0.e2")).getByRole("combobox");
    fireEvent.change(sel, { target: { value: "c" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].links).toEqual({ "d0.e2": "c" });
  });
  it("sem catálogo carregado não mostra vínculo nenhum", () => {
    const onChange = vi.fn();
    render(
      <ConferencePanel kind="treino" result={result} state={initConference(result)} onChange={onChange} today="2026-11-16" fileName="t.pdf"
        previewUrl={null} isImage={false} busy={false} error={null} confirmLabel="Confirmar" onConfirm={vi.fn()} onDiscard={vi.fn()} />,
    );
    expect(screen.queryByTestId("lib-d0.e0")).toBeNull();
  });
});
