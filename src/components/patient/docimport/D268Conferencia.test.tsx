// Quadro #3428, achado D268 (itens 4 e 5): aviso de possível repetição (sem bloquear) e "sinônimo" acentuado.
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { readSupplementsDemo } from "../../../../supabase/functions/_shared/docread/supplements";
import type { DocReadResult } from "../../../../supabase/functions/_shared/docread/types";
import { attachMatches, initConference, matchWorkout } from "@/lib/domain/docImport";
import { UNCLASSIFIED, type ExerciseLibraryItem } from "@/lib/domain/exerciseLibrary";
import { importStatus, initSupplementImport, planImport } from "@/lib/domain/supplementImport";
import type { Supplement } from "@/types/db";
import { ConferencePanel } from "./ConferencePanel";
import { SupplementConference } from "./SupplementConference";
import { possibleRepeat } from "./supplementRepeat";

const S = (name: string, o: Partial<Supplement> = {}) => ({ id: name, name, dose: "2000 UI", ends_on: null, ...o }) as Supplement;
const TODAY = "2026-12-22";

describe("possível repetição", () => {
  it("D3 × D e K2 × K avisam; vitaminas diferentes e item encerrado não", () => {
    expect(possibleRepeat("Vitamina D3", [S("Vitamina D")], TODAY)?.name).toBe("Vitamina D");
    expect(possibleRepeat("Vit. D", [S("Vitamina D3")], TODAY)?.name).toBe("Vitamina D3");
    expect(possibleRepeat("Vitamina K2", [S("Vitamina K")], TODAY)?.name).toBe("Vitamina K");
    expect(possibleRepeat("Vitamina B12", [S("Vitamina B6")], TODAY)).toBeNull();
    expect(possibleRepeat("Vitamina D3", [S("Vitamina D", { ends_on: "2026-01-01" })], TODAY)).toBeNull();
  });
  it("aparece na conferência e não bloqueia o Confirmar", () => {
    const result = readSupplementsDemo({ pages: ["Vitamina D3 2000 UI por dia"], isImage: false }, "", "");
    const state = initSupplementImport(result, TODAY);
    const existing = [S("Vitamina D")];
    const planned = planImport(result, state, existing, TODAY);
    render(
      <SupplementConference result={result} state={state} planned={planned} existing={existing} today={TODAY} onChange={vi.fn()} sourceLabel="do texto colado" pasted
        previewUrl={null} busy={false} error={null} onConfirm={vi.fn()} onDiscard={vi.fn()} />,
    );
    expect(screen.getByText(/Possível repetição/).textContent).toContain("«Vitamina D»");
    expect(planned[0].action).toBe("create");
    expect(importStatus(planned).pendingLibrary.length + importStatus(planned).invalid.length).toBe(0);
  });
});

describe("treino", () => {
  it("mostra 'reconhecido por sinônimo'", () => {
    const f = (key: string, value: string) => ({ key, group: "d0", label: `Supino reto com halter · ${key}`, value, unit: null, required: false, uncertain: false, reason: null, options: null, source: "x", page: 1, confidence: 1 });
    const result: DocReadResult = { kind: "treino", mode: "openai", groups: [{ id: "d0", title: "Treino A" }], fields: [f("d0.e0.sets", "4")], notice: null, warnings: [], unrecognized: [], legible: true };
    const library: ExerciseLibraryItem[] = [{ id: "a", name: "Supino reto com halteres", groupKey: "Peito", groupLabel: "Peito", groupOrder: 0, sortOrder: 0, aliases: [], muscleGroups: [], mediaUrl: "", gifUrl: "", ...UNCLASSIFIED }];
    render(
      <ConferencePanel kind="treino" result={result} state={attachMatches(initConference(result), matchWorkout(result, library))} onChange={vi.fn()} today={TODAY} fileName="t.pdf"
        previewUrl={null} isImage={false} library={library} busy={false} error={null} confirmLabel="Confirmar" onConfirm={vi.fn()} onDiscard={vi.fn()} />,
    );
    expect(screen.getByTestId("lib-d0.e0").textContent).toContain("reconhecido por sinônimo");
  });
});
