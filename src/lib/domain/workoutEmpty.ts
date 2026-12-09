// Quadro #2693 — treino sem exercício: rótulo, mensagem e leitura do erro EMPTY_WORKOUT que vem do banco. Regras PURAS.

/** "Treino C (Pernas e glúteo)"; sem letra, "Treino Pernas"; nome que já começa com "Treino" não repete a palavra. */
export function workoutLabel(letter: string | null | undefined, name: string | null | undefined): string {
  const l = (letter ?? "").trim();
  const n = (name ?? "").trim();
  if (/^treino\b/i.test(n)) return n;
  if (l && n) return `Treino ${l} (${n})`;
  if (l) return `Treino ${l}`;
  return n ? `Treino ${n}` : "Um treino";
}

export const emptyWorkoutMessage = (label: string): string =>
  `${label} está sem exercícios. Adicione ao menos um ou remova o treino.`;

/** Erro EMPTY_WORKOUT do banco (save_workout_plan_v2 / publish_workout_plan): detail = "letra|nome". Devolve letra e nome, ou null se for outro erro. */
export function parseEmptyWorkout(err: unknown): { letter: string; name: string } | null {
  const e = err as { message?: string; details?: string } | null;
  if (!/EMPTY_WORKOUT/.test(e?.message ?? "")) return null;
  const raw = e?.details ?? "";
  const i = raw.indexOf("|");
  return i < 0 ? { letter: "", name: raw.trim() } : { letter: raw.slice(0, i).trim(), name: raw.slice(i + 1).trim() };
}

/** Quantos exercícios COM nome o treino tem (linha em branco não conta). */
export const namedExerciseCount = (exercises: { name: string }[]): number => exercises.filter((e) => e.name.trim()).length;

/** Próxima letra para um treino novo: a seguinte à maior letra usada (A, B, C…); sem letras, pela quantidade de treinos. */
export function nextWorkoutLetter(letters: readonly string[]): string {
  const used = letters.map((l) => l.trim().toUpperCase()).filter((l) => /^[A-Z]$/.test(l));
  if (used.length === 0) return String.fromCharCode(65 + Math.min(letters.length, 25));
  const max = Math.max(...used.map((l) => l.charCodeAt(0)));
  return max >= 90 ? "" : String.fromCharCode(max + 1);
}
