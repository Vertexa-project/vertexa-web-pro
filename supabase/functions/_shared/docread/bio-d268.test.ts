// Quadro #3428, achado D268 (item 1): campo que está no documento não pode ficar vazio porque a IA o pulou.
import { describe, expect, it, vi } from "vitest";

import { completeBioFromImage } from "./bioSecondPass";
import { buildUserPrompt, normalizeModelOutput, unreadable } from "./model";

const PAGE = `InBody · Análise da composição corporal
Nome: Aurora Exemplo (pessoa fictícia)
Altura 165cm Idade 34 Sexo F Data do teste 2026.12.08. 09:14
Peso 68,0 kg
Percentual de gordura 30,0 %
Massa livre de gordura 47,6 kg`;
const f = (key: string, value: string | null, over: Record<string, unknown> = {}) => ({ key, group: null, label: key, value, source: value == null ? null : `${key} ${value}`, page: 1, confidence: 0.95, options: null, ...over });
const raw = (fields: unknown[]) => ({ groups: [], fields, unrecognized: [] });
const read = (fields: unknown[], pages: string[] | null) => normalizeModelOutput("bioimpedancia", raw(fields), { pages, today: "2026-12-22" })!;
const get = (r: ReturnType<typeof read>, key: string) => r.fields.find((x) => x.key === key)!;

describe("PDF com texto: regras completam o que a IA deixou vazio", () => {
  it("Altura não devolvida e massa magra vazia vêm do texto, com o trecho de origem e sem perder o valor", () => {
    const r = read([f("peso", "68"), f("massa_magra", null)], [PAGE]);
    expect(get(r, "altura")).toMatchObject({ value: "165", uncertain: false });
    expect(get(r, "altura").source).toContain("Altura 165cm");
    expect(get(r, "massa_magra")).toMatchObject({ value: "47,6" });
    expect(get(r, "massa_magra").source).toContain("47,6");
  });
  it("não sobrescreve o que a IA leu e não inventa o que não está escrito", () => {
    const r = read([f("peso", "69")], [PAGE]);
    expect(get(r, "peso").value).toBe("69");
    expect(get(r, "agua").value).toBeNull();
    expect(get(r, "imc").value).toBeNull();
  });
});

describe("Foto: no máximo uma segunda leitura, só do que faltou", () => {
  const full = ["data", "peso", "gordura_pct", "massa_magra", "massa_muscular", "altura"].map((k) => f(k, k === "data" ? "08/12/2026" : k === "altura" ? "165" : k === "gordura_pct" ? "30" : k === "massa_muscular" ? "26,1" : k === "peso" ? "68" : "47,6"));
  const without = (k: string) => full.filter((x) => (x as { key: string }).key !== k);
  const ctx = { pages: null, today: "2026-12-22" };

  it("pede só os que faltam, preenche para conferir e não troca o que já veio", async () => {
    const ask = vi.fn(async (_keys: string[]) => raw([f("massa_magra", "47,6"), f("peso", "99")]));
    const r = await completeBioFromImage(read(without("massa_magra"), null), ask, ctx, 18_000);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0][0]).toContain("massa_magra");
    expect(ask.mock.calls[0][0]).not.toContain("peso");
    expect(get(r, "massa_magra")).toMatchObject({ value: "47,6", uncertain: true });
    expect(get(r, "peso").value).toBe("68");
    expect(get(r, "agua").value).toBeNull();
  });
  it("não repete com os campos esperados presentes, leitura lenta ou arquivo ilegível", async () => {
    const ask = vi.fn(async (_keys: string[]) => raw([]));
    await completeBioFromImage(read(full, null), ask, ctx, 18_000);
    await completeBioFromImage(read(without("altura"), null), ask, ctx, 45_000);
    await completeBioFromImage(unreadable("bioimpedancia"), ask, ctx, 1_000);
    expect(ask).not.toHaveBeenCalled();
  });
  it("falha na segunda leitura mantém a primeira", async () => {
    const first = read(without("altura"), null);
    await expect(completeBioFromImage(first, async () => { throw new Error("timeout"); }, ctx, 10_000)).resolves.toBe(first);
  });
  it("o pedido manda percorrer cada chave sem calcular", () => {
    expect(buildUserPrompt("bioimpedancia", null)).toMatch(/uma a uma/);
    // D272: o InBody imprime "Massa livre de gordura"; sem o outro nome a IA deixava massa_magra vazia nas duas leituras
    expect(buildUserPrompt("bioimpedancia", null, ["massa_magra"])).toMatch(/massa_magra = "Massa magra", "Massa livre de gordura"/);
  });
});
