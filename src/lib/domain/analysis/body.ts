// Peso, gordura, músculo e bioimpedância do relatório de análise, cada um contra o período anterior. Puro.
import { SEGMENTS } from "../../../../supabase/functions/_shared/docread/validate";
import { NO_PREVIOUS, num, variation, withUnit } from "./delta";
import type { AnalysisInput, AssessmentIn } from "./types";

export interface Metric { key: string; label: string; value: string; change: string | null }

const toNum = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : null;
};
const inRange = (d: string, from: string, to: string) => d >= from && d <= to;
const lastWith = (list: readonly AssessmentIn[], get: (a: AssessmentIn) => number | null) => [...list].reverse().find((a) => get(a) != null) ?? null;

const BIO: ReadonlyArray<[key: string, label: string, unit: string, digits: number, get: (a: AssessmentIn) => number | null]> = [
  ["peso", "Peso na avaliação", " kg", 1, (a) => a.weight],
  ["gordura", "Gordura corporal", "%", 1, (a) => a.fatPct],
  ["musculo", "Massa muscular", " kg", 1, (a) => toNum(a.measurements?.massa_muscular_kg)],
  ["magra", "Massa livre de gordura", " kg", 1, (a) => toNum(a.measurements?.massa_magra_kg)],
  ["agua", "Água no corpo", " L", 1, (a) => toNum(a.measurements?.agua_corporal_l)],
  ["visceral", "Gordura visceral", "", 0, (a) => toNum(a.measurements?.gordura_visceral_nivel)],
  ["tmb", "Gasto em repouso", " kcal", 0, (a) => toNum(a.measurements?.tmb_kcal)],
  ...SEGMENTS.map((s): [string, string, string, number, (a: AssessmentIn) => number | null] => [
    s.id, `Massa magra: ${s.label.toLowerCase()}`, " kg", 2,
    (a) => toNum((a.measurements?.segmentos as { massa_magra_kg?: Record<string, unknown> } | undefined)?.massa_magra_kg?.[s.id]),
  ]),
];

/** Gordura só se compara entre avaliações do mesmo método. */
function change(key: string, cur: AssessmentIn, prev: AssessmentIn | null, get: (a: AssessmentIn) => number | null, unit: string, digits: number): string | null {
  if (key === "gordura" && prev && prev.method !== cur.method) return "método diferente do período anterior";
  return variation(get(cur), prev ? get(prev) : null, key === "gordura" ? " p.p." : unit, digits);
}

export interface BioRow { key: string; label: string; before: string; after: string; change: string }
export interface BodyView {
  weight: Metric; fat: Metric; muscle: Metric;
  /** Água, gordura visceral, gasto em repouso: só o que foi medido. */
  extras: Metric[];
  segments: Metric[];
  bioDates: { before: string | null; after: string | null };
  bioRows: BioRow[];
  measures: Array<{ date: string; weight: string; fat: string; muscle: string }>;
}

/** Avaliação mais próxima de uma data (a das fotos). */
function nearest(list: readonly AssessmentIn[], day: string): AssessmentIn | null {
  const dist = (a: AssessmentIn) => Math.abs(Date.parse(a.date) - Date.parse(day));
  return list.reduce<AssessmentIn | null>((best, a) => (!best || dist(a) < dist(best) ? a : best), null);
}

/** Bio "nas mesmas datas" das fotos; sem fotos (ou se caírem na mesma avaliação), a primeira e a última do período. */
export function bioPair(list: readonly AssessmentIn[], photoDates: { before: string | null; after: string | null }): [AssessmentIn | null, AssessmentIn | null] {
  if (list.length < 2) return [null, list[0] ?? null];
  if (photoDates.before && photoDates.after) {
    const a = nearest(list, photoDates.before);
    const b = nearest(list, photoDates.after);
    if (a && b && a !== b) return [a, b];
  }
  return [list[0]!, list[list.length - 1]!];
}

export function buildBody(input: AnalysisInput, photoDates: { before: string | null; after: string | null }): BodyView {
  const { from, to, prevFrom, prevTo } = input.period;
  const all = [...input.assessments].sort((a, b) => a.date.localeCompare(b.date));
  const cur = all.filter((a) => inRange(a.date, from, to));
  const prev = all.filter((a) => inRange(a.date, prevFrom, prevTo));
  const metric = ([key, label, unit, digits, get]: (typeof BIO)[number]): Metric => {
    const c = lastWith(cur, get);
    return { key, label, value: withUnit(c ? get(c) : null, unit, digits), change: c ? change(key, c, lastWith(prev, get), get, unit, digits) : null };
  };
  const byKey = new Map(BIO.map((b) => [b[0], b]));
  const metrics = (keys: readonly string[]) => keys.map((k) => metric(byKey.get(k)!));

  const weights = [...input.weights].sort((a, b) => a.date.localeCompare(b.date));
  const curW = weights.filter((w) => inRange(w.date, from, to));
  const prevW = weights.filter((w) => inRange(w.date, prevFrom, prevTo));
  const weightNow = curW.length ? input.currentWeight ?? curW[curW.length - 1]!.kg : null;
  const weight: Metric = { key: "peso", label: "Peso", value: withUnit(weightNow, " kg"), change: variation(weightNow, prevW.length ? prevW[prevW.length - 1]!.kg : null, " kg") };

  const [before, after] = bioPair(cur, photoDates);
  const bioRows = after
    ? BIO.flatMap(([key, label, unit, digits, get]) => {
        if (get(after) == null && (!before || get(before) == null)) return [];
        const p = lastWith(prev, get);
        return [{
          key, label,
          before: before && get(before) != null ? `${num(get(before)!, digits)}${unit}` : "",
          after: get(after) != null ? `${num(get(after)!, digits)}${unit}` : "",
          change: get(after) != null ? change(key, after, p, get, unit, digits) ?? NO_PREVIOUS : "",
        }];
      })
    : [];

  return {
    weight,
    fat: metric(byKey.get("gordura")!),
    muscle: metric(byKey.get("musculo")!),
    extras: metrics(["agua", "visceral", "tmb"]).filter((m) => m.change != null),
    segments: metrics(SEGMENTS.map((s) => s.id)).filter((m) => m.change != null),
    bioDates: { before: before?.date ?? null, after: after?.date ?? null },
    bioRows,
    measures: cur.slice(-5).map((a) => ({
      date: a.date,
      weight: a.weight != null ? `${num(a.weight)} kg` : "",
      fat: a.fatPct != null ? `${num(a.fatPct)}%` : "",
      muscle: toNum(a.measurements?.massa_muscular_kg) != null ? `${num(toNum(a.measurements?.massa_muscular_kg)!)} kg` : "",
    })),
  };
}
