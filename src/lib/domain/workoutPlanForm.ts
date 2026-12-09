// Formulário do editor de treino (strings como digitado) ↔ plano salvo / rascunho guardado. Regras PURAS (Quadro #2693).
import type { WeekBlockInput, WorkoutExerciseInput, WorkoutInput } from "@/lib/api/planMutations";
import type { WorkoutPlanDraftPayload } from "@/lib/api/workoutPlanDraft";
import { isExtraBlock, kindOf, type WeekBlock } from "@/lib/domain/trainingBlocks";
import type { WorkoutPlanFull } from "@/types/db";

export interface ExerciseForm {
  name: string;
  muscleGroups: string;
  sets: string;
  reps: string;
  load: string;
  /** Instrução do exercício (texto livre, o paciente lê no app). */
  notes: string;
  /** Intervalo em segundos. */
  rest: string;
  /** Quadro #2660: tipo e campos de aquecimento, cardio e mobilidade — o editor não mexe, só devolve como estavam ao salvar. */
  block?: Pick<WorkoutExerciseInput, "kind" | "duration_seconds" | "distance_m" | "intensity" | "hr_min" | "hr_max" | "mobility_region" | "library_id">;
}
export interface WorkoutForm {
  letter: string;
  name: string;
  muscle: string;
  minutes: string;
  exercises: ExerciseForm[];
}
export interface PlanForm {
  title: string;
  goal: string;
  workouts: WorkoutForm[];
  /** Blocos da semana toda: preservados como estão. */
  weekBlocks?: WeekBlock[];
}

export const emptyExercise = (): ExerciseForm => ({ name: "", muscleGroups: "", sets: "", reps: "", load: "", notes: "", rest: "" });
export const emptyWorkout = (): WorkoutForm => ({ letter: "", name: "", muscle: "", minutes: "", exercises: [emptyExercise()] });

const blockOf = (ex: WorkoutExerciseInput): ExerciseForm["block"] => ({
  kind: kindOf(ex), duration_seconds: ex.duration_seconds ?? null, distance_m: ex.distance_m ?? null, intensity: ex.intensity ?? null,
  hr_min: ex.hr_min ?? null, hr_max: ex.hr_max ?? null, mobility_region: ex.mobility_region ?? null, library_id: ex.library_id ?? null,
});

export function fromExisting(plan: WorkoutPlanFull | null): PlanForm {
  if (!plan) return { title: "", goal: "", workouts: [emptyWorkout()] };
  return {
    title: plan.title,
    goal: plan.goal ?? "",
    weekBlocks: plan.week_blocks ?? [],
    workouts: plan.workouts.map((w) => ({
      letter: w.letter ?? "",
      name: w.name,
      muscle: w.primary_muscle_group ?? "",
      minutes: w.estimated_minutes?.toString() ?? "",
      exercises: w.workout_exercises.length
        ? w.workout_exercises.map((ex) => ({
            name: ex.name,
            muscleGroups: (ex.muscle_groups ?? []).join(", "),
            sets: ex.sets?.toString() ?? "",
            reps: ex.reps?.toString() ?? "",
            load: ex.load_kg?.toString() ?? "",
            notes: ex.notes ?? "",
            rest: ex.rest_seconds?.toString() ?? "",
            ...(isExtraBlock(ex.kind) ? { block: blockOf(ex as unknown as WorkoutExerciseInput) } : {}),
          }))
        : [emptyExercise()],
    })),
  };
}

/** Rascunho guardado → formulário. Treino sem exercício volta com uma linha em branco para preencher. */
export function formFromDraftPayload(p: WorkoutPlanDraftPayload): PlanForm {
  return {
    title: p.title,
    goal: p.goal ?? "",
    weekBlocks: (p.weekBlocks ?? []) as unknown as WeekBlock[],
    workouts: (p.workouts ?? []).map((w) => ({
      letter: w.letter ?? "",
      name: w.name,
      muscle: w.primary_muscle_group ?? "",
      minutes: w.estimated_minutes?.toString() ?? "",
      exercises: w.exercises.length
        ? w.exercises.map((ex) => ({
            name: ex.name,
            muscleGroups: (ex.muscle_groups ?? []).join(", "),
            sets: ex.sets?.toString() ?? "",
            reps: ex.reps?.toString() ?? "",
            load: ex.load_kg?.toString() ?? "",
            notes: ex.notes ?? "",
            rest: ex.rest_seconds?.toString() ?? "",
            ...(isExtraBlock(ex.kind) ? { block: blockOf(ex) } : {}),
          }))
        : [emptyExercise()],
    })),
  };
}

/** Só os treinos com nome; só as linhas de exercício com nome. `muscleFallback` completa o grupo muscular pela Biblioteca. */
export function buildWorkoutInputs(workouts: WorkoutForm[], muscleFallback: (exerciseName: string) => string[]): WorkoutInput[] {
  return workouts
    .filter((w) => w.name.trim())
    .map((w) => ({
      letter: w.letter.trim() || null,
      name: w.name.trim(),
      primary_muscle_group: w.muscle.trim() || null,
      estimated_minutes: w.minutes ? Number(w.minutes) : null,
      exercises: w.exercises
        .filter((e) => e.name.trim())
        .map((e) => {
          const typed = e.muscleGroups.split(",").map((s) => s.trim()).filter(Boolean);
          return {
            name: e.name.trim(),
            muscle_groups: typed.length > 0 ? typed : muscleFallback(e.name),
            sets: e.sets ? Number(e.sets) : null,
            reps: e.reps ? Number(e.reps) : null,
            load_kg: e.load ? Number(e.load) : null,
            notes: e.notes.trim() || null,
            rest_seconds: e.rest ? Number(e.rest) : null,
            ...(e.block ?? {}),
          };
        }),
    }));
}

export const buildWeekBlockInputs = (blocks: WeekBlock[] | undefined): WeekBlockInput[] =>
  (blocks ?? []).map((b): WeekBlockInput => ({
    ...b, kind: b.kind as WeekBlockInput["kind"], muscle_groups: [], sets: b.sets ?? null, reps: b.reps ?? null, load_kg: null,
  }));
