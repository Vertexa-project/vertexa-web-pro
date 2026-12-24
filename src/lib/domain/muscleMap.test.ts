import { describe, expect, it } from "vitest";

import { BODY_BACK, BODY_FRONT, EMPTY_TEXT, bandOf, barPct, compareNote, deltaOf, isEmptyPeriod, muscleViews, perWeek, setsText, sourceText, unclassifiedText, withoutSetsText, type MuscleMap, type MusclePeriodData } from "./muscleMap";
import { MUSCLE_KEYS, muscleLabel } from "./muscles";

const row = (key: string, primary = 0, secondary = 0) => ({ key, primary, secondary, weighted: primary + secondary / 2, primary_logged: primary, primary_planned: 0, secondary_logged: secondary, secondary_planned: 0 });
const period = (over: Partial<MusclePeriodData> = {}): MusclePeriodData => ({
  days: 7, from: "2026-11-30", to: "2026-12-06", has_strength: true, sessions: 1, sessions_without_sets: 0, sets_logged: 8, sets_planned: 0, sets_total: 8, unclassified_sets: 0, other_sets: 0, source: "registrada",
  muscles: MUSCLE_KEYS.map((k) => row(k, k === "chest" ? 8 : 0, k === "triceps" ? 4 : 0)), mobility: { sessions: 0, minutes: 0, has_data: false, regions: [] }, ...over,
});
const map = (over: Partial<MuscleMap> = {}): MuscleMap => ({ period: "week", today: "2026-12-04", partial: true, secondary_weight: 0.5, notice: "aviso", current: period(), previous: period({ muscles: MUSCLE_KEYS.map((k) => row(k, k === "chest" ? 5 : 0)) }), ...over });

describe("faixas de intensidade (por semana)", () => {
  it("sem treino, abaixo do mínimo (<4), abaixo da meta, na meta (10 a 20) e acima", () => {
    expect([0, 0.5, 3.5, 4, 9.5, 10, 20, 20.5].map((n) => bandOf(n, 7, "week"))).toEqual([0, 1, 1, 2, 2, 3, 3, 4]);
  });
  it("nas 4 semanas a régua é a média por semana (28 séries em 28 dias = 7 por semana = abaixo da meta)", () => {
    expect(perWeek(28, 28, "4weeks")).toBe(7);
    expect(bandOf(28, 28, "4weeks")).toBe(2);
    expect(bandOf(28, 28, "week")).toBe(4);
  });
  it("a barra trava em 100%", () => { expect(barPct(40, 7, "week")).toBe(100); expect(barPct(10, 7, "week")).toBe(50); });
});

describe("textos", () => {
  it("Não classificado: N séries (singular e plural)", () => { expect(unclassifiedText(5)).toBe("Não classificado: 5 séries"); expect(unclassifiedText(1)).toBe("Não classificado: 1 série"); });
  it("a fonte diz de onde vêm as séries", () => {
    expect(sourceText(period())).toMatch(/registradas durante o treino/);
    expect(sourceText(period({ source: "prevista", sets_logged: 0, sets_planned: 7 }))).toMatch(/previstas nos treinos concluídos/);
    expect(sourceText(period({ source: "mista", sets_logged: 2, sets_planned: 7 }))).toMatch(/2 séries registradas \+ 7 séries previstas/);
    expect(sourceText(period({ source: "nenhuma" }))).toBe("");
  });
  it("sessões sem séries são avisadas", () => { expect(withoutSetsText(period({ sessions_without_sets: 2 }))).toMatch(/2 sessões/); expect(withoutSetsText(period())).toBeNull(); });
  it("setsText usa vírgula e singular", () => { expect(setsText(1)).toBe("1 série"); expect(setsText(2.5)).toBe("2,5 séries"); });
  it("comparativo: avisa quando os períodos têm tamanhos diferentes", () => {
    expect(compareNote(map())).toBe("Comparado com a semana anterior.");
    expect(compareNote(map({ period: "4weeks", current: period({ days: 22 }), previous: period({ days: 28 }) }))).toMatch(/22 dias contra 28 dias/);
  });
  it("delta", () => { expect(deltaOf(8, 5)).toEqual({ kind: "up", text: "3 a mais que o anterior" }); expect(deltaOf(2, 5).kind).toBe("down"); expect(deltaOf(4, 4).kind).toBe("same"); });
});

describe("estado vazio", () => {
  it("sem força e sem mobilidade = vazio (nunca mapa zerado)", () => {
    expect(isEmptyPeriod(period({ has_strength: false, sets_total: 0, sets_logged: 0, source: "nenhuma" }))).toBe(true);
    expect(isEmptyPeriod(period({ has_strength: false, mobility: { sessions: 1, minutes: 10, has_data: true, regions: [] } }))).toBe(false);
    expect(EMPTY_TEXT).toBe("Sem treino registrado no período");
  });
});

describe("linhas por músculo", () => {
  it("os 13 músculos, com faixa, comparativo e 'só como apoio'", () => {
    const v = muscleViews(map(), muscleLabel);
    expect(v).toHaveLength(13);
    const chest = v.find((x) => x.key === "chest")!;
    expect(chest).toMatchObject({ label: "Peito", primary: 8, band: 2, delta: { kind: "up" } });
    expect(v.find((x) => x.key === "triceps")).toMatchObject({ primary: 0, secondary: 4, band: 1, supportOnly: true });
  });
  it("sem treino no período anterior não mostra comparativo (nada de '+8 a mais' contra vazio)", () => {
    const v = muscleViews(map({ previous: period({ has_strength: false, sets_total: 0, source: "nenhuma" }) }), muscleLabel);
    expect(v.every((x) => x.delta === null)).toBe(true);
  });
  it("frente + costas cobrem os 13 músculos da lista fechada, sem repetir", () => {
    expect([...BODY_FRONT, ...BODY_BACK].sort()).toEqual([...MUSCLE_KEYS].sort());
  });
});
