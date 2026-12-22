import { supabase } from "@/lib/supabase";
import { isExtraBlock, type BlockKind } from "@/lib/domain/trainingBlocks";

export interface WorkoutExerciseInput {
  name: string;
  muscle_groups: string[];
  sets: number | null;
  reps: number | null;
  load_kg: number | null;
  /** Instrução do exercício (texto livre) que o paciente lê no app. */
  notes?: string | null;
  /** Intervalo entre séries, em segundos. */
  rest_seconds?: number | null;
  /** Quadro #2660: tipo do item (padrão = musculação) e campos de aquecimento, cardio e mobilidade. */
  kind?: BlockKind;
  duration_seconds?: number | null;
  distance_m?: number | null;
  intensity?: string | null;
  hr_min?: number | null;
  hr_max?: number | null;
  mobility_region?: string | null;
  library_id?: string | null;
  /** Quadro #2694: séries por tipo e RIR (o editor novo preenche; sets/reps continuam preenchidos para o app atual). */
  set_plan?: SetPlanEntry[] | null;
  rir?: string | null;
  /** Quadro #3428 (C08): dias da semana do bloco ("seg".."dom"). */
  days?: string[] | null;
}

export interface SetPlanEntry {
  type: "warmup" | "working" | "last";
  count: number;
  reps?: string | null;
  technique?: "dropset" | "restpause" | "falha" | null;
}

/** Bloco da semana toda ("Cardio 3x por semana 30 min"): mesmos campos, sem dia. */
export interface WeekBlockInput extends WorkoutExerciseInput {
  kind: Exclude<BlockKind, "forca">;
  times_per_week?: number | null;
}

export interface WorkoutInput {
  letter: string | null;
  name: string;
  primary_muscle_group: string | null;
  estimated_minutes: number | null;
  exercises: WorkoutExerciseInput[];
}

export interface SaveWorkoutPlanInput {
  patientId: string;
  professionalId: string | null;
  title: string;
  goal: string | null;
  workouts: WorkoutInput[];
  /** Blocos da semana toda (cardio/mobilidade sem dia). */
  weekBlocks?: WeekBlockInput[];
  /** Observação geral do treino (Quadro #3428, C08). */
  notes?: string | null;
  /** true = já salva publicada. Padrão: rascunho até a 1ª publicação; plano que o paciente já vê continua visível. */
  publish?: boolean;
}

/**
 * Cria o plano de treino e SUBSTITUI o anterior do paciente (apenas 1 ativo na sprint).
 * P6: usa save_workout_plan_v2 (a mesma gravação + estado de publicação + instrução/intervalo do exercício).
 * Escreve pela RPC SECURITY DEFINER `save_workout_plan` (WP-APP-1): o DELETE+INSERT vira
 * UMA transação atômica no servidor (erro no meio → plano antigo intacto; sem plano parcial)
 * e a autorização é revalidada via can_prescribe_for_patient (vínculo/admin). day_index/
 * order_index são derivados server-side pela ordem do array. professionalId não é enviado:
 * o servidor resolve o autor pelo próprio chamador.
 */
export async function saveWorkoutPlan(input: SaveWorkoutPlanInput): Promise<void> {
  const weekBlocks = input.weekBlocks ?? [];
  // Só usa a gravação nova (v3) quando o plano tem aquecimento, cardio ou mobilidade; plano só de musculação grava como sempre.
  const extra = weekBlocks.length > 0 || input.workouts.some((w) => w.exercises.some((ex) => isExtraBlock(ex.kind) || ex.set_plan != null));
  const args = {
    p_publish: input.publish ?? false,
    p_patient_id: input.patientId,
    p_title: input.title,
    p_goal: input.goal,
    p_workouts: input.workouts.map((w) => ({
      letter: w.letter,
      name: w.name,
      primary_muscle_group: w.primary_muscle_group,
      estimated_minutes: w.estimated_minutes,
      exercises: w.exercises.map((ex) => ({
        name: ex.name,
        muscle_groups: ex.muscle_groups,
        sets: ex.sets,
        reps: ex.reps,
        load_kg: ex.load_kg,
        notes: ex.notes ?? null,
        rest_seconds: ex.rest_seconds ?? null,
        ...(extra ? blockPayload(ex) : {}),
      })),
    })),
  };
  const blocks = () => weekBlocks.map((b) => ({ ...blockPayload(b), name: b.name, sets: b.sets ?? null, reps: b.reps ?? null, times_per_week: b.times_per_week ?? null, notes: b.notes ?? null, ...(b.days?.length ? { days: b.days } : {}) }));
  // Observação geral e dias dos blocos (Quadro #3428) só existem na v4; sem eles, tudo grava como antes.
  const notes = input.notes?.trim() || null;
  const v4 = notes != null || weekBlocks.some((b) => b.days?.length) || input.workouts.some((w) => w.exercises.some((ex) => ex.days?.length));
  const { error } = v4
    ? await supabase.rpc("save_workout_plan_v4", { ...args, p_workouts: args.p_workouts.map((w, i) => ({ ...w, exercises: w.exercises.map((ex, j) => ({ ...ex, ...blockPayload(input.workouts[i].exercises[j]), days: input.workouts[i].exercises[j].days ?? null })) })), p_week_blocks: blocks(), p_notes: notes })
    : extra
      ? await supabase.rpc("save_workout_plan_v3", { ...args, p_week_blocks: blocks() })
      : await supabase.rpc("save_workout_plan_v2", args);
  if (error) throw error;
}

