// Adesão e hábitos do relatório de análise. Percentuais por área vêm de patient_adherence; ausência nunca vira 0%. Puro.
import { adherenceDetail, adherenceValue, AREA_LABEL, type AdherenceArea } from "@/lib/domain/adherenceAreas";
import { NO_RECORD, num, variation, withUnit } from "./delta";
import { daysBetween } from "./period";
import { doneUnits, shortDay, weeksOf } from "./training";
import type { AnalysisInput } from "./types";
import type { Metric } from "./body";

export interface AreaView { area: AdherenceArea; label: string; percent: number | null; value: string; detail: string; change: string | null }
export interface Square { key: string; label: string; done: number; total: number; text: string; filled: number | null }

/** O previsto só conta desde que o plano atual existe: quando começou no meio do período, a linha diz desde quando. */
const since = (r: { de: string } | undefined, from: string): string => (r && r.de > from ? ` desde ${shortDay(r.de)}` : "");

export function buildAreas({ adherence, period }: AnalysisInput): AreaView[] {
  return adherence.current.filter((r) => r.previsto > 0 || r.feito > 0).map((r) => ({
    area: r.area, label: AREA_LABEL[r.area], percent: r.percentual, value: adherenceValue(r), detail: `${adherenceDetail(r)}${since(r, period.from) ? ` · conta${since(r, period.from)}` : ""}`,
    change: variation(r.percentual, adherence.previous.find((p) => p.area === r.area)?.percentual ?? null, " p.p.", 0),
  }));
}

/** Rotina em 10 quadrados; sem nenhum registro a linha diz "não registrado" e não pinta nada. */
export function square(key: string, label: string, done: number, total: number, unit: string): Square {
  const recorded = total > 0 && done > 0;
  return { key, label, done, total, text: recorded ? `${done} de ${total} ${unit}` : NO_RECORD, filled: recorded ? Math.min(10, Math.round((done / total) * 10)) : null };
}

export interface SupplementLine { name: string; kind: string; value: string; detail: string }

/** Doses marcadas de cada item dentro da vigência (a mesma regra da adesão do banco). */
export function supplementLines(input: AnalysisInput): SupplementLine[] {
  const { from, to } = input.period;
  const end = to > input.today ? input.today : to;
  return input.supplements.flatMap((s) => {
    const start = s.startsOn ?? s.createdOn;
    const a = start > from ? start : from;
    const b = s.endsOn && s.endsOn < end ? s.endsOn : end;
    if (a > b) return [];
    const total = daysBetween(a, b);
    const taken = new Set(input.intakes.filter((i) => i.supplementId === s.id && i.day >= a && i.day <= b).map((i) => i.day)).size;
    return [{ name: s.name, kind: s.kind === "medication" ? "Remédio" : "Suplemento", value: taken ? `${Math.min(100, Math.round((taken * 100) / total))}%` : NO_RECORD, detail: `${taken} de ${total} ${total === 1 ? "dose" : "doses"}` }];
  });
}

export interface RoutineView {
  areas: AreaView[];
  squares: Square[];
  water: Metric & { days: string };
  sleep: Metric & { days: string };
  weighing: Metric;
  meals: Metric;
  doses: Metric;
  calendar: { weeks: string[]; rows: Array<{ label: string; days: number[] }> };
  supplements: SupplementLine[];
  nutrition: { title: string | null; sum: string; target: string; difference: string | null; meals: number; withKcal: number } | null;
}

