// Dados sintéticos do relatório de análise (nenhum dado real).
import { buildAnalysisModel } from "@/lib/domain/analysis/model";
import { resolveAnalysisPeriod, addDays, type PeriodChoice } from "@/lib/domain/analysis/period";
import type { AdherenceRow, AnalysisInput } from "@/lib/domain/analysis/types";
import type { MusclePeriodData } from "@/lib/domain/muscleMap";
import type { PhotoView } from "../analysis/blocks";
import { syntheticPhoto } from "./fixtures";

export const ANALYSIS_TODAY = "2026-12-16";
const MUSCLES = ["chest", "shoulders", "biceps", "forearms", "abs", "quadriceps", "traps", "lats", "triceps", "lower_back", "glutes", "hamstrings", "calves"];
const SEGMENT_KG = { braco_dir: 2.4, braco_esq: 2.35, tronco: 20.1, perna_dir: 7.6, perna_esq: 7.5 };

export function analysisPeriod(choice: PeriodChoice = "90") {
  const r = resolveAnalysisPeriod(choice, ANALYSIS_TODAY);
  if (!r.ok) throw new Error(r.error);
  return r.period;
}

const muscleData = (days: number, weighted: number[]): MusclePeriodData => ({
  days, from: "", to: "", has_strength: weighted.some((n) => n > 0), sessions: 0, sessions_without_sets: 0, sets_logged: 0, sets_planned: 0, sets_total: 0,
  unclassified_sets: 0, other_sets: 0, source: "registrada",
  muscles: MUSCLES.map((key, i) => ({ key, primary: 0, secondary: 0, weighted: weighted[i] ?? 0, primary_logged: 0, primary_planned: 0, secondary_logged: 0, secondary_planned: 0 })),
  mobility: { sessions: days > 0 ? 9 : 0, minutes: 135, has_data: weighted.some((n) => n > 0), regions: [] },
});

const rows = (from: string, to: string, days: number, values: Array<[AdherenceRow["area"], number, number, string]>): AdherenceRow[] =>
  values.map(([area, previsto, feito, unidade]) => ({
    area, previsto, feito, unidade, dias_periodo: days, dias_com_registro: feito ? Math.min(days, feito) : 0,
    percentual: previsto > 0 && feito > 0 ? Math.min(100, Math.round((feito * 100) / previsto)) : null, de: from, ate: to,
  }));

