import { describe, expect, it } from "vitest";

import { applyLibraryIds, cleanTypedName, exerciseNameKey, freeExerciseFromText, guessGroup, matchTyped, nameSimilarity, pendingLibraryExercises } from "@/lib/domain/freeExercise";
import { emptyPlan, emptyWorkout, type EditorPlan } from "@/lib/domain/workoutEditor";
import { sampleLibrary } from "@/lib/domain/workoutEditor.testdata";

const KW = [{ keyword: "supino", groups: ["Peito" as const] }, { keyword: "agachamento", groups: ["Quadríceps" as const] }, { keyword: "remada", groups: ["Costas" as const] }, { keyword: "peito", groups: ["Peito" as const] }, { keyword: "costas", groups: ["Costas" as const] }];

describe("nome digitado", () => {
  it("só ajusta espaços e a primeira letra; o resto como digitado; até 80 caracteres", () => {
    expect(cleanTypedName("  agachamento   no pêndulo ")).toBe("Agachamento no pêndulo");
    expect(cleanTypedName("supino INCL. c/ HALTER")).toBe("Supino INCL. c/ HALTER");
    expect(cleanTypedName("   ")).toBe("");
    expect(cleanTypedName("a".repeat(100))).toHaveLength(80);
    expect(cleanTypedName("éra")).toBe("Éra");
  });
  it("chave: sem acento/caixa, abreviações abertas, sem 'com/no', em qualquer ordem (igual à função SQL)", () => {
    expect(exerciseNameKey("Supino incl. c/ Halter")).toBe(exerciseNameKey("supino inclinado com halteres"));
    expect(exerciseNameKey("Agachamento no pêndulo")).toBe(exerciseNameKey("pendulo agachamento"));
    expect(exerciseNameKey("Supino incl. c/ Halter")).toBe("halteres inclinado supino");
    expect(exerciseNameKey(" -- ")).toBe("");
  });
  it("similaridade: igual 1, nada em comum 0, erro de digitação alto", () => {
    expect(nameSimilarity("Supino reto", "supino  RETO")).toBe(1);
    expect(nameSimilarity("Supino reto", "Cadeira flexora")).toBe(0);
    expect(nameSimilarity("Elevação lateral", "Elevação frontal")).toBeLessThan(0.6);
    expect(nameSimilarity("agachamnto livre", "Agachamento livre")).toBeGreaterThan(0.85);
  });
});

describe("matchTyped (biblioteca local)", () => {
  const lib = sampleLibrary();
  it("exato por nome ou sinônimo; parecido; nenhum", () => {
    expect(matchTyped(lib, "supino reto c/ barra")).toMatchObject({ kind: "similar", item: { id: "peito_supino-barra" }, score: 1 }); // mesma chave, texto diferente: pergunta
    expect(matchTyped(lib, lib.find((i) => i.id === "peito_supino-barra")!.name.toUpperCase())).toMatchObject({ kind: "exact", item: { id: "peito_supino-barra" } });
    expect(matchTyped(lib, "Bench press")).toMatchObject({ kind: "exact", item: { id: "peito_supino-barra" } });
    expect(matchTyped(lib, "Agachamnto livre com barra")).toMatchObject({ kind: "similar", item: { id: "quad_agach" } });
    expect(matchTyped(lib, "Agachamento no pêndulo")).toEqual({ kind: "none" });
    expect(matchTyped(lib, "  ")).toEqual({ kind: "none" });
  });
});

describe("exercício livre", () => {
  it("entra com as séries padrão, RIR 1-2, 90 s e 'Salvar na biblioteca' marcado; grupo pela palavra-chave", () => {
    const e = freeExerciseFromText("  supino no cabo  ", KW)!;
    expect(e).toMatchObject({ libraryId: null, name: "Supino no cabo", group: "Peito", muscleKeys: ["chest"], rir: "1-2", rest: "90", saveToLibrary: true });
    expect(e.setPlan.map((s) => `${s.type}:${s.count}:${s.reps}`)).toEqual(["warmup:1:12-15", "working:3:8-12"]);
    expect(freeExerciseFromText("   ", KW)).toBeNull();
  });
  it("grupo só quando o nome aponta um (supino + costas = ambíguo = sem grupo)", () => {
    expect(guessGroup("Supino e remada", KW)).toBeNull();
    expect(guessGroup("Banco inventado", KW)).toBeNull();
  });
});

describe("salvar na biblioteca", () => {
  const plan = (): EditorPlan => {
    const w = emptyWorkout("A");
    const a = freeExerciseFromText("Remada no TRX", KW, "ka")!;
    const b = { ...freeExerciseFromText("Só neste plano", KW, "kb")!, saveToLibrary: false };
    const c = { ...freeExerciseFromText("   ", KW, "kc") ?? { ...a, key: "kc", name: "  " } };
    return { ...emptyPlan(), workouts: [{ ...w, name: "x", exercises: [a, b, c] }] };
  };
  it("só os digitados, sem library_id, com nome e a caixa marcada vão para a biblioteca", () => {
    expect(pendingLibraryExercises(plan()).map((e) => e.key)).toEqual(["ka"]);
  });
  it("o id devolvido vira library_id e a caixa deixa de valer (sem criar de novo)", () => {
    const p = plan();
    const next = applyLibraryIds(p, pendingLibraryExercises(p), [{ index: 0, id: "clinic_1", name: "Remada no TRX", created: true }]);
    expect(next.workouts[0].exercises[0]).toMatchObject({ libraryId: "clinic_1", saveToLibrary: false });
    expect(next.workouts[0].exercises[1].libraryId).toBeNull();
    expect(pendingLibraryExercises(next)).toHaveLength(0);
  });
});
