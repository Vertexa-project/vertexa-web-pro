import { describe, expect, it, vi } from "vitest";

import { NO_DIAGNOSIS, NO_MATCH, suggestCids, type CidLookup } from "./cid.ts";

const TABLE: Record<string, string> = { "E66.9": "Obesidade não especificada", "I10": "Hipertensão essencial (primária)", "E11.9": "Diabetes sem complicações" };
const lookup: CidLookup = async (codes) => new Map(codes.filter((c) => TABLE[c]).map((c) => [c, TABLE[c]!]));

describe("CID sugerido", () => {
  it("sem diagnóstico no prontuário não sugere nada, não chama a IA e diz isso", async () => {
    const ask = vi.fn();
    expect(await suggestCids([], lookup, ask)).toEqual({ suggestions: [], note: NO_DIAGNOSIS });
    expect(ask).not.toHaveBeenCalled();
  });
  it("usa o CID do diagnóstico registrado (com ou sem ponto) e o nome da tabela", async () => {
    const r = await suggestCids([{ text: "Obesidade", cid: "e669" }, { text: "HAS (I10)" }], lookup, null);
    expect(r.suggestions).toEqual([{ code: "E66.9", label: TABLE["E66.9"], source: "Obesidade" }, { code: "I10", label: TABLE.I10, source: "HAS (I10)" }]);
  });
  it("código fora da tabela é descartado, venha do prontuário ou da IA", async () => {
    const ask = vi.fn(async () => ({ suggestions: [{ index: 1, code: "E99.9" }, { index: 2, code: "E11.9" }, { index: 9, code: "I10" }] }));
    const r = await suggestCids([{ text: "Sobrepeso" }, { text: "Diabetes tipo 2" }, { text: "Outro", cid: "Z99.99" }], lookup, ask);
    expect(r.suggestions.map((s) => s.code)).toEqual(["E11.9"]);
    expect((await suggestCids([{ text: "x", cid: "A99" }], lookup, null)).note).toBe(NO_MATCH);
  });
});
