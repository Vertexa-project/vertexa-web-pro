// Editor de treino em duas colunas (Quadro #2694, Fase 1). Regras PURAS: busca e filtros da biblioteca, séries por tipo, grupos calculados,
// adicionar/remover/duplicar/reordenar, casamento de plano antigo com a biblioteca e conversão para o que o banco grava.
import type { SaveWorkoutPlanInput, SetPlanEntry, WeekBlockInput, WorkoutExerciseInput, WorkoutInput } from "@/lib/api/planMutations";
import { normalizeExerciseName, type ExerciseLibraryItem } from "@/lib/domain/exerciseLibrary";
import { isExtraBlock, kindOf, type BlockKind, type WeekBlock, orderedHr, validIntensity } from "@/lib/domain/trainingBlocks";
import type { WorkoutPlanDraftPayload } from "@/lib/api/workoutPlanDraft";
import { tidyDayName } from "@/lib/domain/dayName";
import { emptyWorkoutMessage, namedExerciseCount, workoutLabel } from "@/lib/domain/workoutEmpty";
import type { WorkoutPlanFull } from "@/types/db";

// ───────── Listas fechadas (as mesmas do banco: exercise_library_muscle_pt_chk / equipment_pt_chk)
export const MUSCLE_GROUPS = ["Peito", "Costas", "Ombro", "Bíceps", "Tríceps", "Quadríceps", "Posterior", "Glúteo", "Panturrilha", "Core", "Mobilidade"] as const;
export type MuscleGroupPt = (typeof MUSCLE_GROUPS)[number];
export const EQUIPMENT_CHIPS = ["Máquina", "Halter", "Barra", "Polia", "Peso corporal", "Elástico"] as const;
export type EquipmentPt = (typeof EQUIPMENT_CHIPS)[number];
export const isMuscleGroup = (v: unknown): v is MuscleGroupPt => (MUSCLE_GROUPS as readonly string[]).includes(v as string);
/** Chave do mapa corporal (muscle_groups do exercício) → rótulo PT, para plano antigo e exercício fora da biblioteca. */
const KEY_TO_PT: Record<string, MuscleGroupPt> = {
  chest: "Peito", lats: "Costas", traps: "Costas", lower_back: "Costas", shoulders: "Ombro", biceps: "Bíceps", forearms: "Bíceps", triceps: "Tríceps",
  quadriceps: "Quadríceps", hamstrings: "Posterior", glutes: "Glúteo", calves: "Panturrilha", abs: "Core",
};
export const groupFromMuscleKey = (k: string | null | undefined): MuscleGroupPt | null => (k ? KEY_TO_PT[k] ?? (isMuscleGroup(k) ? k : null) : null);

const GROUP_TO_KEY: Partial<Record<MuscleGroupPt, string>> = { Peito: "chest", Costas: "lats", Ombro: "shoulders", "Bíceps": "biceps", "Tríceps": "triceps", "Quadríceps": "quadriceps", Posterior: "hamstrings", "Glúteo": "glutes", Panturrilha: "calves", Core: "abs" };
/** Chave do mapa corporal de um grupo PT (para o exercício fora da biblioteca gravar muscle_groups e o mapa de volume contar). */
export const muscleKeyOfGroup = (g: MuscleGroupPt | null): string[] => (g && GROUP_TO_KEY[g] ? [GROUP_TO_KEY[g] as string] : []);

// ───────── Séries por tipo
export type SetType = "warmup" | "working" | "last";
export type Technique = "dropset" | "restpause" | "falha";
export const SET_TYPE_LABEL: Record<SetType, string> = { warmup: "Aquecimento", working: "Válidas", last: "Última" };
export const TECHNIQUE_LABEL: Record<Technique, string> = { dropset: "drop-set", restpause: "rest-pause", falha: "falha" };
export interface SetEntry { type: SetType; count: number; reps: string; technique: Technique | null }

/** Padrão quando o exercício não traz o seu: 1 aquecimento 12-15 + 3 válidas 8-12, RIR 1-2, 90 s. */
export const DEFAULTS = { sets: [{ type: "warmup", count: 1, reps: "12-15", technique: null }, { type: "working", count: 3, reps: "8-12", technique: null }] as SetEntry[], rest: 90, rir: "1-2" };

