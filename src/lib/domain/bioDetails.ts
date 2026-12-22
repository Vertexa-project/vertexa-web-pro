// Leitura das chaves de bioimpedância gravadas em body_assessments.measurements (jsonb). Puro.
import { imcDivergence, SEGMENTS } from "../../../supabase/functions/_shared/docread/validate";
import { formatNumber } from "@/lib/domain/format";
import type { BodyAssessment } from "@/types/db";

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : null;
};

const FIELDS: Array<[key: string, label: string, unit: string, digits: number]> = [
  ["altura_cm", "Altura no laudo", " cm", 0],
  ["imc_laudo", "IMC no laudo", "", 1],
  ["massa_gorda_kg", "Massa gorda", " kg", 1],
  ["massa_magra_kg", "Massa livre de gordura", " kg", 1],
  ["massa_muscular_kg", "Músculo esquelético", " kg", 1],
  ["agua_corporal_l", "Água corporal", " L", 1],
  ["gordura_visceral_nivel", "Gordura visceral", "", 0],
  ["tmb_kcal", "TMB", " kcal", 0],
];

const seg = (a: BodyAssessment) => (a.measurements?.segmentos ?? {}) as { massa_magra_kg?: Record<string, unknown>; gordura_kg?: Record<string, unknown> };

export const hasBioDetails = (a: BodyAssessment): boolean => FIELDS.some(([k]) => num(a.measurements?.[k]) != null) || a.measurements?.segmentos != null;

export function bioDetails(a: BodyAssessment) {
  const m = a.measurements ?? {};
  const values = FIELDS.flatMap(([k, label, unit, digits]) => {
    const n = num(m[k]);
    return n == null ? [] : [{ label, value: `${formatNumber(n, digits)}${unit}` }];
  });
  const kg = (v: unknown) => (num(v) == null ? "—" : `${formatNumber(num(v)!, 2)} kg`);
  const s = seg(a);
  const segments = SEGMENTS.flatMap((p) => {
    const lean = s.massa_magra_kg?.[p.id], fat = s.gordura_kg?.[p.id];
    return lean == null && fat == null ? [] : [{ label: p.label, lean: kg(lean), fat: kg(fat) }];
  });
  // calculado com o peso e a altura DESTA avaliação (se o peso for corrigido depois, o aviso acompanha)
  const calc = imcDivergence(num(m.imc_laudo), num(a.weight), num(m.altura_cm));
  const imcNote = calc == null ? null : `Confira: o IMC do laudo (${formatNumber(num(m.imc_laudo)!, 1)}) não bate com o calculado por peso e altura (${formatNumber(calc, 1)}).`;
  return { values, segments, imcNote };
}
