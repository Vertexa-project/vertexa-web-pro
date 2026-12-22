// Quadro #3428 — do laudo conferido ao que a Antropometria mostra (sem migração: tudo em measurements).
import { describe, expect, it } from "vitest";

import { extractBio } from "../../../supabase/functions/_shared/docread/bio";
import { bioDetails, hasBioDetails } from "./bioDetails";
import { buildAssessment, initConference } from "./docImport";

const PAGES = ["Data do teste 2026.12.08\nAltura 170cm\nPeso 70,0 kg\nIMC 27,9\nPercentual de gordura 25 %\nMassa gorda 17,5 kg\nMassa magra segmentar\nBraço direito 2,80 kg\nGordura segmentar\nTronco 8,90 kg"];
const result = { kind: "bioimpedancia" as const, mode: "demo" as const, groups: [], fields: extractBio(PAGES, "2026-12-22"), notice: null, warnings: [], unrecognized: [], legible: true };

describe("bioimpedância em measurements", () => {
  const v = buildAssessment(initConference(result), "2026-12-22");
  it("grava altura, IMC do laudo (marcado quando diverge), massa gorda e segmentos, com a data certa", () => {
    expect(v).toMatchObject({ ok: true, value: { assessed_at: "2026-12-08", measurements: {
      altura_cm: 170, imc_laudo: 27.9, imc_divergente: true, massa_gorda_kg: 17.5,
      segmentos: { massa_magra_kg: { braco_dir: 2.8 }, gordura_kg: { tronco: 8.9 } },
    } } });
  });
  it("a tela mostra os valores, os segmentos e o aviso de IMC", () => {
    if (!v.ok) throw new Error(v.error);
    const a = { id: "a", weight: v.value.weight, measurements: v.value.measurements } as never;
    expect(hasBioDetails(a)).toBe(true);
    const d = bioDetails(a);
    expect(d.values.map((x) => x.label)).toEqual(["Altura no laudo", "IMC no laudo", "Massa gorda"]);
    expect(d.segments.map((s) => s.label)).toEqual(["Braço direito", "Tronco"]);
    expect(d.imcNote).toContain("24,2");
  });
  it("avaliação manual (só circunferência) não mostra o bloco", () => {
    expect(hasBioDetails({ measurements: { cintura: 80 } } as never)).toBe(false);
  });
});