export function buildRoutine(input: AnalysisInput): RoutineView {
  const { period } = input;
  const inCur = (d: string) => d >= period.from && d <= period.to;
  const inPrev = (d: string) => d >= period.prevFrom && d <= period.prevTo;
  const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
  const weeks = weeksOf(period.from, period.to);
  const prevWeeks = weeksOf(period.prevFrom, period.prevTo);
  const weekly = (list: typeof weeks) => list.filter((w) => input.weights.some((x) => x.date >= w.from && x.date <= w.to)).length;

  const average = (key: string, label: string, list: Array<{ day: string; v: number }>, unit: string, noun: string) => {
    const cur = mean(list.filter((x) => inCur(x.day)).map((x) => x.v));
    const n = list.filter((x) => inCur(x.day)).length;
    return { key, label, value: withUnit(cur, unit), change: variation(cur, mean(list.filter((x) => inPrev(x.day)).map((x) => x.v)), unit), days: n ? `${n} de ${period.days} ${noun}` : "" };
  };
  const doseRows = (rows: AnalysisInput["adherence"]["current"]) => {
    const list = rows.filter((r) => r.area === "suplementos" || r.area === "remedios");
    const done = list.reduce((a, r) => a + r.feito, 0);
    return { done, total: list.reduce((a, r) => a + r.previsto, 0), recorded: list.some((r) => r.dias_com_registro > 0) };
  };
  const doses = doseRows(input.adherence.current);
  const prevDoses = doseRows(input.adherence.previous);
  const diet = input.adherence.current.find((r) => r.area === "dieta");
  const prevDiet = input.adherence.previous.find((r) => r.area === "dieta");
  const meals = diet && diet.dias_com_registro > 0 ? diet.feito : null;
  const train = input.adherence.current.find((r) => r.area === "treino");
  const waterDays = input.hydration.filter((h) => inCur(h.day)).length;
  const weighed = weekly(weeks);
  const weighedPrev = weekly(prevWeeks);
  const count = (key: string, label: string, cur: number | null, prev: number | null, value: string): Metric => ({ key, label, value: cur == null ? NO_RECORD : value, change: variation(cur, prev, "", 0) });

  const rows: Array<[string, string[]]> = [
    ["Treino", doneUnits(input.done, period.from, period.to).map((u) => u.day)],
    ["Cardio", input.cardio.map((c) => c.day)],
    ["Dieta", input.mealDays],
    ["Suplementos e remédios", input.intakes.map((i) => i.day)],
    ["Água", input.hydration.map((h) => h.day)],
    ["Sono", input.sleep.map((s) => s.day)],
    ["Pesagem", input.weights.map((w) => w.date)],
    ["Mobilidade", input.mobilityDays],
  ];
  const calendarRows = rows
    .map(([label, days]) => ({ label, days: weeks.map((w) => new Set(days.filter((d) => d >= w.from && d <= w.to)).size) }))
    .filter((r) => r.days.some((n) => n > 0));

  const np = input.nutrition;
  const kcals = (np?.meals ?? []).map((m) => m.kcal).filter((k): k is number => k != null);
  const total = kcals.length ? Math.round(kcals.reduce((a, b) => a + b, 0)) : null;

  const trainSquare = square("treino", "Treino", train && train.dias_com_registro > 0 ? train.feito : 0, train?.previsto ?? 0, `treinos${since(train, period.from)}`);
  // treino feito antes da ficha atual não tem previsto para comparar, mas está registrado: a linha diz quantos foram
  const sessions = doneUnits(input.done, period.from, period.to).length;
  if (trainSquare.filled == null && sessions > 0) trainSquare.text = `${sessions} ${sessions === 1 ? "treino" : "treinos"}, sem previsto`;

  return {
    areas: buildAreas(input),
    squares: [
      trainSquare,
      square("pesagem", "Pesagem", weighed, weeks.length, "semanas"),
      square("agua", "Água", waterDays, period.days, "dias"),
      square("doses", "Doses", doses.recorded ? doses.done : 0, doses.total, "doses"),
    ],
    water: average("agua", "Água por dia", input.hydration.map((h) => ({ day: h.day, v: h.liters })), " L", "dias"),
    sleep: average("sono", "Sono por noite", input.sleep.map((s) => ({ day: s.day, v: s.hours })), " h", "noites"),
    weighing: count("pesagem", "Semanas com pesagem", weighed || null, weighedPrev || null, `${weighed} de ${weeks.length}`),
    meals: count("refeicoes", "Refeições marcadas", meals, prevDiet && prevDiet.dias_com_registro > 0 ? prevDiet.feito : null, `${num(meals ?? 0)} de ${diet?.previsto ?? 0}`),
    doses: count("doses", "Doses marcadas", doses.recorded ? doses.done : null, prevDoses.recorded ? prevDoses.done : null, `${doses.done} de ${doses.total}`),
    calendar: { weeks: weeks.map((w) => shortDay(w.from)), rows: calendarRows },
    supplements: supplementLines(input),
    nutrition: np
      ? {
          title: np.title, meals: np.meals.length, withKcal: kcals.length,
          sum: withUnit(total, " kcal", 0), target: withUnit(np.targetKcal, " kcal", 0),
          difference: total != null && np.targetKcal != null ? `${total - np.targetKcal >= 0 ? "+" : "−"}${num(Math.abs(total - np.targetKcal), 0)} kcal` : null,
        }
      : null,
  };
}