/** Caso cheio: todas as áreas com registro nos dois períodos. */
export function analysisInput(choice: PeriodChoice = "90"): AnalysisInput {
  const period = analysisPeriod(choice);
  const { from, to, prevFrom, prevTo, days } = period;
  const every = (step: number, start = prevFrom) => Array.from({ length: Math.ceil((days * 2) / step) }, (_, i) => addDays(start, i * step)).filter((d) => d <= to);
  const bio = (date: string, weight: number, fat: number, muscle: number, k: number) => ({
    date, method: "bioimpedancia", weight, fatPct: fat,
    measurements: {
      massa_muscular_kg: muscle, massa_magra_kg: muscle + 20, agua_corporal_l: 33 + k, gordura_visceral_nivel: 11 - k, tmb_kcal: 1420 + k * 15,
      segmentos: { massa_magra_kg: Object.fromEntries(Object.entries(SEGMENT_KG).map(([id, kg]) => [id, kg + k * 0.1])) },
    },
  });
  return {
    period, today: ANALYSIS_TODAY, truncated: false,
    patient: { name: "Mariana Teste da Silva", birthDate: "1988-03-10", heightCm: 165, goal: "Reduzir gordura e ganhar condicionamento", targetWeight: 72 },
    professional: { name: "Dra. Juliana Teste", registry: "CRM-SP 000000" },
    clinicName: "Clínica Teste",
    currentWeight: 78.9,
    weights: every(7).map((date, i) => ({ date, kg: Math.round((85 - i * 0.24) * 10) / 10 })),
    assessments: [bio(addDays(prevFrom, 5), 84.6, 34.1, 25.4, 0), bio(addDays(from, 2), 82, 32.8, 25.8, 1), bio(addDays(from, Math.floor(days / 2)), 80.4, 31.5, 26.1, 2), bio(addDays(to, -4), 79, 29.9, 26.6, 3)],
    hydration: every(2).map((day, i) => ({ day, liters: 1.6 + (i % 4) * 0.2 })),
    sleep: every(3).map((day, i) => ({ day, hours: 6 + (i % 3) * 0.5 })),
    exams: ["Hemograma completo", "Perfil lipídico", "Glicemia e insulina de jejum", "TSH e T4 livre", "Vitamina D"].map((name, i) => ({ date: addDays(from, 5 + i), name })),
    adherence: {
      current: rows(from, to, days, [["treino", 52, 38, "treinos"], ["cardio", 26, 17, "sessões"], ["dieta", 360, 214, "refeições"], ["suplementos", 180, 131, "doses"], ["remedios", 90, 81, "doses"]]),
      previous: rows(prevFrom, prevTo, days, [["treino", 52, 29, "treinos"], ["cardio", 26, 18, "sessões"], ["dieta", 360, 190, "refeições"], ["suplementos", 180, 120, "doses"], ["remedios", 90, 70, "doses"]]),
    },
    muscle: { current: muscleData(days, [150, 110, 80, 0, 40, 200, 30, 290, 96, 20, 170, 60, 0]), previous: muscleData(days, [90, 60, 40, 0, 0, 120, 0, 140, 50, 0, 100, 30, 0]) },
    workouts: ["Peito e tríceps", "Costas e bíceps", "Pernas", "Ombros", "Glúteos", "Corpo inteiro"].map((name, i) => ({ id: `w${i}`, letter: "ABCDEF"[i]!, name })),
    done: every(2).map((day, i) => ({ day, workoutId: `w${i % 5}` })),
    durations: every(2).map((day, i) => ({ day, minutes: i === 3 ? 600 : 48 + (i % 5) * 3 })),
    cardio: every(5).map((day) => ({ day, minutes: 35 })),
    mobilityDays: every(9),
    mealDays: every(2),
    goals: { strengthPerWeek: 4, cardioMinPerWeek: 150, mobilityPerWeek: 2 },
    nutrition: { title: "Plano de teste", targetKcal: 1700, meals: [{ name: "Café", kcal: 380 }, { name: "Almoço", kcal: 620 }, { name: "Lanche", kcal: 220 }, { name: "Jantar", kcal: 560 }] },
    supplements: ["Creatina", "Vitamina D3", "Ômega 3", "Magnésio"].map((name, i) => ({ id: `s${i}`, name, kind: i === 3 ? "medication" : "supplement", startsOn: null, endsOn: null, createdOn: prevFrom })),
    intakes: every(2).flatMap((day) => [0, 1, 3].map((i) => ({ supplementId: `s${i}`, day }))),
    milestones: [
      { title: "Contato de acompanhamento", kind: "contact", dueOn: addDays(to, -20), status: "done" },
      { title: "Repetir bioimpedância", kind: "assessment", dueOn: addDays(to, -3), status: "planned" },
      { title: "Coletar exames", kind: "exams", dueOn: addDays(to, 10), status: "planned" },
      { title: "Consulta de retorno", kind: "consult", dueOn: addDays(to, 24), status: "planned" },
    ],
    pendingExams: ["Ferritina", "Ultrassom de abdome"],
    applications: [-30, -16, -2, 12].map((d) => ({ name: "Medicação de teste", scheduledOn: addDays(to, d), doneOn: d < 0 ? addDays(to, d) : null, status: d < 0 ? "done" : "planned" })),
    appointments: [{ day: addDays(to, 24), title: "Retorno" }],
  };
}

/** Caso quase sem dados: uma pesagem e nada mais. */
export function emptyAnalysisInput(): AnalysisInput {
  const full = analysisInput("30");
  const { from, days } = full.period;
  return {
    ...full,
    patient: { name: "Paciente Teste Vazio", birthDate: null, heightCm: null, goal: null, targetWeight: null },
    professional: { name: null, registry: null },
    currentWeight: 70, weights: [{ date: addDays(from, 3), kg: 70 }],
    assessments: [], hydration: [], sleep: [], exams: [], adherence: { current: [], previous: [] },
    muscle: { current: muscleData(days, []), previous: muscleData(days, []) },
    workouts: [], done: [], durations: [], cardio: [], mobilityDays: [], mealDays: [],
    goals: { strengthPerWeek: null, cardioMinPerWeek: null, mobilityPerWeek: null },
    nutrition: null, supplements: [], intakes: [], milestones: [], pendingExams: [], applications: [], appointments: [],
  };
}

export const analysisPhotos = (): PhotoView[] =>
  ["Frente", "Lado", "Costas"].map((label) => ({ label, before: { uri: syntheticPhoto(205), date: "2026-09-21" }, after: { uri: syntheticPhoto(190), date: "2026-12-07" } }));

export const analysisModel = (input: AnalysisInput) => buildAnalysisModel(input, { before: "2026-09-21", after: "2026-12-07" });