const cleanSets = (raw: unknown): SetEntry[] => {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is Record<string, unknown> => !!s && typeof s === "object" && ["warmup", "working", "last"].includes((s as { type?: string }).type ?? ""))
    .map((s) => ({
      type: s.type as SetType, count: Math.max(1, Math.min(20, Math.round(Number(s.count) || 1))), reps: typeof s.reps === "string" ? s.reps : s.reps != null ? String(s.reps) : "",
      technique: s.type === "last" && (s.technique === "dropset" || s.technique === "restpause" || s.technique === "falha") ? (s.technique as Technique) : null,
    }));
};

export const REPS_RE = /^\d{1,3}(-\d{1,3})?$/;
const firstInt = (reps: string): number | null => {
  const m = /^\s*(\d{1,3})/.exec(reps);
  return m ? Number(m[1]) : null;
};

/** sets = soma de válidas + última; reps = o número da primeira válida ("8-12" → 8; sem válida, o da última). Só aquecimento = sem séries. */
export function setPlanToSetsReps(plan: SetEntry[]): { sets: number | null; reps: number | null } {
  const counted = plan.filter((s) => s.type !== "warmup");
  const sets = counted.reduce((a, s) => a + s.count, 0);
  const first = plan.find((s) => s.type === "working") ?? plan.find((s) => s.type === "last");
  return { sets: sets > 0 ? sets : null, reps: first ? firstInt(first.reps) : null };
}
export const validSetCount = (plan: SetEntry[]): number => plan.filter((s) => s.type !== "warmup").reduce((a, s) => a + s.count, 0);

/** sets/reps do plano antigo → séries por tipo (só válidas; não inventa aquecimento). */
export function setPlanFromLegacy(sets: number | null | undefined, reps: number | string | null | undefined): SetEntry[] {
  return [{ type: "working", count: sets && sets > 0 ? Math.min(20, sets) : 1, reps: reps != null && reps !== "" ? String(reps) : "", technique: null }];
}

/** "1 aquecimento · 3 × 8-12 · última drop-set" — também usado como resumo curto do card. */
export function setPlanText(plan: SetEntry[] | null | undefined): string {
  const parts: string[] = [];
  for (const s of plan ?? []) {
    if (s.type === "warmup") parts.push(`${s.count} ${s.count === 1 ? "aquecimento" : "aquecimentos"}`);
    else if (s.type === "working") parts.push(`${s.count} × ${s.reps || "?"}`);
    else parts.push(`última ${s.reps ? `${s.reps} ` : ""}${s.technique ? TECHNIQUE_LABEL[s.technique] : ""}`.trim());
  }
  return parts.join(" · ");
}

// ───────── Biblioteca no editor
export interface EditorItem extends ExerciseLibraryItem {
  group: MuscleGroupPt | null;
  equipmentPt: EquipmentPt | null;
  defaultSets: SetEntry[] | null;
  defaultRestS: number | null;
  defaultRir: string | null;
  isCompound: boolean;
  clinicId: string | null;
  /** Quadro #2695: padrão de movimento do PDF (base do "Trocar") e ordem do padrão Vertexa (menor = primeiro). */
  swapPattern: string | null;
  suggestRank: number | null;
}
export interface PreparedItem { item: EditorItem; nameN: string; hay: string; aliasN: string[] }

export function prepareLibrary(items: EditorItem[]): PreparedItem[] {
  return items.map((item) => {
    const nameN = normalizeExerciseName(item.name);
    const aliasN = item.aliases.map(normalizeExerciseName).filter(Boolean);
    const hay = [nameN, item.group ? normalizeExerciseName(item.group) : "", normalizeExerciseName(item.groupLabel), item.equipmentPt ? normalizeExerciseName(item.equipmentPt) : "", ...aliasN].join(" | ");
    return { item, nameN, hay, aliasN };
  });
}

export interface LibraryFilter { query?: string; groups?: ReadonlySet<string>; equipment?: ReadonlySet<string> }
/**
 * Grupo E equipamento; dentro do mesmo tipo, OU. Com texto na busca o filtro de grupo não vale (busca na biblioteca inteira).
 * A busca acha por nome, grupo, equipamento e sinônimos, sem acento nem maiúscula; várias palavras = todas precisam aparecer.
 * Sem busca, a ordem é a dos chips de grupo, multiarticular antes de isolado; com busca, nome começando pelo termo vem primeiro.
 */