function blockPayload(ex: WorkoutExerciseInput) {
  return {
    kind: ex.kind ?? "forca",
    duration_seconds: ex.duration_seconds ?? null,
    distance_m: ex.distance_m ?? null,
    intensity: ex.intensity ?? null,
    hr_min: ex.hr_min ?? null,
    hr_max: ex.hr_max ?? null,
    mobility_region: ex.mobility_region ?? null,
    library_id: ex.library_id ?? null,
    set_plan: ex.set_plan ?? null,
    rir: ex.rir ?? null,
  };
}

/** Linha de meal_option_items de uma opção (valores por 100 g vêm da calculadora; sem par = nulos, nunca inventados). */
export interface MealOptionItemInput {
  name: string;
  quantity: number | null;
  unit: string | null;
  grams_per_unit?: number | null;
  kcal_100g?: number | null;
  protein_100g?: number | null;
  carb_100g?: number | null;
  fat_100g?: number | null;
  fiber_100g?: number | null;
  optional?: boolean;
  source?: string | null;
}
export interface MealOptionItemsInput { option_index: number; items: MealOptionItemInput[] }

export interface MealInput {
  /** Refeição que já existe no plano: a RPC mantém o id (e as marcações do paciente). */
  id?: string;
  /** De qual opção gravada veio cada opção enviada (posição 1 = a própria refeição; null = opção nova). */
  optionSources?: (number | null)[];
  time: string | null;
  name: string | null;
  items: string[];
  calories: number | null;
  /** Plano em tabela (Quadro #3429): código ("B1") e nome do prato da opção 1. Ausente = a RPC mantém o do plano anterior (mesma refeição). */
  code?: string | null;
  dish?: string | null;
  /** Observação da refeição e complemento diário (Quadro #3428, C07). Ausente = a RPC mantém o que havia. */
  notes?: string | null;
  kind?: "refeicao" | "complemento";
  options?: { items: string[]; calories: number | null; code?: string | null; name?: string | null }[];
  /** Itens estruturados de TODAS as opções (option_index 1..N) → meal_option_items. Ausente = a RPC mantém os do plano anterior. */
  optionItems?: MealOptionItemsInput[];
}

export interface SaveNutritionPlanInput {
  patientId: string;
  professionalId: string | null;
  title: string;
  meals: MealInput[];
  /** Observação do plano; ausente = mantém. */
  notes?: string;
  /** `created_at` do plano aberto no editor: recusa gravar por cima de uma versão que mudou. */
  expectedAt?: string | null;
}

/**
 * Grava o plano alimentar do paciente pela RPC `save_nutrition_plan` (uma transação): a versão anterior vai para o histórico,
 * as refeições que continuam mantêm o id e a autorização é revalidada no servidor.
 */
export async function saveNutritionPlan(input: SaveNutritionPlanInput): Promise<void> {
  const { error } = await supabase.rpc("save_nutrition_plan", {
    p_patient_id: input.patientId,
    p_title: input.title,
    ...(input.notes !== undefined ? { p_notes: input.notes } : {}),
    ...(input.expectedAt ? { p_expected_at: input.expectedAt } : {}),
    p_meals: input.meals.map((m) => ({
      ...(m.id ? { id: m.id } : {}),
      ...(m.optionSources ? { option_sources: m.optionSources } : {}),
      time: m.time,
      name: m.name,
      items: m.items,
      calories: m.calories,
      options: (m.options ?? []).map((o) => ({ items: o.items, calories: o.calories, ...(o.code ? { code: o.code } : {}), ...(o.name ? { name: o.name } : {}) })),
      ...(m.code !== undefined ? { code: m.code } : {}),
      ...(m.dish !== undefined ? { dish: m.dish } : {}),
      ...(m.notes !== undefined ? { notes: m.notes } : {}),
      ...(m.kind ? { kind: m.kind } : {}),
      ...(m.optionItems?.length ? { option_items: m.optionItems } : {}),
    })),
  });
  if (error) throw error;
}
