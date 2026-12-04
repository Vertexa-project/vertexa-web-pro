import { describe, expect, it } from "vitest";

import { isMuscleKey, MUSCLE_KEYS, MUSCLE_LABEL, muscleLabel } from "./muscles";
import { muscleGroupLabel } from "./muscleRecovery";

// A lista fechada é a MESMA do banco (private.exercise_muscle_keys) e do mapa corporal do app: trocar uma chave aqui exige trocar nos três.
describe("lista fechada de músculos", () => {
  it("tem as 13 chaves do mapa corporal", () => {
    expect([...MUSCLE_KEYS].sort()).toEqual(
      ["abs", "biceps", "calves", "chest", "forearms", "glutes", "hamstrings", "lats", "lower_back", "quadriceps", "shoulders", "traps", "triceps"],
    );
  });
  it("todo músculo tem rótulo em português igual ao da ficha", () => {
    for (const k of MUSCLE_KEYS) expect(MUSCLE_LABEL[k]).toBe(muscleGroupLabel(k));
  });
  it("chave fora da lista não quebra a tela", () => {
    expect(isMuscleKey("peitoral")).toBe(false);
    expect(muscleLabel("peitoral")).toBe("peitoral");
    expect(muscleLabel(null)).toBe("—");
  });
});