export function filterLibrary(prepared: PreparedItem[], f: LibraryFilter): EditorItem[] {
  const tokens = normalizeExerciseName(f.query ?? "").split(" ").filter(Boolean);
  const groups = tokens.length === 0 && f.groups && f.groups.size > 0 ? f.groups : null;
  const eqs = f.equipment && f.equipment.size > 0 ? f.equipment : null;
  const hits: { p: PreparedItem; score: number; i: number }[] = [];
  prepared.forEach((p, i) => {
    if (groups && !(p.item.group && groups.has(p.item.group))) return;
    if (eqs && !(p.item.equipmentPt && eqs.has(p.item.equipmentPt))) return;
    let score = 0;
    for (const t of tokens) {
      if (!p.hay.includes(t)) return;
      score += p.nameN.startsWith(t) ? 4 : p.nameN.includes(t) ? 3 : p.aliasN.some((a) => a.includes(t)) ? 2 : 1;
    }
    hits.push({ p, score, i });
  });
  const gi = (g: string | null) => (g ? MUSCLE_GROUPS.indexOf(g as MuscleGroupPt) : 99);
  hits.sort((a, b) =>
    tokens.length
      ? b.score - a.score || a.i - b.i
      : gi(a.p.item.group) - gi(b.p.item.group) || Number(b.p.item.isCompound) - Number(a.p.item.isCompound) || a.i - b.i);
  return hits.map((h) => h.p.item);
}

/** Índice nome/sinônimo normalizado → item (o nome oficial vence um sinônimo igual de outro item). */
export function buildEditorIndex(items: EditorItem[]): Map<string, EditorItem> {
  const idx = new Map<string, EditorItem>();
  for (const it of items) for (const a of it.aliases) { const k = normalizeExerciseName(a); if (k && !idx.has(k)) idx.set(k, it); }
  for (const it of items) idx.set(normalizeExerciseName(it.name), it);
  return idx;
}
export const matchLibrary = (idx: Map<string, EditorItem>, name: string): EditorItem | null => idx.get(normalizeExerciseName(name)) ?? null;

// ───────── Modelo do editor
export interface EditorExercise {
  key: string;
  /** null = "fora da biblioteca" (texto livre, como o editor antigo). */
  libraryId: string | null;
  name: string;
  group: MuscleGroupPt | null;
  equipment: EquipmentPt | null;
  /** Chaves do mapa corporal (muscle_groups) que o exercício grava. */
  muscleKeys: string[];
  setPlan: SetEntry[];
  load: string;
  rir: string;
  rest: string;
  notes: string;
  /** Quadro #2705: exercício digitado (sem library_id) com "Salvar na biblioteca da clínica" marcado; vira library_id ao salvar o plano. Só vive no editor. */
  saveToLibrary?: boolean;
  /** Aquecimento, cardio ou mobilidade (Quadro #2660): não é força, não soma série de força. */
  block?: BlockData;
}
export type BlockData = Pick<WorkoutExerciseInput, "kind" | "duration_seconds" | "distance_m" | "intensity" | "hr_min" | "hr_max" | "mobility_region" | "library_id" | "sets" | "reps" | "days">;
export interface EditorWorkout { key: string; letter: string; name: string; minutes: string; exercises: EditorExercise[] }
export interface EditorPlan { title: string; goal: string; workouts: EditorWorkout[]; weekBlocks: WeekBlock[]; /** Observação geral do treino (Quadro #3428, C08). */ notes?: string }

let counter = 0;
export const newKey = (): string => `k${++counter}${Math.random().toString(36).slice(2, 6)}`;

export const emptyWorkout = (letter = "", key = newKey()): EditorWorkout => ({ key, letter, name: "", minutes: "", exercises: [] });
export const emptyPlan = (): EditorPlan => ({ title: "", goal: "", workouts: [emptyWorkout("A")], weekBlocks: [] });
export const emptyExercise = (key = newKey()): EditorExercise => ({ key, libraryId: null, name: "", group: null, equipment: null, muscleKeys: [], setPlan: DEFAULTS.sets.map((s) => ({ ...s })), load: "", rir: DEFAULTS.rir, rest: String(DEFAULTS.rest), notes: "" });

/** Tipo gravado de um item da biblioteca: mobilidade/equilíbrio e cardio são blocos próprios, nunca série de força. */
export function blockKindOf(item: Pick<ExerciseLibraryItem, "modality">): BlockKind {
  return item.modality === "mobilidade" || item.modality === "equilibrio" ? "mobilidade" : item.modality === "cardio" ? "cardio" : "forca";
}
export const isBlock = (e: EditorExercise): boolean => !!e.block && isExtraBlock(e.block.kind);

