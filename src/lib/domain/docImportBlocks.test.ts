// Quadro #2660 · Entrega 1 — conferência do treino com aquecimento, cardio e mobilidade: tipo, vínculo com a biblioteca e o que vai ao plano.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { readDemo } from "../../../supabase/functions/_shared/docread/demo";
import type { DocReadResult } from "../../../supabase/functions/_shared/docread/types";
import {
  attachMatches, buildWeekBlocks, buildWorkouts, conferenceStatus, initConference, libraryForTipo, markChecked, matchWorkout, pickOption, setFieldValue,
  workoutItems, type ConferenceState,
} from "./docImport";
import { UNCLASSIFIED, type ExerciseLibraryItem } from "./exerciseLibrary";

const TODAY = "2026-12-09";
const fx = (n: string): string[] => JSON.parse(readFileSync(`${__dirname}/../../../supabase/functions/_shared/docread/fixtures/${n}.json`, "utf8"));
const read = (n: string): DocReadResult => readDemo({ kind: "treino", pages: fx(n), isImage: false, patientName: "Mariana Teste", today: TODAY });

const lib = (id: string, name: string, groupKey: string, over: Partial<ExerciseLibraryItem> = {}): ExerciseLibraryItem => ({
  id, name, groupKey, groupLabel: groupKey, groupOrder: 0, sortOrder: 0, aliases: [], muscleGroups: [], mediaUrl: "", gifUrl: "", ...UNCLASSIFIED, ...over,
});
const LIBRARY = [
  lib("peito_supino-reto-halteres", "Supino reto com halteres", "peito", { muscleGroups: ["chest"], modality: "forca" }),
  lib("cardio_caminhada-esteira", "Caminhada na esteira", "cardio", { modality: "cardio", aliases: ["esteira"] }),
  lib("cardio_bicicleta", "Bicicleta", "cardio", { modality: "cardio", aliases: ["bike"] }),
  lib("cardio_remo-ergometro", "Remo ergômetro", "cardio", { modality: "cardio" }),
  lib("mobilidade_flexor-quadril", "Alongamento do flexor do quadril", "mobilidade", { modality: "mobilidade", mobilityRegions: ["quadril"] }),
  lib("mobilidade_gato-camelo", "Gato-camelo", "mobilidade", { modality: "mobilidade", mobilityRegions: ["coluna_toracica", "core"] }),
  lib("mobilidade_rotacao-tronco-deitado", "Rotação de tronco deitado", "mobilidade", { modality: "mobilidade", mobilityRegions: ["coluna_toracica"], sortOrder: 2 }),
  lib("mobilidade_circulos-ombro", "Círculos de ombro", "mobilidade", { modality: "mobilidade", mobilityRegions: ["ombros"] }),
];

/** Resolve tudo que a conferência exige (incertos, escolhas) do jeito mais simples. */
function settle(r: DocReadResult, st: ConferenceState, over: Record<string, string> = {}): ConferenceState {
  let s = st;
  for (const f of r.fields.filter((x) => x.uncertain)) {
    const v = over[f.key] ?? f.options?.[0] ?? (f.key.endsWith(".region") ? "quadril" : f.key.endsWith(".tipo") ? "mobilidade" : null);
    s = v != null ? pickOption("treino", r, s, f.key, v, TODAY) : markChecked("treino", r, s, f.key, TODAY);
  }
  return s;
}

describe("itens do treino lido (musculação + blocos)", () => {
  const r = read("treino-c2660-abcd-aquec-cardio-mobil");
  it("cada item sabe o tipo: musculação não tem campo de tipo; bloco tem", () => {
    const items = workoutItems(r);
    expect(items.find((i) => i.key === "d0.e1")).toMatchObject({ name: "Supino reto com halteres", tipo: null });
    expect(items.find((i) => i.key === "d0.e4")).toMatchObject({ name: "Esteira", tipo: "cardio" });
    expect(items.find((i) => i.key === "d0.e5")).toMatchObject({ name: "Mobilidade de quadril", tipo: "mobilidade", region: "quadril" });
    expect(items.find((i) => i.key === "d0.e0")).toMatchObject({ name: "Esteira", tipo: "aquecimento" });
  });
});

