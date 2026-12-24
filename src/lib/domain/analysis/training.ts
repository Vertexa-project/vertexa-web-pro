// Treino, mapa muscular, cardio e mobilidade do relatório de análise. Os totais de sessões vêm de patient_adherence e o
// mapa de patient_muscle_map_range (a mesma conta do app); aqui só se agrupa. Puro.
import { averageSessionMinutes } from "@/lib/pdf/dataRules";
import { muscleLabel } from "@/lib/domain/muscles";
import { BAND_LABEL, bandOf, type Band, type MusclePeriodData } from "@/lib/domain/muscleMap";
import { num, variation, withUnit } from "./delta";
import { addDays } from "./period";
import type { AnalysisInput } from "./types";
import type { Metric } from "./body";

export interface MuscleLine { key: string; label: string; band: Band; bandLabel: string; perWeek: number }

/** Séries por semana de cada músculo e a faixa, como na tela. */
export function muscleLines(data: MusclePeriodData): MuscleLine[] {
  return data.muscles.map((m) => {
    const band = bandOf(m.weighted, data.days, "4weeks");
    return { key: m.key, label: muscleLabel(m.key), band, bandLabel: BAND_LABEL[band], perWeek: data.days > 0 ? Math.round((m.weighted * 70) / data.days) / 10 : 0 };
  });
}

/** Semanas de 7 dias contadas a partir do começo do período (a última pode ser menor). */
export function weeksOf(from: string, to: string): Array<{ from: string; to: string }> {
  const out: Array<{ from: string; to: string }> = [];
  for (let d = from; d <= to; d = addDays(d, 7)) {
    const end = addDays(d, 6);
    out.push({ from: d, to: end > to ? to : end });
  }
  return out;
}

/** Treinos feitos sem repetir (um por dia e ficha), a mesma regra da adesão. */
export function doneUnits(done: AnalysisInput["done"], from: string, to: string): Array<{ day: string; workoutId: string | null }> {
  const seen = new Map(done.filter((d) => d.day >= from && d.day <= to).map((d) => [`${d.day}|${d.workoutId ?? ""}`, d]));
  return [...seen.values()];
}

const UPPER = ["chest", "shoulders", "biceps", "forearms", "triceps", "traps", "lats"];
const LOWER = ["quadriceps", "glutes", "hamstrings", "calves"];

export interface TrainingView {
  hasStrength: boolean;
  muscles: MuscleLine[];
  groups: Metric;
  sessions: Metric & { goal: string | null };
  duration: Metric;
  cardio: Metric & { goal: string | null };
  mobility: Metric & { goal: string | null };
  /** planned: a semana já tem a ficha atual (o previsto só vale daí). */
  weeks: Array<{ label: string; done: number; planned: boolean }>;
  plannedPerWeek: number | null;
  /** Dia em que a ficha atual começou, quando foi depois do começo do período (o previsto só conta daí). */
  planSince: string | null;
  divisions: Array<{ letter: string; name: string; times: number; never: boolean }>;
  balance: { upper: number; lower: number } | null;
}

export const shortDay = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

export function buildTraining(input: AnalysisInput): TrainingView {
  const { period, muscle } = input;
  const inCur = (d: string) => d >= period.from && d <= period.to;
  const inPrev = (d: string) => d >= period.prevFrom && d <= period.prevTo;
  const row = input.adherence.current.find((r) => r.area === "treino");
  const feito = row && row.dias_com_registro > 0 ? row.feito : null;

  const lines = muscleLines(muscle.current);
  const trained = muscle.current.has_strength ? lines.filter((l) => l.band > 0).length : null;
  const prevTrained = muscle.previous.has_strength ? muscleLines(muscle.previous).filter((l) => l.band > 0).length : null;

  const avg = (f: (d: string) => boolean) => averageSessionMinutes(input.durations.filter((d) => f(d.day)).map((d) => d.minutes));
  const minutes = (f: (d: string) => boolean) => {
    const list = input.cardio.filter((c) => f(c.day));
    return list.length ? list.reduce((a, c) => a + c.minutes, 0) : null;
  };
  const mob = (p: MusclePeriodData) => (p.mobility.has_data ? p.mobility.minutes : null);
  const metric = (key: string, label: string, cur: number | null, prev: number | null, unit: string): Metric => ({ key, label, value: withUnit(cur, unit, 0), change: variation(cur, prev, unit, 0) });
  const { cardioMinPerWeek, mobilityPerWeek } = input.goals;

  // Todo treino feito no período aparece, também o de uma ficha anterior; o previsto só existe desde a ficha atual.
  const units = doneUnits(input.done, period.from, period.to);
  const total = units.length || feito;
  const prevTotal = doneUnits(input.done, period.prevFrom, period.prevTo).length || null;
  const planSince = row && row.previsto > 0 && row.de > period.from ? shortDay(row.de) : null;
  const planIds = new Set(input.workouts.map((w) => w.id));
  const ever = new Set(input.done.map((d) => d.workoutId).filter((id): id is string => !!id && planIds.has(id)));
  const sum = (keys: string[]) => Math.round(muscle.current.muscles.filter((m) => keys.includes(m.key)).reduce((a, m) => a + m.weighted, 0) * 10) / 10;

  return {
    hasStrength: muscle.current.has_strength,
    muscles: lines,
    groups: { ...metric("grupos", "Grupos treinados", trained, prevTrained, ""), value: trained == null ? withUnit(null, "") : `${trained} de ${lines.length}` },
    sessions: {
      ...metric("sessoes", "Treinos feitos", total, prevTotal, ""),
      value: total == null ? withUnit(null, "") : row && row.previsto > 0 && !planSince ? `${feito ?? 0} de ${row.previsto}` : num(total),
      goal: total != null && planSince ? `ficha atual, desde ${planSince}: ${feito ?? 0} de ${row!.previsto}` : null,
    },
    duration: metric("duracao", "Duração média", avg(inCur), avg(inPrev), " min"),
    cardio: { ...metric("cardio", "Cardio", minutes(inCur), minutes(inPrev), " min"), goal: cardioMinPerWeek ? `meta: ${cardioMinPerWeek} min por semana` : null },
    mobility: { ...metric("mobilidade", "Mobilidade", mob(muscle.current), mob(muscle.previous), " min"), goal: mobilityPerWeek ? `meta: ${mobilityPerWeek} ${mobilityPerWeek === 1 ? "sessão" : "sessões"} por semana` : null },
    weeks: total == null ? [] : weeksOf(period.from, period.to).map((w) => ({ label: shortDay(w.from), done: units.filter((u) => u.day >= w.from && u.day <= w.to).length, planned: !!row && row.previsto > 0 && w.to >= row.de })),
    plannedPerWeek: row && row.previsto > 0 && row.dias_periodo > 0 ? Math.round((row.previsto * 70) / row.dias_periodo) / 10 : null,
    planSince,
    divisions: input.workouts.map((w) => ({ letter: w.letter, name: w.name, times: units.filter((u) => u.workoutId === w.id).length, never: !ever.has(w.id) })),
    balance: muscle.current.has_strength ? { upper: sum(UPPER), lower: sum(LOWER) } : null,
  };
}