/** Exercício novo a partir da biblioteca, com os padrões dele (ou os padrões gerais). */
export function exerciseFromItem(item: EditorItem, key = newKey()): EditorExercise {
  const kind = blockKindOf(item);
  const base: EditorExercise = {
    key, libraryId: item.id, name: item.name, group: item.group, equipment: item.equipmentPt, muscleKeys: item.muscleGroups, setPlan: [], load: "", rir: "", rest: "", notes: "",
  };
  if (kind !== "forca") {
    return { ...base, block: { kind, duration_seconds: kind === "cardio" ? 1200 : 300, sets: null, reps: null, distance_m: null, intensity: null, hr_min: null, hr_max: null, mobility_region: item.mobilityRegions[0] ?? null, library_id: item.id } };
  }
  const sets = cleanSets(item.defaultSets);
  return { ...base, setPlan: (sets.length ? sets : DEFAULTS.sets).map((s) => ({ ...s })), rir: item.defaultRir ?? DEFAULTS.rir, rest: String(item.defaultRestS ?? DEFAULTS.rest) };
}

// ───────── Edições no treino aberto (imutáveis)
export const hasLibraryItem = (w: EditorWorkout, libraryId: string): boolean => w.exercises.some((e) => e.libraryId === libraryId);
export const libraryIdsIn = (w: EditorWorkout | undefined): Set<string> => new Set((w?.exercises ?? []).map((e) => e.libraryId).filter((x): x is string => !!x));

/** Clicar na biblioteca: entra no fim com os padrões; clicar de novo tira (a cópia mais de baixo, se houver mais de uma). */
export function toggleLibraryItem(w: EditorWorkout, item: EditorItem, key = newKey()): { workout: EditorWorkout; added: boolean } {
  const at = w.exercises.map((e) => e.libraryId).lastIndexOf(item.id);
  if (at >= 0) return { workout: { ...w, exercises: w.exercises.filter((_, i) => i !== at) }, added: false };
  return { workout: { ...w, exercises: [...w.exercises, exerciseFromItem(item, key)] }, added: true };
}
export const addExercise = (w: EditorWorkout, ex: EditorExercise): EditorWorkout => ({ ...w, exercises: [...w.exercises, ex] });
export const removeExercise = (w: EditorWorkout, key: string): EditorWorkout => ({ ...w, exercises: w.exercises.filter((e) => e.key !== key) });
export const patchExercise = (w: EditorWorkout, key: string, patch: Partial<EditorExercise>): EditorWorkout => ({ ...w, exercises: w.exercises.map((e) => (e.key === key ? { ...e, ...patch } : e)) });

/** Cópia logo abaixo, com tudo igual (séries, carga, RIR, intervalo e instrução). */
export function duplicateExercise(w: EditorWorkout, key: string, newExKey = newKey()): EditorWorkout {
  const i = w.exercises.findIndex((e) => e.key === key);
  if (i < 0) return w;
  const src = w.exercises[i];
  const copy: EditorExercise = { ...src, key: newExKey, setPlan: src.setPlan.map((s) => ({ ...s })), muscleKeys: [...src.muscleKeys], block: src.block ? { ...src.block } : undefined };
  return { ...w, exercises: [...w.exercises.slice(0, i + 1), copy, ...w.exercises.slice(i + 1)] };
}

/** Move o item de `from` para `to` (arrastar ou teclado). A ordem aqui é a que o paciente vê no app (order_index). */
export function moveExercise(w: EditorWorkout, from: number, to: number): EditorWorkout {
  if (from === to || from < 0 || to < 0 || from >= w.exercises.length || to >= w.exercises.length) return w;
  const list = [...w.exercises];
  const [m] = list.splice(from, 1);
  list.splice(to, 0, m);
  return { ...w, exercises: list };
}

