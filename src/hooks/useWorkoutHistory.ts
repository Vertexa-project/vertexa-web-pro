import { useQuery } from "@tanstack/react-query";

import { getPatientWorkoutHistory } from "@/lib/api/workoutHistory";

export const workoutHistoryRoot = (patientId: string) => ["training", "workout-history", patientId] as const;

/** Treinos feitos pelo paciente no app (prescrito × feito). Falha não derruba a ficha. */
export function useWorkoutHistory(patientId: string, days: number) {
  return useQuery({ queryKey: [...workoutHistoryRoot(patientId), days], queryFn: () => getPatientWorkoutHistory(patientId, days), staleTime: 30_000, retry: 1 });
}
