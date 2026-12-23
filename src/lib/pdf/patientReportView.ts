// Visão do Relatório do paciente para o modelo novo do cliente (Quadro #3180, parte 2): números prontos para os painéis, gráficos e
// notas. Puro e testável; tudo sai do JSON da RPC export_patient_report e das regras de dataRules (peso validado, cobertura, VRI).
import type { AdherenceAreaRow } from "@/lib/domain/adherenceAreas";
import type { ReportExportResponse } from "@/lib/api/report";
import { methodLabel } from "@/lib/domain/anthropometry";
import { muscleGroupLabelSafe, muscleStatusLabelSafe } from "@/lib/domain/reportLabels";
import { brtDay, coverage, fatMethodCheck, fmtCompact, planImportIssues, present, recordCoverage, trainingSyncNote, type Coverage, type PlanMeal } from "./dataRules";

const toNum = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const arr = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? (v as Array<Record<string, unknown>>) : []);
const day = (v: unknown): string => (typeof v === "string" ? brtDay(v) : "");
const DAY_MS = 86400000;
const dayMs = (d: string): number => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
/** Segunda-feira (AAAA-MM-DD) da semana do dia. */
export function mondayOf(d: string): string {
  const t = dayMs(d);
  const dow = (new Date(t).getUTCDay() + 6) % 7;
  return new Date(t - dow * DAY_MS).toISOString().slice(0, 10);
}

export interface HabitWeeks {
  /** Segundas-feiras (AAAA-MM-DD) do período. */
  weeks: string[];
  rows: Array<{ key: string; label: string; counts: number[]; total: number }>;
}
/** Dias com registro por semana e por hábito (peso, hidratação, sono, suplementos). Só entram os hábitos com ao menos um dia. */
export function habitWeeks(from: string, to: string, series: Record<string, { label: string; days: string[] }>): HabitWeeks {
  const weeks: string[] = [];
  for (let m = dayMs(mondayOf(from)); m <= dayMs(to); m += 7 * DAY_MS) weeks.push(new Date(m).toISOString().slice(0, 10));
  const rows = Object.entries(series)
    .map(([key, s]) => {
      const uniq = Array.from(new Set(s.days.filter((d) => d >= from && d <= to)));
      const counts = weeks.map((w) => uniq.filter((d) => mondayOf(d) === w).length);
      return { key, label: s.label, counts, total: uniq.length };
    })
    .filter((r) => r.total > 0);
  return { weeks, rows };
}

export interface ReportDayAvg {
  avg: number;
  /** Dias com registro. */
  n: number;
  best: { value: number; day: string };
  /** Média por semana (segunda-feira, média, dias). */
  weekly: Array<{ week: string; avg: number; n: number }>;
}
export function dayAverages(list: ReadonlyArray<{ day: string; value: number }>): ReportDayAvg | null {
  if (list.length === 0) return null;
  const sum = list.reduce((a, x) => a + x.value, 0);
  const best = list.reduce((a, x) => (x.value > a.value ? x : a), list[0]!);
  const wk = new Map<string, { s: number; n: number }>();
  for (const x of list) {
    const k = mondayOf(x.day);
    const w = wk.get(k) ?? { s: 0, n: 0 };
    w.s += x.value;
    w.n += 1;
    wk.set(k, w);
  }
  return { avg: sum / list.length, n: list.length, best: { value: best.value, day: best.day }, weekly: [...wk.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([week, w]) => ({ week, avg: w.s / w.n, n: w.n })) };
}

export interface SourceRow {
  label: string;
  source: string;
  count: string;
}

export interface PatientReportView {
  periodDays: number;
  from: string;
  to: string;
  goalKg: number | null;
  weightPoints: Array<{ date: string; weight: number; source: string }>;
  /** Pesagens do app + peso das avaliações clínicas (source "assessment"), igual à série dos PDFs de evolução e pontos. */
  weightSeries: Array<{ date: string; weight: number; source: string }>;
  adherence: { score: number | null; level: string | null; streak: number | null; weeklyRate: number | null; coverage: Coverage; calculatedAt?: string | null } | null;
  /** Adesão por área no período (public.patient_adherence). */
  areas?: AdherenceAreaRow[];
  /** Peso atual (mesma função do painel e do app). */
  currentKg?: number | null;
  fatCount: number;
  lastFat: { pct: number; method: string | null; date: string } | null;
  fatFirst: { pct: number; date: string } | null;
  fatCheck: { comparable: boolean; note: string | null };
  composition: { weight: number; fatPct: number; method: string | null; date: string; count: number } | null;
  hydration: ReportDayAvg | null;
  sleep: (ReportDayAvg & { quality: number | null }) | null;
  habits: HabitWeeks;
  overall: Coverage;
  supplements: Array<{ name: string; kind: string; dose: string; frequency: string; taken: number | null }>;
  intakes: { taken: number; possible: number; days: number } | null;
  recovery: Array<{ group: string; status: string; last: string | null }>;
  recoveryDates: string[];
  executions: Array<{ date: string; name: string; dur: number | null }>;
  syncNote: string | null;
  plan: { title: string | null; meals: PlanMeal[]; issues: ReturnType<typeof planImportIssues> } | null;
  events: Array<{ date: string; label: string; kind: "peso" | "habitos" | "docs" | "consulta" }>;
  sources: SourceRow[];
}

