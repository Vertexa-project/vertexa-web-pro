import { describe, expect, it } from "vitest";

import { UNCLASSIFIED, type ExerciseLibraryItem } from "@/lib/domain/exerciseLibrary";
import { buildExerciseMatcher, exerciseTokens, matchExercise } from "@/lib/domain/exerciseMatch";

const item = (id: string, name: string, groupLabel: string, aliases: string[] = [], sortOrder = 0): ExerciseLibraryItem => ({
  id, name, groupKey: groupLabel.toLowerCase(), groupLabel, groupOrder: 0, sortOrder, aliases, muscleGroups: [], mediaUrl: "", gifUrl: "", ...UNCLASSIFIED,
});
const LIB = [
  item("peito_supino-reto-halteres", "Supino reto com halteres", "Peito"),
  item("peito_supino-inclinado-halteres", "Supino inclinado com halteres", "Peito"),
  item("costas_remada-baixa-polia", "Remada baixa na polia", "Costas", ["Remada baixa sentada na polia"]),
  item("biceps_rosca-scott", "Rosca Scott", "Bíceps"),
  item("biceps_rosca-alternada", "Rosca alternada com halteres", "Bíceps"),
  item("core_perdigueiro", "Perdigueiro", "Core e abdômen", ["Perdigueiro (bird dog)", "Bird dog"]),
  item("a1", "Puxada neutra na polia", "Costas", [], 1),
  item("a2", "Puxada neutra no cabo", "Costas", [], 2),
];

describe("tokens de exercício", () => {
  it("sem acento, caixa, pontuação, conectivos e plural; sinônimos simples", () => {
    expect(exerciseTokens("Supino inclinado c/ halter")).toEqual(["halteres", "inclinado", "supino"]);
    expect(exerciseTokens("  REMADA  baixa, na Polia ")).toEqual(["baixa", "polia", "remada"]);
    expect(exerciseTokens("Tríceps")).toEqual(["triceps"]);
  });
});

describe("ligação do exercício lido à biblioteca", () => {
  it("nome igual, sem acento nem caixa, liga sozinho", () => {
    const m = matchExercise("ROSCA scott", LIB);
    expect(m).toMatchObject({ status: "linked", via: "nome", item: { id: "biceps_rosca-scott" } });
  });
  it("apelido liga ao item oficial", () => {
    expect(matchExercise("Bird dog", LIB)).toMatchObject({ status: "linked", via: "apelido", item: { id: "core_perdigueiro" } });
    expect(matchExercise("remada baixa sentada na polia", LIB)).toMatchObject({ status: "linked", item: { id: "costas_remada-baixa-polia" } });
  });
  it("sinônimo simples (halter = halteres, ordem das palavras, 'c/')", () => {
    expect(matchExercise("Supino reto c/ halter", LIB)).toMatchObject({ status: "linked", via: "sinonimo", item: { id: "peito_supino-reto-halteres" } });
    expect(matchExercise("Halteres supino inclinado", LIB)).toMatchObject({ status: "linked", item: { id: "peito_supino-inclinado-halteres" } });
  });
  it("parecido mas não igual NÃO liga: vira 'similar' com candidatos para conferir", () => {
    const m = matchExercise("Supino reto", LIB);
    expect(m.status).toBe("similar");
    expect(m.item).toBeNull();
    expect(m.candidates.map((c) => c.id)).toContain("peito_supino-reto-halteres");
  });
  it("dois itens com as mesmas palavras (cabo = polia) = ambíguo, sem ligar", () => {
    const lib = [item("p1", "Puxada neutra na polia", "Costas"), item("p2", "Puxada neutra no cabo", "Costas", [], 1)];
    const amb = matchExercise("puxada neutra cabo", lib);
    expect(amb.status).toBe("ambiguous");
    expect(amb.candidates.map((c) => c.id).sort()).toEqual(["p1", "p2"]);
    expect(amb.item).toBeNull();
  });
  it("nada parecido = none (texto livre, não bloqueia)", () => {
    expect(matchExercise("Exercício Inventado Da Silva", LIB)).toEqual({ status: "none", item: null, candidates: [], via: null });
    expect(matchExercise("", LIB).status).toBe("none");
    expect(buildExerciseMatcher([]).match("Supino reto").status).toBe("none");
  });
});
