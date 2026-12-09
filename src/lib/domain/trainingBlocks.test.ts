import { describe, expect, it } from "vitest";
import { blockParts, blockSummary, durationText, isExtraBlock, kindOf, regionName, weeklyText } from "./trainingBlocks";

describe("aquecimento, cardio e mobilidade no plano (textos)", () => {
  it("tempo: segundos, minutos e horas", () => {
    expect([30, 90, 300, 1200, 3600, 5400].map(durationText)).toEqual(["30 s", "1 min 30 s", "5 min", "20 min", "1 h", "1 h 30 min"]);
  });
  it("resumo do bloco, na ordem em que a pessoa lê", () => {
    expect(blockSummary({ kind: "cardio", duration_seconds: 1200, intensity: "Zona 2" })).toBe("20 min · Zona 2");
    expect(blockSummary({ kind: "cardio", duration_seconds: 900, hr_min: 120, hr_max: 140 })).toBe("15 min · FC 120–140 bpm");
    expect(blockSummary({ kind: "cardio", distance_m: 5000 })).toBe("5 km");
    expect(blockSummary({ kind: "cardio", distance_m: 2500, hr_min: 130, hr_max: 130 })).toBe("2,5 km · FC 130 bpm");
    expect(blockSummary({ kind: "mobilidade", sets: 2, duration_seconds: 30, mobility_region: "quadril" })).toBe("2 × 30 s · Quadril");
    expect(blockSummary({ kind: "mobilidade", reps: 10, mobility_region: "coluna_toracica" })).toBe("10 repetições · Coluna torácica");
    expect(blockSummary({ kind: "aquecimento", sets: 2, reps: 1 })).toBe("2 × 1 repetição");
    expect(blockParts({})).toEqual([]);
  });
  it("tipo desconhecido ou ausente é musculação; blocos da semana", () => {
    expect([kindOf({}), kindOf({ kind: "xyz" }), kindOf({ kind: "cardio" })]).toEqual(["forca", "forca", "cardio"]);
    expect([isExtraBlock("forca"), isExtraBlock(null), isExtraBlock("mobilidade")]).toEqual([false, false, true]);
    expect([weeklyText(3), weeklyText(1), weeklyText(7), weeklyText(null)]).toEqual(["3 vezes por semana", "1 vez por semana", "Todos os dias", "Na semana"]);
    expect(regionName("ombros")).toBe("Ombros");
    expect(regionName("joelho")).toBeNull();
  });
});
