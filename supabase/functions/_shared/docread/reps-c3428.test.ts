import { describe, expect, it } from "vitest";

import type { ReadField } from "./types";
import { applyRules, splitRepRanges } from "./validate";

const f = (o: Partial<ReadField>): ReadField => ({ key: "d0.e0.reps", label: "Supino · repetições", group: "d0", value: null, unit: null, uncertain: false, reason: null, options: null, required: false, source: "Supino 4 8-10", page: 1, confidence: 0.9, ...o } as ReadField);
const read = (l: ReadField[]) => applyRules("treino", splitRepRanges(l)); // mesma ordem da leitura por IA (model.ts)
const short = (l: ReadField[]) => l.map((x) => [x.key, x.value, x.uncertain]);

describe("faixa de repetições (Quadro #3428, foto de ficha)", () => {
  it.each(["8-10", "8–10", "8 a 10"])("«%s» num campo só vira mínimo e máximo", (value) => {
    expect(short(read([f({ value })]))).toEqual([["d0.e0.reps", "8", false], ["d0.e0.repsmax", "10", false]]);
  });
  it("em branco com opções (jeito antigo da IA) também", () => {
    expect(short(read([f({ options: ["8", "9", "10"], uncertain: true, confidence: 0.5 })]))).toEqual([["d0.e0.reps", "8", false], ["d0.e0.repsmax", "10", false]]);
  });
  it("número único, máximo já lido e texto que não é faixa ficam como estão", () => {
    expect(short(read([f({ value: "12" })]))).toEqual([["d0.e0.reps", "12", false]]);
    expect(read([f({ value: "6" }), f({ key: "d0.e0.repsmax", value: "8" })])).toHaveLength(2);
    expect(short(read([f({ value: "falha" })]))).toEqual([["d0.e0.reps", "falha", true]]);
  });
});