/** Itens da biblioteca que servem de troca: mesmo tipo; na musculação, o mesmo grupo (mesmo padrão de movimento primeiro). */
export function variationsFor(kind: BlockKind, current: { libraryId: string | null; group: MuscleGroupPt | null } | null, items: EditorItem[]): EditorItem[] {
  if (kind !== "forca") return items.filter((i) => blockKindOf(i) === (kind === "aquecimento" ? "cardio" : kind));
  const pattern = items.find((i) => i.id === current?.libraryId)?.swapPattern ?? null;
  return items.filter((i) => blockKindOf(i) === "forca" && i.group != null && i.group === current?.group)
    .sort((a, b) => Number(pattern != null && b.swapPattern === pattern) - Number(pattern != null && a.swapPattern === pattern) || a.name.localeCompare(b.name, "pt-BR"));
}
/** Troca a máquina/variação mantendo séries, carga, esforço, descanso e observação. */
export const swapVariation = (e: EditorExercise, item: EditorItem): EditorExercise =>
  ({ ...e, libraryId: item.id, name: item.name, group: item.group, equipment: item.equipmentPt, muscleKeys: item.muscleGroups });

// séries do card
export const addSetRow = (e: EditorExercise, type: SetType): EditorExercise =>
  e.setPlan.some((s) => s.type === type) ? e : { ...e, setPlan: [...e.setPlan, { type, count: 1, reps: type === "warmup" ? "12-15" : type === "last" ? "10-12" : "8-12", technique: null }].sort(bySetOrder) };
const ORDER: Record<SetType, number> = { warmup: 0, working: 1, last: 2 };
const bySetOrder = (a: SetEntry, b: SetEntry) => ORDER[a.type] - ORDER[b.type];
export const patchSetRow = (e: EditorExercise, type: SetType, patch: Partial<SetEntry>): EditorExercise => ({ ...e, setPlan: e.setPlan.map((s) => (s.type === type ? { ...s, ...patch, type } : s)) });
export const removeSetRow = (e: EditorExercise, type: SetType): EditorExercise => ({ ...e, setPlan: e.setPlan.filter((s) => s.type !== type) });

// ───────── Grupos e resumo do treino (calculados, nunca digitados)
const forcaOf = (w: EditorWorkout) => w.exercises.filter((e) => !isBlock(e) && e.name.trim());
/** Grupos dos exercícios de força, na ordem em que aparecem, sem repetir. Vira workouts.primary_muscle_group ("Quadríceps, Glúteo"). */
export function workoutGroups(w: EditorWorkout): MuscleGroupPt[] {
  const out: MuscleGroupPt[] = [];
  for (const e of forcaOf(w)) if (e.group && !out.includes(e.group)) out.push(e.group);
  return out;
}
export const groupsText = (w: EditorWorkout): string => workoutGroups(w).join(", ");
/** N exercícios · M séries válidas (válidas + última). Aquecimento, cardio e mobilidade nunca entram na soma de séries de força. */
export function workoutSummary(w: EditorWorkout): { exercises: number; validSets: number; blocks: number } {
  const f = forcaOf(w);
  return { exercises: f.length, validSets: f.reduce((a, e) => a + validSetCount(e.setPlan), 0), blocks: w.exercises.filter(isBlock).length };
}
/** Quantos itens com nome o treino tem (força e blocos): 0 = treino vazio, não salva. */
export const namedCount = (w: EditorWorkout): number => namedExerciseCount(w.exercises);

// ───────── Validar antes de salvar
export type PlanCheck =
  | { ok: true }
  | { ok: false; kind: "title" | "no_workout" | "load" | "reps" | "empty" | "sets"; message: string; workoutIndex?: number };

export function validatePlan(plan: EditorPlan, mode: "plan" | "draft"): PlanCheck {
  if (!plan.title.trim()) return { ok: false, kind: "title", message: "Dê um título ao plano." };
  if (mode === "draft") return { ok: true };
  const named = plan.workouts.map((w, i) => ({ w, i })).filter(({ w }) => w.name.trim());
  if (named.length === 0) return { ok: false, kind: "no_workout", message: "Adicione ao menos um treino com nome." };
  const empty = named.find(({ w }) => namedCount(w) === 0);
  if (empty) return { ok: false, kind: "empty", workoutIndex: empty.i, message: emptyWorkoutMessage(workoutLabel(empty.w.letter.trim() || String.fromCharCode(65 + empty.i), empty.w.name)) };
  for (const { w, i } of named) {
    for (const e of w.exercises.filter((x) => x.name.trim() && !isBlock(x))) {
      const bad = e.setPlan.find((s) => s.reps.trim() !== "" && !REPS_RE.test(s.reps.trim()));
      if (bad) return { ok: false, kind: "reps", workoutIndex: i, message: `${e.name.trim()}: repetições devem ser um número ou faixa (ex.: 10 ou 8-12).` };
      if (e.load.trim() && !Number.isFinite(parseLoad(e.load))) return { ok: false, kind: "load", workoutIndex: i, message: `${e.name.trim()}: a carga deve ser um número em kg.` };
    }
  }
  return { ok: true };
}
export const parseLoad = (v: string): number => (v.trim() === "" ? NaN : Number(v.trim().replace(",", ".").replace(/\s*kg$/i, "")));

