import { describe, expect, it } from "vitest";

import { UNCLASSIFIED, type ExerciseLibraryItem } from "@/lib/domain/exerciseLibrary";
import { appendMobility, NOT_REVIEWED, reviewOf, suggestMobility, type MobilityData } from "./mobilitySuggest";

const item = (id: string, gifUrl = "g", modality: ExerciseLibraryItem["modality"] = "mobilidade"): ExerciseLibraryItem => ({ ...UNCLASSIFIED, id, name: id, groupKey: "m", groupLabel: "M", groupOrder: 1, sortOrder: 1, aliases: [], muscleGroups: [], mediaUrl: gifUrl, gifUrl, modality });
const data: MobilityData = {
  rows: [{ muscle: "Quadríceps", library_id: "q1", position: 1 }, { muscle: "Quadríceps", library_id: "q2", position: 2 }, { muscle: "Posterior", library_id: "p1", position: 1 }, { muscle: "Posterior", library_id: "p2", position: 2 }],
  reviews: [{ muscle: "Quadríceps", library_ids: ["q2", "q1"], reviewed_by_name: "Dra. Teste", reviewed_at: "2026-12-22T12:00:00Z" }],
};
const ids = (l: ReturnType<typeof suggestMobility>) => l.map((s) => s.item.id);

describe("sugestões de mobilidade", () => {
  it("duas, uma por músculo do dia", () => {
    expect(ids(suggestMobility(["Quadríceps", "Posterior"], data, ["q1", "q2", "p1", "p2"].map((i) => item(i))))).toEqual(["q1", "p1"]);
  });
  it("mobilidade sem GIF nunca é sugerida", () => {
    const lib = [item("q1", ""), item("q2"), item("p1", ""), item("p2", "")];
    expect(ids(suggestMobility(["Quadríceps", "Posterior"], data, lib))).toEqual(["q2"]);
  });
  it("a revisão vale só enquanto a tabela do músculo não muda", () => {
    expect(reviewOf(data, "Quadríceps")?.reviewed_by_name).toBe("Dra. Teste");
    expect(reviewOf({ ...data, rows: [{ muscle: "Quadríceps", library_id: "x", position: 1 }] }, "Quadríceps")).toBeNull();
  });
  it("no treino ditado entram a conferir, com o aviso de não revisada", () => {
    const result = { kind: "treino" as const, mode: "demo" as const, groups: [{ id: "d0", title: "Treino A" }], fields: [], notice: null, warnings: [], unrecognized: [], legible: true };
    const out = appendMobility(result, () => ["Posterior"], data, [item("p1"), item("p2")]);
    const tipos = out.fields.filter((f) => f.key.endsWith(".tipo"));
    expect(tipos).toHaveLength(2);
    expect(tipos.every((f) => f.uncertain && f.reason?.includes(NOT_REVIEWED))).toBe(true);
  });
});