describe("vínculo com a biblioteca: nome para cardio, região para mobilidade", () => {
  const r = read("treino-c2660-abcd-aquec-cardio-mobil");
  const m = matchWorkout(r, LIBRARY);
  it("cardio e aquecimento acham pelo nome (apelido) só dentro do tipo certo", () => {
    expect(m["d0.e4"]).toMatchObject({ status: "linked", item: { id: "cardio_caminhada-esteira" }, via: "apelido" });
    expect(m["d1.e3"]).toMatchObject({ status: "linked", item: { id: "cardio_bicicleta" } }); // "Bike"
    expect(m["d1.e0"]).toMatchObject({ status: "linked", item: { id: "cardio_remo-ergometro" } }); // aquecimento: biblioteca toda
  });
  it("mobilidade sem nome igual sugere pela região (não trava o Confirmar)", () => {
    expect(m["d0.e5"].status).toBe("region"); // Mobilidade de quadril
    expect(m["d0.e5"].candidates.map((c) => c.id)).toEqual(["mobilidade_flexor-quadril"]);
    expect(m["d1.e4"].status).toBe("region"); // Rotação torácica → coluna torácica
    expect(m["d1.e4"].candidates.map((c) => c.id)).toEqual(["mobilidade_gato-camelo", "mobilidade_rotacao-tronco-deitado"]);
    expect(m["d3.e4"]).toMatchObject({ status: "linked", item: { id: "mobilidade_gato-camelo" } }); // Gato-camelo, pelo nome
    const st = attachMatches(initConference(r), m);
    expect(conferenceStatus("treino", r, settle(r, st), TODAY).pendingLinks).not.toContain("d0.e5");
  });
  it("corrida/aquecimento sem nome na biblioteca ficam sem vínculo (texto livre)", () => {
    expect(m["d2.e3"].status).toBe("none"); // Corrida
  });
  it("a biblioteca é filtrada pelo tipo", () => {
    expect(libraryForTipo("cardio", LIBRARY).map((i) => i.id)).toEqual(["cardio_caminhada-esteira", "cardio_bicicleta", "cardio_remo-ergometro"]);
    expect(libraryForTipo("mobilidade", LIBRARY)).toHaveLength(4);
    expect(libraryForTipo(null, LIBRARY)).toHaveLength(LIBRARY.length);
  });
});

