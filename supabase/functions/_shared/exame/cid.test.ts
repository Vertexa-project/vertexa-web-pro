import { describe, expect, it, vi } from "vitest";

import { contextSentence } from "./demo.ts";
import { examContext, missingData } from "./facts.ts";
import { MAX_DATA_TEXT, parseDataText } from "./edited.ts";
import { validateJustification } from "./validate.ts";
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

describe("dados usados ajustados pela médica", () => {
  it("limita o tamanho e separa por linha; sem ajuste, vale o prontuário", () => {
    expect(parseDataText(undefined)).toBeUndefined();
    expect(parseDataText(" Peso:  90 kg \n\n")).toBe("Peso: 90 kg");
    expect(parseDataText("x".repeat(MAX_DATA_TEXT + 1))).toBeNull();
    expect(parseDataText(["a"])).toBeNull();
  });
  it("o texto dela substitui os fatos e número fora dele derruba a resposta da IA", () => {
    const t = { id: "t", title: "MAPA", requests: "MAPA.", baseJustification: "" };
    const ctx = { encounterDate: null, facts: [{ id: "peso", label: "Peso", text: "81 kg" }], custom: "Peso: 90 kg." };
    expect(contextSentence(ctx)).toBe("Dados clínicos: Peso: 90 kg.");
    expect(validateJustification({ justification: "Paciente com 90 kg em acompanhamento." }, t, ctx)).not.toBeNull();
    expect(validateJustification({ justification: "Paciente com 81 kg em acompanhamento." }, t, ctx)).toBeNull();
  });
});

describe("aviso de dado faltando", () => {
  it("avisa o que falta sem inventar; idade sai da data de nascimento", () => {
    const empty = examContext(null, { goal: null, currentWeight: null, heightCm: null });
    expect(missingData(empty, false)).toEqual(["peso", "idade", "impressão clínica"]);
    expect(empty.facts).toEqual([]);
    const full = examContext(null, { goal: null, currentWeight: 80, heightCm: null, birthDate: "1990-12-23" }, [], new Date("2026-12-22T12:00:00-03:00"));
    expect(full.facts.find((f) => f.id === "idade")?.text).toBe("35 anos");
    expect(missingData(full, true)).toEqual([]);
  });

  it("código solto no texto não vai para a IA como se fosse CID", async () => {
    let sent = "";
    await suggestCids([{ text: "Hipótese QA C3428" }, { text: "Obesidade E669, prontuário AB-1234" }], async () => new Map(), async (_s, u) => { sent = u; return { suggestions: [] }; });
    expect(sent).toBe("1. Hipótese QA\n2. Obesidade E669, prontuário");
  });
});
