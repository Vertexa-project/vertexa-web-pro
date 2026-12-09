import { describe, expect, it } from "vitest";

import { emptyWorkoutMessage, namedExerciseCount, nextWorkoutLetter, parseEmptyWorkout, workoutLabel } from "./workoutEmpty";
import { publishErrorMessage } from "./workoutPublish";

describe("treino sem exercício (#2693)", () => {
  it("rótulo do treino: letra + nome, só nome, nome que já diz Treino", () => {
    expect(workoutLabel("C", "Pernas e glúteo")).toBe("Treino C (Pernas e glúteo)");
    expect(workoutLabel("", "Pernas")).toBe("Treino Pernas");
    expect(workoutLabel(" B ", "")).toBe("Treino B");
    expect(workoutLabel("A", "Treino A")).toBe("Treino A");
  });
  it("mensagem pedida pelo cliente", () => {
    expect(emptyWorkoutMessage(workoutLabel("C", "Pernas e glúteo"))).toBe("Treino C (Pernas e glúteo) está sem exercícios. Adicione ao menos um ou remova o treino.");
  });
  it("lê o EMPTY_WORKOUT do banco (detail = letra|nome); outro erro dá null", () => {
    expect(parseEmptyWorkout({ message: "EMPTY_WORKOUT", details: "C|Pernas e glúteo" })).toEqual({ letter: "C", name: "Pernas e glúteo" });
    expect(parseEmptyWorkout({ message: "EMPTY_WORKOUT", details: "|Só nome" })).toEqual({ letter: "", name: "Só nome" });
    expect(parseEmptyWorkout({ message: "forbidden: requires educador_fisico" })).toBeNull();
    expect(parseEmptyWorkout(null)).toBeNull();
  });
  it("linha sem nome não conta como exercício", () => {
    expect(namedExerciseCount([{ name: "" }, { name: "  " }, { name: "Supino" }])).toBe(1);
  });
  it("publicar com treino vazio mostra a mesma mensagem", () => {
    expect(publishErrorMessage({ message: "EMPTY_WORKOUT", details: "C|Pernas" })).toBe("Treino C (Pernas) está sem exercícios. Adicione ao menos um ou remova o treino.");
  });
});

describe("nextWorkoutLetter", () => {
  it("segue a maior letra usada", () => {
    expect(nextWorkoutLetter(["A", "B"])).toBe("C");
    expect(nextWorkoutLetter(["a", " c "])).toBe("D");
  });
  it("sem letras usa a quantidade de treinos", () => {
    expect(nextWorkoutLetter([])).toBe("A");
    expect(nextWorkoutLetter(["", ""])).toBe("C");
  });
  it("depois do Z fica em branco", () => {
    expect(nextWorkoutLetter(["Z"])).toBe("");
  });
});