// ───────── Plano ↔ banco
const toNum = (v: string): number | null => { const n = Number(v); return v.trim() !== "" && Number.isFinite(n) ? n : null; };

/** Linhas gravadas: só os treinos com nome; só as linhas de exercício com nome. */
export function workoutInputs(workouts: EditorWorkout[]): WorkoutInput[] {
  return workouts.filter((w) => w.name.trim()).map((w) => ({
    letter: w.letter.trim() || null,
    name: tidyDayName(w.name) || w.name.trim(),
    primary_muscle_group: groupsText(w) || null,
    estimated_minutes: toNum(w.minutes),
    exercises: w.exercises.filter((e) => e.name.trim()).map((e): WorkoutExerciseInput => {
      if (e.block) {
        return { ...orderedHr(e.block), intensity: validIntensity(e.block.intensity), name: e.name.trim(), muscle_groups: [], sets: e.block.sets ?? null, reps: e.block.reps ?? null, load_kg: null, notes: e.notes.trim() || null, rest_seconds: null };
      }
      const { sets, reps } = setPlanToSetsReps(e.setPlan);
      const load = parseLoad(e.load);
      const plan: SetPlanEntry[] = e.setPlan.map((s) => ({ type: s.type, count: s.count, reps: s.reps.trim() || null, ...(s.type === "last" && s.technique ? { technique: s.technique } : {}) }));
      return {
        name: e.name.trim(), muscle_groups: e.muscleKeys, sets, reps, load_kg: Number.isFinite(load) ? load : null, notes: e.notes.trim() || null,
        rest_seconds: toNum(e.rest), library_id: e.libraryId, set_plan: plan.length ? plan : null, rir: e.rir.trim() || null,
      };
    }),
  }));
}
export const weekBlockInputs = (blocks: WeekBlock[]): WeekBlockInput[] =>
  blocks.map((b): WeekBlockInput => ({ ...orderedHr(b), intensity: validIntensity(b.intensity), kind: b.kind as WeekBlockInput["kind"], muscle_groups: [], sets: b.sets ?? null, reps: b.reps ?? null, load_kg: null }));

/** Mesmo formato do rascunho guardado do #2693 (RPC workout_plan_draft_save). */
export type DraftPayload = WorkoutPlanDraftPayload;
export const toDraftPayload = (plan: EditorPlan): DraftPayload => ({ title: plan.title.trim(), goal: plan.goal.trim() || null, workouts: workoutInputs(plan.workouts), weekBlocks: weekBlockInputs(plan.weekBlocks), ...(plan.notes?.trim() ? { notes: plan.notes.trim() } : {}) });
export const toSaveInput = (plan: EditorPlan, patientId: string, professionalId: string | null): SaveWorkoutPlanInput => ({ patientId, professionalId, ...toDraftPayload(plan) });

/** Linhas do plano salvo → o mesmo formato do que o editor grava (um só caminho para plano salvo, rascunho guardado e rascunho da IA). */
export function inputsFromPlan(plan: WorkoutPlanFull): DraftPayload {
  return {
    title: plan.title, goal: plan.goal ?? null, ...(plan.notes ? { notes: plan.notes } : {}), weekBlocks: (plan.week_blocks ?? []) as unknown as WeekBlockInput[],
    workouts: plan.workouts.map((w) => ({
      letter: w.letter ?? null, name: w.name, primary_muscle_group: w.primary_muscle_group ?? null, estimated_minutes: w.estimated_minutes ?? null,
      exercises: w.workout_exercises.map((ex): WorkoutExerciseInput => ({
        name: ex.name, muscle_groups: ex.muscle_groups ?? [], sets: ex.sets, reps: ex.reps, load_kg: ex.load_kg, notes: ex.notes, rest_seconds: ex.rest_seconds,
        kind: kindOf(ex), duration_seconds: ex.duration_seconds ?? null, distance_m: ex.distance_m ?? null, intensity: ex.intensity ?? null, hr_min: ex.hr_min ?? null,
        hr_max: ex.hr_max ?? null, mobility_region: ex.mobility_region ?? null, library_id: ex.library_id ?? null, set_plan: (ex.set_plan as SetPlanEntry[] | null | undefined) ?? null, rir: ex.rir ?? null, ...(ex.days?.length ? { days: ex.days } : {}),
      })),
    })),
  };
}

