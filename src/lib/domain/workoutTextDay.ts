// Músculos de um dia do treino ditado (para as sugestões de mobilidade): do exercício ligado à biblioteca; sem ligação, do foco escrito.
import type { ExerciseLibraryItem } from "@/lib/domain/exerciseLibrary";
import { matchWorkout, inferMuscles, type DocReadResult } from "@/lib/domain/docImport";
import { groupFromMuscleKey } from "@/lib/domain/workoutEditor";

export function dayMuscles(result: DocReadResult, groupId: string, library: ExerciseLibraryItem[]): string[] {
  const matches = matchWorkout(result, library);
  const count = new Map<string, number>();
  const add = (key: string | undefined) => {
    const g = groupFromMuscleKey(key);
    if (g) count.set(g, (count.get(g) ?? 0) + 1);
  };
  const group = result.groups.find((g) => g.id === groupId);
  for (const key of inferMuscles(`${group?.subtitle ?? ""}`)) add(key);
  for (const [ek, m] of Object.entries(matches)) if (ek.startsWith(`${groupId}.`)) add((m.item ?? m.candidates[0])?.muscleGroups[0]);
  return [...count].sort((a, b) => b[1] - a[1]).map(([g]) => g);
}