describe("o que a conferência manda para o plano", () => {
  const r = read("treino-c2660-abcd-aquec-cardio-mobil");
  const st = settle(r, attachMatches(initConference(r), matchWorkout(r, LIBRARY)));
  const days = buildWorkouts(r, st);
  it("o dia traz aquecimento, musculação, cardio e mobilidade na ordem do documento, com o tipo e os campos", () => {
    const a = days[0].exercises;
    expect(a.map((e) => [e.kind ?? "forca", e.name])).toEqual([
      ["aquecimento", "Caminhada na esteira"], ["forca", "Supino reto com halteres"], ["forca", "Crucifixo"], ["forca", "Tríceps corda"],
      ["cardio", "Caminhada na esteira"], ["mobilidade", "Mobilidade de quadril"],
    ]);
    expect(a[0]).toMatchObject({ kind: "aquecimento", duration_seconds: 300, intensity: "Leve", library_id: "cardio_caminhada-esteira", muscle_groups: [] });
    expect(a[4]).toMatchObject({ kind: "cardio", duration_seconds: 1200, intensity: "Zona 2", distance_m: null });
    expect(a[5]).toMatchObject({ kind: "mobilidade", sets: 2, duration_seconds: 30, mobility_region: "quadril", library_id: null });
  });
  it("musculação segue igual (sem campo novo)", () => {
    expect(days[0].exercises[1]).toEqual({ name: "Supino reto com halteres", muscle_groups: ["chest"], sets: 4, reps: 10, load_kg: 20, rest_seconds: 60 });
  });
  it("cardio por distância e por faixa de frequência cardíaca", () => {
    expect(days[2].exercises.find((e) => e.kind === "cardio")).toMatchObject({ distance_m: 5000, duration_seconds: null });
    expect(days[1].exercises.find((e) => e.kind === "cardio")).toMatchObject({ duration_seconds: 900, hr_min: 120, hr_max: 140, library_id: "cardio_bicicleta" });
  });
  it("corrigir o tipo, o tempo e a região vale; 'Não importar' tira o item do plano", () => {
    let s = setFieldValue(r, st, "d0.e4.min", "25");
    s = setFieldValue(r, s, "d0.e5.region", "tornozelo");
    s = setFieldValue(r, s, "d1.e3.tipo", "ignorar");
    const w = buildWorkouts(r, s);
    expect(w[0].exercises[4].duration_seconds).toBe(1500);
    expect(w[0].exercises[5].mobility_region).toBe("tornozelo");
    expect(w[1].exercises.map((e) => e.name)).not.toContain("Bicicleta");
    expect(w[1].exercises.some((e) => e.kind === "cardio")).toBe(false);
  });
  it("sem blocos da semana neste documento", () => {
    expect(buildWeekBlocks(r, st)).toEqual([]);
  });
});

describe("cardio e mobilidade da semana toda + linha que não foi entendida", () => {
  const r = read("treino-c2660-cardio-semanal-tabela");
  const st0 = attachMatches(initConference(r), matchWorkout(r, []));
  it("sem escolher o tipo da linha solta e a região, o Confirmar não libera", () => {
    expect(r.fields.find((f) => f.key === "d1.e3.tipo")!.uncertain).toBe(true);
    const status = conferenceStatus("treino", r, st0, TODAY);
    expect(status.canConfirm).toBe(false);
    expect(status.pending).toEqual(expect.arrayContaining(["d1.e3.tipo", "w0.e2.region"]));
    expect(status.hint).toMatch(/Revise 2 campos/);
  });
  it("tudo conferido: vezes por semana e observação vão para o bloco da semana", () => {
    const s = settle(r, st0, { "d1.e3.tipo": "ignorar", "w0.e2.region": "quadril" });
    expect(conferenceStatus("treino", r, s, TODAY).canConfirm).toBe(true);
    const wk = buildWeekBlocks(r, s);
    expect(wk.map((b) => [b.kind, b.name, b.times_per_week])).toEqual([["cardio", "Cardio", 3], ["mobilidade", "Mobilidade de tornozelo", 7], ["mobilidade", "Alongamento geral", null]]);
    expect(wk[0]).toMatchObject({ duration_seconds: 1800, intensity: "Moderada", notes: "caminhada ou bike, intensidade moderada" });
    expect(wk[1]).toMatchObject({ sets: 2, duration_seconds: 30, mobility_region: "tornozelo" });
    expect(wk[2]).toMatchObject({ duration_seconds: 600, mobility_region: "quadril", notes: "Ao final de cada treino" });
    const days = buildWorkouts(r, s);
    expect(days.map((d) => d.letter)).toEqual(["A", "B"]);
    expect(days[1].exercises.map((e) => e.name)).toEqual(["Supino reto", "Remada baixa", "Rosca direta"]); // linha 'ignorar' não entra
  });
  it("a linha não entendida pode virar bloco de verdade: o texto original vira o nome", () => {
    let s = settle(r, st0, { "d1.e3.tipo": "aquecimento", "w0.e2.region": "quadril" });
    s = setFieldValue(r, s, "d1.e3.name", "Evitar jejum");
    const ex = buildWorkouts(r, s)[1].exercises.at(-1)!;
    expect(ex).toMatchObject({ kind: "aquecimento", name: "Evitar jejum" });
  });
});