const extraOf = (x: WorkoutExerciseInput): BlockData => ({
  kind: kindOf(x), duration_seconds: x.duration_seconds ?? null, distance_m: x.distance_m ?? null, intensity: x.intensity ?? null, hr_min: x.hr_min ?? null, hr_max: x.hr_max ?? null,
  mobility_region: x.mobility_region ?? null, library_id: x.library_id ?? null, sets: x.sets ?? null, reps: x.reps ?? null, ...(x.days?.length ? { days: x.days } : {}),
});

/**
 * Abre um plano (salvo, rascunho guardado ou rascunho da IA) no editor. Exercício sem library_id casa pelo nome/sinônimos com a biblioteca;
 * o que não casa vira card "fora da biblioteca", editável, sem perder nenhum dado (sets/reps/carga/instrução/intervalo).
 */
export function planFromInputs(p: DraftPayload, index: Map<string, EditorItem>, byId: Map<string, EditorItem>): EditorPlan {
  const workouts = p.workouts.map((w): EditorWorkout => ({
    key: newKey(), letter: w.letter ?? "", name: w.name, minutes: w.estimated_minutes != null ? String(w.estimated_minutes) : "",
    exercises: w.exercises.filter((x) => x.name.trim() || isExtraBlock(x.kind)).map((x): EditorExercise => {
      const lib = (x.library_id ? byId.get(x.library_id) : null) ?? matchLibrary(index, x.name);
      const common = { key: newKey(), libraryId: lib?.id ?? null, name: x.name, notes: x.notes ?? "" };
      if (isExtraBlock(x.kind)) {
        return { ...common, group: lib?.group ?? null, equipment: lib?.equipmentPt ?? null, muscleKeys: [], setPlan: [], load: "", rir: "", rest: "", block: { ...extraOf(x), library_id: lib?.id ?? x.library_id ?? null } };
      }
      const sp = cleanSets(x.set_plan);
      const mk = (x.muscle_groups ?? []).length ? x.muscle_groups : lib?.muscleGroups ?? [];
      return {
        ...common, group: lib?.group ?? groupFromMuscleKey(mk[0]), equipment: lib?.equipmentPt ?? null, muscleKeys: mk,
        setPlan: sp.length ? sp : setPlanFromLegacy(x.sets, x.reps), load: x.load_kg != null ? String(x.load_kg) : "", rir: x.rir ?? "", rest: x.rest_seconds != null ? String(x.rest_seconds) : "",
      };
    }),
  }));
  return { title: p.title, goal: p.goal ?? "", workouts: workouts.length ? workouts : [emptyWorkout("A")], weekBlocks: (p.weekBlocks ?? []) as unknown as WeekBlock[], ...(p.notes ? { notes: p.notes } : {}) };
}

/** Rascunho da IA (formulário de textos do editor antigo) → mesmo caminho. */
export interface LegacyForm { title: string; goal: string; workouts: { letter: string; name: string; muscle: string; minutes: string; exercises: { name: string; muscleGroups: string; sets: string; reps: string; load: string; notes: string; rest: string; block?: { kind: "cardio" | "mobilidade"; minutes: number | null; intensity: string | null } }[] }[] }
export function payloadFromLegacyForm(f: LegacyForm): DraftPayload {
  return {
    title: f.title, goal: f.goal || null,
    workouts: f.workouts.map((w) => ({
      letter: w.letter || null, name: w.name, primary_muscle_group: w.muscle || null, estimated_minutes: toNum(w.minutes),
      exercises: w.exercises.map((e) => (e.block ? {
        name: e.name, muscle_groups: [], sets: null, reps: null, load_kg: null, notes: e.notes || null, rest_seconds: null,
        kind: e.block.kind, duration_seconds: e.block.minutes ? e.block.minutes * 60 : null, intensity: e.block.intensity,
      } : {
        name: e.name, muscle_groups: e.muscleGroups.split(",").map((s) => s.trim()).filter(Boolean), sets: toNum(e.sets), reps: toNum(e.reps), load_kg: toNum(e.load), notes: e.notes || null, rest_seconds: toNum(e.rest),
      })),
    })),
  };
}
