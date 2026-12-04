/**
 * Lista FECHADA de músculos da Vertexa (13 chaves). É a mesma do mapa corporal do app (officialMuscles.ts) e do banco
 * (private.exercise_muscle_keys): a biblioteca classifica com ela e a Entrega 3 desenha o mapa muscular com ela. Pura, sem React.
 */
export const MUSCLE_KEYS = [
  "chest", "shoulders", "biceps", "triceps", "forearms", "abs", "traps", "lats", "lower_back", "glutes", "quadriceps", "hamstrings", "calves",
] as const;
export type MuscleKey = (typeof MUSCLE_KEYS)[number];

export const MUSCLE_LABEL: Record<MuscleKey, string> = {
  chest: "Peito", shoulders: "Ombros", biceps: "Bíceps", triceps: "Tríceps", forearms: "Antebraços", abs: "Abdômen", traps: "Trapézio",
  lats: "Dorsais", lower_back: "Lombar", glutes: "Glúteos", quadriceps: "Quadríceps", hamstrings: "Posteriores", calves: "Panturrilhas",
};

export function isMuscleKey(v: string | null | undefined): v is MuscleKey {
  return v != null && (MUSCLE_KEYS as readonly string[]).includes(v);
}

/** Rótulo pt-BR do músculo; chave fora da lista volta como veio (nunca quebra a tela). */
export function muscleLabel(key: string | null | undefined): string {
  if (!key) return "—";
  return isMuscleKey(key) ? MUSCLE_LABEL[key] : key;
}
