// Quadro #3428 — data ano.mês.dia (InBody) e os campos novos da bioimpedância. Pessoa e números fictícios.
import { describe, expect, it } from "vitest";

import { extractBio } from "./bio.ts";
import { normalizeModelOutput } from "./model.ts";
import { parseDateBR } from "./numbers.ts";
import { validateValue, verifyAgainstText } from "./validate.ts";

const TODAY = "2026-12-22";
const get = (fields: { key: string; value: string | null }[], key: string) => fields.find((f) => f.key === key)?.value ?? null;
const date = (text: string) => get(extractBio([`InBody\nPeso 70,0 kg\n${text}`], TODAY), "data");

describe("data no formato do aparelho", () => {
  it.each([
    ["Data do exame 2026.12.08", "08/12/2026"],
    ["170cm 2026.12.08.", "08/12/2026"],
    ["Data do teste: 2026.08.12", "12/08/2026"],
    ["2026/12/08 09:14", "08/12/2026"],
    ["Data do exame 2026-12-08", "08/12/2026"],
    ["Data do exame 08/12/2026", "08/12/2026"],
    ["Data: 08.12.2026", "08/12/2026"],
    ["Data: 08-12-26", "08/12/2026"],
  ])("%s → %s", (text, br) => expect(date(text)).toBe(br));

  it("parseDateBR aceita ano na frente e recusa data impossível; a conferência também", () => {
    expect(parseDateBR("2026.12.08")).toBe("2026-12-08");
    expect(parseDateBR("2026.13.08")).toBeNull();
    expect(validateValue("bioimpedancia", "data", "2026.12.08", true, TODAY)).toBeNull();
  });

  const read = (value: string) => [{ key: "data", group: null, label: "Data", value, unit: null, required: true, uncertain: false, reason: null, options: null, source: "x", page: 1, confidence: 0.95 }];
  it("confere a data por VALOR: a certa passa, a com dia e mês trocados é marcada", () => {
    expect(verifyAgainstText(read("08/12/2026"), ["Data 2026.12.08"])[0].uncertain).toBe(false);
    expect(verifyAgainstText(read("12/08/2026"), ["Data 2026.12.08"])[0].uncertain).toBe(true);
  });

  const model = (value: string, source: string) => normalizeModelOutput("bioimpedancia", { groups: [], unrecognized: [], fields: [{ key: "data", group: null, label: "Data", value, source, page: 1, confidence: 0.95, options: null }] }, { pages: null, today: TODAY })!.fields.find((f) => f.key === "data")!;
  it("modo IA sem texto (foto): normaliza 2026.12.08 e usa a data impressa se o modelo trocou dia e mês", () => {
    expect(model("2026.12.08", "2026.12.08")).toMatchObject({ value: "08/12/2026", uncertain: false });
    expect(model("08/12/2026", "2026.12.08. 09:14")).toMatchObject({ value: "08/12/2026", uncertain: false });
    expect(model("12/08/2026", "2026.12.08")).toMatchObject({ value: "08/12/2026", uncertain: true });
  });
});

const LAUDO = `Pessoa Fictícia
Data do teste 2026.12.08
Altura 170cm
Peso 70,0 kg
IMC (kg/m²) 24,2
Percentual de gordura 25,0 %
Massa de gordura corporal 17,5 kg
Massa livre de gordura 52,5 kg
Massa magra segmentar
Braço direito 2,80 kg 98,0 %
Braço esquerdo 2,75 kg 97,0 %
Tronco 23,10 kg 99,0 %
Perna direita 8,40 kg 101,0 %
Perna esquerda 8,35 kg 100,0 %
Gordura segmentar
Braço direito 1,10 kg 110,0 %
Braço esquerdo 1,12 kg 111,0 %
Tronco 8,90 kg 140,0 %
Perna direita 2,70 kg 105,0 %
Perna esquerda 2,68 kg 104,0 %`;

describe("altura, IMC, massa gorda e segmentos", () => {
  const f = extractBio([LAUDO], TODAY);
  it("lê os campos novos, sem misturar massa magra com gordura nem pegar o %", () => {
    expect(Object.fromEntries(["altura", "imc", "massa_gorda", "gordura_pct", "massa_magra", "seg_magra_braco_dir", "seg_magra_tronco", "seg_magra_perna_esq", "seg_gord_braco_dir", "seg_gord_tronco", "seg_gord_perna_esq"].map((k) => [k, get(f, k)]))).toEqual({
      altura: "170", imc: "24,2", massa_gorda: "17,5", gordura_pct: "25", massa_magra: "52,5",
      seg_magra_braco_dir: "2,8", seg_magra_tronco: "23,1", seg_magra_perna_esq: "8,35", seg_gord_braco_dir: "1,1", seg_gord_tronco: "8,9", seg_gord_perna_esq: "2,68",
    });
    expect(f.filter((x) => x.uncertain).map((x) => x.key)).toEqual([]);
  });
  it("altura em metros vira cm; IMC que não bate é marcado sem trocar o número", () => {
    const g = extractBio(["Data 08/12/2026\nEstatura 1,70 m\nPeso 70,0 kg\nPercentual de gordura 25 %\nIMC 27,9"], TODAY);
    expect(get(g, "altura")).toBe("170");
    expect(g.find((x) => x.key === "imc")).toMatchObject({ value: "27,9", uncertain: true, reason: expect.stringContaining("24,2") });
  });
  it("laudo sem segmentos não inventa nenhum", () => {
    const g = extractBio(["Data 08/12/2026\nPeso 70 kg\nPercentual de gordura 25 %"], TODAY);
    expect(g.filter((x) => x.key.startsWith("seg_") && x.value)).toEqual([]);
  });
});
