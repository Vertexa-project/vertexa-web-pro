// Entrada do relatório de análise: tudo já lido do servidor. Datas em AAAA-MM-DD.
import type { AdherenceAreaRow } from "@/lib/domain/adherenceAreas";
import type { MusclePeriodData } from "@/lib/domain/muscleMap";
import type { AnalysisPeriod } from "./period";

export interface AdherenceRow extends AdherenceAreaRow { de: string; ate: string }
export interface AssessmentIn { date: string; method: string | null; weight: number | null; fatPct: number | null; measurements: Record<string, unknown> | null }
export interface AnalysisInput {
  period: AnalysisPeriod;
  today: string;
  truncated: boolean;
  patient: { name: string; birthDate: string | null; heightCm: number | null; goal: string | null; targetWeight: number | null };
  professional: { name: string | null; registry: string | null };
  clinicName: string;
  /** Peso atual pela função do painel (até o fim do período). */
  currentWeight: number | null;
  weights: Array<{ date: string; kg: number }>;
  assessments: AssessmentIn[];
  hydration: Array<{ day: string; liters: number }>;
  sleep: Array<{ day: string; hours: number }>;
  exams: Array<{ date: string; name: string }>;
  adherence: { current: AdherenceRow[]; previous: AdherenceRow[] };
  muscle: { current: MusclePeriodData; previous: MusclePeriodData };
  /** Ficha publicada em uso. */
  workouts: Array<{ id: string; letter: string; name: string }>;
  /** Treinos concluídos (aviso do app ou sessão encerrada). */
  done: Array<{ day: string; workoutId: string | null }>;
  durations: Array<{ day: string; minutes: number | null }>;
  cardio: Array<{ day: string; minutes: number }>;
  mobilityDays: string[];
  mealDays: string[];
  goals: { strengthPerWeek: number | null; cardioMinPerWeek: number | null; mobilityPerWeek: number | null };
  nutrition: { title: string | null; targetKcal: number | null; meals: Array<{ name: string; kcal: number | null }> } | null;
  supplements: Array<{ id: string; name: string; kind: string | null; startsOn: string | null; endsOn: string | null; createdOn: string }>;
  intakes: Array<{ supplementId: string; day: string }>;
  milestones: Array<{ title: string; kind: string; dueOn: string; status: string }>;
  pendingExams: string[];
  applications: Array<{ name: string; scheduledOn: string; doneOn: string | null; status: string }>;
  appointments: Array<{ day: string; title: string }>;
}
