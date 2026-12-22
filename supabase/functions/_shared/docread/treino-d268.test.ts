// Quadro #3428, achado D268 (item 2): a modalidade escrita no documento não pode virar só "Cardio".
import { describe, expect, it } from "vitest";

import { attachMatches, initConference, matchWorkout, pendingExerciseLinks, workoutItems } from "../../../../src/lib/domain/docImport";
import { UNCLASSIFIED, type ExerciseLibraryItem } from "../../../../src/lib/domain/exerciseLibrary";
import { buildUserPrompt, normalizeModelOutput } from "./model";

const f = (key: string, label: string, value: string, source: string) => ({ key, group: "d0", label, value, source, page: 1, confidence: 0.95, options: null });
const read = (name: string, source: string) => normalizeModelOutput("treino", {
  groups: [{ id: "d0", title: "Treino A", subtitle: null }], unrecognized: [],
  fields: [f("d0.e0.tipo", `${name} · tipo`, "cardio", source), f("d0.e0.min", `${name} · tempo`, "20", source)],
}, { pages: null })!;
const lib = (id: string, name: string): ExerciseLibraryItem => ({ id, name, groupKey: "cardio", groupLabel: "Cardio", groupOrder: 0, sortOrder: 0, aliases: [], muscleGroups: [], mediaUrl: "", gifUrl: "", ...UNCLASSIFIED, modality: "cardio" });
const LIBRARY = [lib("w", "Caminhada na esteira"), lib("b", "Bicicleta ergométrica")];

describe("nome genérico usa a modalidade do trecho", () => {
  it.each(["Cardio", "Aeróbico", "Aquecimento"])("%s + esteira → Esteira, com sugestão para confirmar", (generic) => {
    const r = read(generic, "Esteira 20 min Z2");
    expect(workoutItems(r)[0].name).toBe("Esteira");
    expect(r.fields.map((x) => x.label)).toEqual(["Esteira · tipo", "Esteira · tempo"]);
    const st = attachMatches(initConference(r), matchWorkout(r, LIBRARY));
    expect(st.matches!["d0.e0"]).toMatchObject({ status: "similar", item: null });
    expect(st.matches!["d0.e0"].candidates.map((c) => c.id)).toEqual(["w"]);
    expect(pendingExerciseLinks(st)).toEqual(["d0.e0"]);
  });
  it("bike acha a bicicleta da biblioteca", () => {
    const r = read("Cardio", "Cardio: bike 15 min");
    expect(matchWorkout(r, LIBRARY)["d0.e0"].candidates.map((c) => c.id)).toEqual(["b"]);
  });
  it("duas modalidades ficam como escritas; sem modalidade e nome específico não mudam", () => {
    expect(workoutItems(read("Cardio", "Cardio: esteira ou bike 20 min"))[0].name).toBe("Esteira ou bike");
    expect(workoutItems(read("Cardio", "Cardio 20 min Z2"))[0].name).toBe("Cardio");
    expect(workoutItems(read("Polichinelo", "Polichinelo antes da esteira"))[0].name).toBe("Polichinelo");
  });
  it("o pedido à IA diz para nomear pela modalidade", () => {
    expect(buildUserPrompt("treino", null)).toMatch(/nunca só "Cardio"/);
  });
});