const n = (c: number, one: string, many: string): string => `${c} ${c === 1 ? one : many}`;

export function buildPatientReportView(rpc: ReportExportResponse, activityDates?: readonly string[]): PatientReportView {
  const sec = rpc.sections ?? {};
  const from = day(rpc.meta.from);
  const to = day(rpc.meta.to);
  const nDays = Math.max(0, Math.round((dayMs(to) - dayMs(from)) / DAY_MS) + 1);

  const weightPoints = arr(sec.weight)
    .map((x) => ({ date: day(x.measured_at), weight: toNum(x.weight_kg) as number, source: (x.source as string | null) ?? "app" }))
    .filter((x) => x.date && Number.isFinite(x.weight) && x.source !== "assessment");
  const assess = arr(sec.anthropometry).map((a) => ({ date: day(a.assessed_at), weight: toNum(a.weight), fat: toNum(a.body_fat_pct), method: (a.method as string | null) ?? null })).filter((a) => a.date).sort((a, b) => a.date.localeCompare(b.date));
  const fats = assess.filter((a) => a.fat != null);
  const lastFat = fats[fats.length - 1];
  const compSrc = [...fats].reverse().find((a) => a.weight != null);

  const hydDays = arr(sec.hydration).map((h) => ({ day: day(h.day), value: toNum(h.liters) as number })).filter((h) => h.day && Number.isFinite(h.value));
  const sleepDays = arr(sec.sleep).map((r) => ({ day: day(r.day), value: toNum(r.hours) as number, q: toNum(r.quality) })).filter((r) => r.day && Number.isFinite(r.value));
  const intakeDays = arr(sec.supplement_intakes).map((i) => ({ day: day(i.day), taken: toNum(i.taken) ?? 0, total: toNum(i.total), possible: toNum(i.possible) })).filter((i) => i.day);
  const sleepAvg = dayAverages(sleepDays);
  const rated = sleepDays.filter((r) => r.q != null);

  const habits = habitWeeks(from, to, {
    weight: { label: "Peso", days: weightPoints.map((w) => w.date) },
    hydration: { label: "Hidratação", days: hydDays.map((h) => h.day) },
    sleep: { label: "Sono", days: sleepDays.map((r) => r.day) },
    supplements: { label: "Suplementos", days: intakeDays.filter((i) => i.taken > 0).map((i) => i.day) },
  });

  const execs = arr(sec.workout_execution).map((e) => ({ date: day(e.performed_on), name: (e.workout_name as string) || "", dur: toNum(e.total_duration_min) })).filter((e) => e.date).sort((a, b) => b.date.localeCompare(a.date));
  const recovery = arr(sec.recovery).map((r) => ({ group: muscleGroupLabelSafe(r.muscle_group as string), status: muscleStatusLabelSafe(r.status as string), last: r.last_trained_at ? day(r.last_trained_at) : null }));
  const recoveryDates = recovery.map((r) => r.last).filter((d): d is string => Boolean(d));

  const allRecords: string[] = [
    ...(activityDates ?? []),
    ...weightPoints.map((w) => w.date),
    ...assess.map((a) => a.date),
    ...hydDays.map((h) => h.day),
    ...sleepDays.map((r) => r.day),
    ...intakeDays.filter((i) => i.taken > 0).map((i) => i.day),
    ...execs.map((e) => e.date),
    ...arr(sec.timeline).map((t) => day(t.created_at)),
  ].filter(Boolean);
  const overall = recordCoverage(allRecords, from, to);

  const a = (sec.adherence && typeof sec.adherence === "object" ? sec.adherence : null) as Record<string, unknown> | null;
  const taken = intakeDays.reduce((s, i) => s + i.taken, 0);
  const hasPossible = intakeDays.some((i) => i.possible != null);
  const possible = hasPossible ? Math.max(0, ...intakeDays.map((i) => i.possible ?? 0)) : Math.max(0, ...intakeDays.map((i) => i.total ?? 0)) * nDays;
  // Período sem nenhuma marcação: a RPC não devolve linha de dose, então o previsto vem da adesão por área do mesmo pacote
  // (suplementos + remédios), o mesmo número da tela: "0 de 35", em vez de a linha sumir (D282).
  const plannedDoses = (arr(a?.areas) as unknown as AdherenceAreaRow[])
    .filter((r) => r.area === "suplementos" || r.area === "remedios")
    .reduce((s, r) => s + Math.max(0, Number(r.previsto) || 0), 0);

  const np = (sec.nutrition_plan && typeof sec.nutrition_plan === "object" ? sec.nutrition_plan : null) as Record<string, unknown> | null;
  const meals: PlanMeal[] = arr(np?.meals).map((m) => ({ time: (m.time as string) || "", name: (m.name as string) || "", calories: toNum(m.calories) }));

  const docs = arr(sec.documents).filter((d) => d.kind === "exam");
  const appts = arr(sec.appointments);
  const events: PatientReportView["events"] = [
    ...weightPoints.map((w) => ({ date: w.date, label: "Pesagem", kind: "peso" as const })),
    ...hydDays.map((h) => ({ date: h.day, label: "Hábitos", kind: "habitos" as const })),
    ...docs.map((d) => ({ date: day(d.exam_date || d.uploaded_at), label: "Exame", kind: "docs" as const })),
    ...appts.map((p) => ({ date: day(p.starts_at), label: "Atendimento", kind: "consulta" as const })),
  ].filter((e) => e.date);

  const sources: SourceRow[] = [
    weightPoints.length ? { label: "Pesagens", source: "App do paciente", count: String(weightPoints.length) } : null,
    assess.length ? { label: "Avaliação clínica", source: assess.map((x) => (x.method ? methodLabel(x.method) : "")).find(present) ?? "Avaliação clínica", count: String(assess.length) } : null,
    hydDays.length + sleepDays.length + intakeDays.length > 0 ? { label: "Hábitos", source: "App do paciente", count: n(hydDays.length + sleepDays.length + intakeDays.length, "registro", "registros") } : null,
    execs.length ? { label: "Treino", source: "App do paciente", count: n(execs.length, "sessão", "sessões") } : null,
    meals.length ? { label: "Dieta", source: "Plano ativo", count: n(meals.length, "refeição", "refeições") } : null,
    recovery.length ? { label: "Recuperação", source: "Mapa muscular do app", count: n(recovery.length, "grupo", "grupos") } : null,
    docs.length ? { label: "Exames", source: "Documentos do paciente", count: String(docs.length) } : null,
  ].filter((x): x is SourceRow => x !== null);

  return {
    periodDays: nDays,
    from,
    to,
    goalKg: toNum((rpc.patient ?? {}).target_weight),
    weightPoints,
    weightSeries: [
      ...weightPoints,
      ...assess.filter((a) => a.weight != null && Number.isFinite(a.weight)).map((a) => ({ date: a.date, weight: a.weight as number, source: "assessment" })),
    ].sort((x, y) => x.date.localeCompare(y.date)),
    adherence: a ? { score: toNum(a.score), level: (a.level as string | null) ?? null, streak: toNum(a.streak), weeklyRate: toNum(a.weekly_completion_rate), coverage: coverage(overall.daysWith, overall.days), calculatedAt: (a.calculated_at as string | null) ?? null } : null,
    areas: arr(a?.areas) as unknown as AdherenceAreaRow[],
    currentKg: toNum((rpc.patient ?? {}).current_weight),
    fatCount: fats.length,
    fatFirst: fats[0] ? { pct: fats[0].fat as number, date: fats[0].date } : null,
    fatCheck: fatMethodCheck(assess.map((a) => ({ body_fat_pct: a.fat, method: a.method }))),
    lastFat: lastFat ? { pct: lastFat.fat as number, method: lastFat.method ? methodLabel(lastFat.method) : null, date: lastFat.date } : null,
    composition: compSrc ? { weight: compSrc.weight as number, fatPct: compSrc.fat as number, method: compSrc.method ? methodLabel(compSrc.method) : null, date: compSrc.date, count: fats.length } : null,
    hydration: dayAverages(hydDays),
    sleep: sleepAvg ? { ...sleepAvg, quality: rated.length ? rated.reduce((s, r) => s + (r.q as number), 0) / rated.length : null } : null,
    habits,
    overall,
    supplements: arr(sec.supplements).map((x) => ({ name: (x.name as string) || "", kind: x.kind === "medication" ? "Medicamento" : "Suplemento", dose: (x.dose as string) || "", frequency: (x.time_label as string) || "", taken: null })),
    intakes: intakeDays.length ? { taken, possible, days: intakeDays.filter((i) => i.taken > 0).length } : plannedDoses > 0 ? { taken: 0, possible: plannedDoses, days: 0 } : null,
    recovery,
    recoveryDates,
    executions: execs,
    syncNote: "workout_execution" in sec ? trainingSyncNote(execs.length, recoveryDates, from, to) : null,
    plan: np ? { title: (np.title as string) || null, meals, issues: planImportIssues(meals) } : null,
    events,
    sources,
  };
}

/** "2,3" a partir de litros/horas, uma casa. */
export const oneDecimal = (v: number): string => fmtCompact(Math.round(v * 10) / 10, 1) ?? "";
