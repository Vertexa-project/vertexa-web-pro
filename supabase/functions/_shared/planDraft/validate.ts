// Validação do rascunho (demo e OpenAI passam pela mesma rede de segurança).
import type { LibraryExercise, NutritionDraft, WorkoutDraft } from "./types.ts";

export function validateNutrition(d: NutritionDraft): string[] {
  const e: string[] = [];
  if (!d.title?.trim()) e.push("título vazio");
  if (!Array.isArray(d.meals) || d.meals.length < 1 || d.meals.length > 10) e.push("quantidade de refeições inválida");
  for (const m of d.meals ?? []) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(m.time)) e.push(`horário inválido em ${m.name}`);
    if (!m.name?.trim()) e.push("refeição sem nome");
    if (!Array.isArray(m.items) || m.items.length < 1 || m.items.length > 12 || m.items.some((x) => !x.trim() || x.length > 200)) e.push(`itens inválidos em ${m.name}`);
    if (!Number.isInteger(m.calories) || m.calories < 0 || m.calories > 2500) e.push(`calorias inválidas em ${m.name}`);
    if ((m.options ?? []).length > 5) e.push(`opções demais em ${m.name}`);
  }
  const total = (d.meals ?? []).reduce((a, m) => a + (m.calories || 0), 0);
  if (total < 600 || total > 6000) e.push(`total de calorias fora do plausível (${total})`);
  return e;
}

/** Só exercícios da biblioteca (comparação sem maiúscula/acento). Devolve o nome canônico em `fix` quando só a grafia difere. */
const key = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();

export function canonicalizeWorkout(d: WorkoutDraft, library: readonly LibraryExercise[]): void {
  // A lista vai ao modelo como "Nome (grupo)"; ele às vezes devolve o grupo junto do nome.
  const by = new Map<string, LibraryExercise>();
  for (const x of library) { by.set(key(`${x.name} (${x.group_key})`), x); by.set(key(`${x.name} (${x.group_label})`), x); }
  for (const x of library) by.set(key(x.name), x);
  for (const w of d.workouts) for (const ex of w.exercises) {
    const hit = by.get(key(ex.name));
    if (hit) { ex.name = hit.name; if (!ex.muscle_groups?.length) ex.muscle_groups = [hit.group_key]; }
  }
}

/** Tipo do item pela BIBLIOTECA (nunca pelo que o modelo disse): cardio e mobilidade/equilíbrio são blocos próprios. */
export const libraryKind = (x: LibraryExercise): "forca" | "cardio" | "mobilidade" => {
  const m = x.modality ?? x.group_key;
  return m === "mobilidade" || m === "equilibrio" ? "mobilidade" : m === "cardio" ? "cardio" : "forca";
};
const DEFAULT_NOTE = "Execute com controle, amplitude confortável e boa postura.";
const clampInt = (v: unknown, min: number, max: number, dflt: number): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
};

/**
 * Conserta o rascunho da IA em vez de jogá-lo fora: exercício fora da biblioteca sai, números ficam nos limites,
 * instrução vazia ganha uma padrão e treino que ficou sem exercício sai. Devolve quantos exercícios tirou.
 */
export function repairWorkout(d: WorkoutDraft, library: readonly LibraryExercise[]): number {
  const names = new Map(library.map((x) => [key(x.name), x]));
  let dropped = 0;
  d.workouts = (d.workouts ?? []).map((w) => {
    const kept = (w.exercises ?? []).filter((ex) => {
      const hit = typeof ex.name === "string" ? names.get(key(ex.name)) : undefined;
      // mobilidade sem animação não entra no rascunho (critério do C08)
      const ok = !!hit && !(libraryKind(hit) === "mobilidade" && hit.has_gif === false);
      if (!ok) dropped++;
      return ok;
    }).slice(0, 14).map((ex) => ({
      ...ex,
      ...blockFields(ex, libraryKind(names.get(key(ex.name))!)),
      sets: clampInt(ex.sets, 1, 8, 3),
      reps: clampInt(ex.reps, 1, 100, 12),
      rest_seconds: clampInt(ex.rest_seconds, 0, 1800, 60),
      notes: (String(ex.notes ?? "").trim() || DEFAULT_NOTE).slice(0, 500),
    }));
    return { ...w, name: String(w.name ?? "").trim() || `Treino ${w.letter || ""}`.trim(), exercises: kept };
  }).filter((w) => w.exercises.length > 0).slice(0, 7);
  return dropped;
}

function blockFields(ex: { duration_minutes?: number | null; intensity?: string | null }, kind: "forca" | "cardio" | "mobilidade") {
  if (kind === "forca") return { kind, duration_minutes: null, intensity: null };
  return { kind, duration_minutes: clampInt(ex.duration_minutes || undefined, 1, 180, kind === "cardio" ? 20 : 5), intensity: kind === "cardio" ? String(ex.intensity ?? "").trim().slice(0, 40) || "PSE 4" : null };
}

export function validateWorkout(d: WorkoutDraft, library: readonly LibraryExercise[]): string[] {
  const e: string[] = [];
  const names = new Set(library.map((x) => key(x.name)));
  const noGif = new Set(library.filter((x) => libraryKind(x) === "mobilidade" && x.has_gif === false).map((x) => key(x.name)));
  if (!d.title?.trim()) e.push("título vazio");
  if (!Array.isArray(d.workouts) || d.workouts.length < 1 || d.workouts.length > 7) e.push("quantidade de treinos inválida");
  for (const w of d.workouts ?? []) {
    if (!w.name?.trim()) e.push("treino sem nome");
    if (!Array.isArray(w.exercises) || w.exercises.length < 1 || w.exercises.length > 14) e.push(`exercícios inválidos em ${w.name}`);
    for (const ex of w.exercises ?? []) {
      if (!names.has(key(ex.name))) e.push(`exercício fora da biblioteca: ${ex.name}`);
      if (noGif.has(key(ex.name))) e.push(`mobilidade sem animação: ${ex.name}`);
      if (!Number.isInteger(ex.sets) || ex.sets < 1 || ex.sets > 8) e.push(`séries inválidas em ${ex.name}`);
      if (!Number.isInteger(ex.reps) || ex.reps < 1 || ex.reps > 100) e.push(`repetições inválidas em ${ex.name}`);
      if (!Number.isInteger(ex.rest_seconds) || ex.rest_seconds < 0 || ex.rest_seconds > 1800) e.push(`intervalo inválido em ${ex.name}`);
      if (!ex.notes?.trim() || ex.notes.length > 500) e.push(`instrução ausente/longa em ${ex.name}`);
    }
  }
  return e;
}
