// Quadro #2705 — ficha em linhas "Exercício | Séries: 4 | Repetições: 8 | Descanso: 150 s" (formato do PDF que a cliente importou) e "· ·" nos dias.
// Fixture: fixtures/pdf/mk_treino_rotulado.py (PDF SINTÉTICO, exercícios inventados); treino-c2705-rotulado.items.json = itens de texto do pdf.js
// (mesma leitura da função: getTextContent → toLayoutPage → layoutPagesForRules).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { buildWorkouts, initConference } from "../../../../src/lib/domain/docImport";
import { workoutDayLabel } from "../../../../src/lib/domain/dayName";
import { tidyDayName } from "./dayName";
import { readDemo } from "./demo";
import { layoutPagesForRules, layoutPlainPages, toLayoutPage } from "./pdfLayout";
import { extractWorkout } from "./workout";
import { parseLabeledRow } from "./workoutRow";

const itemsPages = JSON.parse(readFileSync(`${__dirname}/fixtures/treino-c2705-rotulado.items.json`, "utf8")) as Array<Array<{ str?: string; transform?: number[]; width?: number; height?: number }>>;
const layout = itemsPages.map((p) => toLayoutPage(p));
const read = () => readDemo({ kind: "treino", pages: layoutPagesForRules(layout), plainPages: layoutPlainPages(layout), isImage: false, patientName: "Fulano de Tal", today: "2026-12-09" });
const v = (r: ReturnType<typeof read>, k: string) => r.fields.find((f) => f.key === k)?.value ?? null;

describe("linha 'rótulo: valor' separada por '|'", () => {
  it("separa nome, séries, repetições, descanso, carga, RIR e observação", () => {
    expect(parseLabeledRow("Supino reto com barra | Séries: 4 | Repetições: 8 | Descanso: 150 s")).toEqual({ ex: "Supino reto com barra", sets: "4", reps: "8", rest: "150 s" });
    expect(parseLabeledRow("Rosca | Series: 3 | Reps: 10-12 | Carga: 12 kg | RIR: 2 | Obs: cotovelo fixo | Intervalo: 90 s")).toEqual({ ex: "Rosca", sets: "3", reps: "10-12", load: "12 kg", rir: "2", note: "cotovelo fixo", rest: "90 s" });
    expect(parseLabeledRow("Exercício: Remada | Séries: 3 | Repetições: 10")).toMatchObject({ ex: "Remada", sets: "3", reps: "10" });
  });
  it("não pega o que não é isso: texto com '|' sem rótulo, um rótulo só, rótulo repetido, sem séries nem repetições", () => {
    expect(parseLabeledRow("Exercício | Séries | Reps | Descanso")).toBeNull();
    expect(parseLabeledRow("Supino | Séries: 4")).toBeNull();
    expect(parseLabeledRow("Supino | Séries: 4 | Séries: 5")).toBeNull();
    expect(parseLabeledRow("Cardio | Duração: 20 min | Zona: 2")).toBeNull();
    expect(parseLabeledRow("Supino 4x10")).toBeNull();
  });
});

describe("PDF sintético no formato do PDF da cliente", () => {
  const r = read();
  it("3 dias com o nome 'Dia N · Dia da semana' (sem '· ·') e 9 exercícios, nenhum 'linha a conferir'", () => {
    expect(r.groups.map((g) => g.title)).toEqual(["Dia 1 · Terça", "Dia 2 · Quinta", "Dia 3 · Sábado"]);
    expect(r.groups.every((g) => !/·\s*·/.test(g.title) && g.subtitle == null)).toBe(true);
    const names = [...new Set(r.fields.map((f) => f.key.split(".").slice(0, 2).join(".")))];
    expect(names).toHaveLength(9);
    expect(r.fields.some((f) => /Linha a conferir/.test(f.label))).toBe(false);
  });
  it("o nome do exercício é só o nome; séries, repetições e descanso saem separados", () => {
    expect(r.fields.find((f) => f.key === "d0.e0.sets")!.label).toBe("Remada cavalinho · séries");
    expect(v(r, "d0.e0.sets")).toBe("4");
    expect(v(r, "d0.e0.reps")).toBe("10");
    expect(v(r, "d0.e0.rest")).toBe("90");
    expect(v(r, "d1.e0.rest")).toBe("120"); // "2 min"
    expect(v(r, "d0.e3.reps")).toBe("30");
  });
  it("carga, RIR e observação entram nos campos próprios", () => {
    expect(v(r, "d0.e2.load")).toBe("12");
    expect(v(r, "d1.e2.rir")).toBe("2");
    expect(v(r, "d2.e0.note")).toBe("pausa no peito");
  });
  it("vira treino do editor: letras A, B, C, nome do dia limpo, séries e descanso", () => {
    const st = initConference(r, []);
    const w = buildWorkouts(r, st);
    expect(w.map((x) => [x.letter, x.name])).toEqual([["A", "Dia 1 · Terça"], ["B", "Dia 2 · Quinta"], ["C", "Dia 3 · Sábado"]]);
    expect(w[0].exercises[0]).toMatchObject({ name: "Remada cavalinho", sets: 4, reps: 10, rest_seconds: 90 });
    expect(w.flatMap((x) => x.exercises)).toHaveLength(9);
  });
});

describe("'· ·' no nome do dia", () => {
  it("tidyDayName colapsa separadores repetidos e tira os das pontas; idempotente", () => {
    expect(tidyDayName("Dia 1 · · Segunda")).toBe("Dia 1 · Segunda");
    expect(tidyDayName("Dia 1 ·· Segunda")).toBe("Dia 1 · Segunda");
    expect(tidyDayName("Dia 1 · · · Segunda")).toBe("Dia 1 · Segunda");
    expect(tidyDayName("· Segunda ·")).toBe("Segunda");
    expect(tidyDayName("Dia 1 · Segunda")).toBe("Dia 1 · Segunda");
    expect(tidyDayName(tidyDayName("A · · B"))).toBe("A · B");
    expect(tidyDayName(null)).toBe("");
  });
  it("etiqueta da aba: letra + nome sem '· ·'", () => {
    expect(workoutDayLabel("A", "Dia 1 · · Segunda")).toBe("A · Dia 1 · Segunda");
    expect(workoutDayLabel("", "Dia 1 · · Segunda")).toBe("Dia 1 · Segunda");
    expect(workoutDayLabel("B", "")).toBe("B");
    expect(workoutDayLabel("", "")).toBe("");
  });
  it("título e subtítulo 'Dia 1' + '· Segunda' (leitura antiga ou da IA) viram um nome só no treino importado", () => {
    const r = extractWorkout(["Dia 1 - · Segunda\nSupino reto 4x8 descanso 90 s"]);
    expect(r.groups[0].title).not.toMatch(/·\s*·/);
    const w = buildWorkouts({ kind: "treino", mode: "demo", groups: [{ id: "d0", title: "Dia 1", subtitle: "· Segunda" }], fields: r.fields.map((f) => ({ ...f, group: "d0" })), notice: null, warnings: [], unrecognized: [], legible: true }, initConference({ kind: "treino", mode: "demo", groups: [{ id: "d0", title: "Dia 1", subtitle: "· Segunda" }], fields: r.fields.map((f) => ({ ...f, group: "d0" })), notice: null, warnings: [], unrecognized: [], legible: true }, []));
    expect(w[0].name).toBe("Dia 1 · Segunda");
  });
});
