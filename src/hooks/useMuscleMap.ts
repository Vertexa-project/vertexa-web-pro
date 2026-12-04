import { useQuery } from "@tanstack/react-query";

import { getPatientMuscleMap } from "@/lib/api/muscleMap";
import type { MusclePeriod } from "@/lib/domain/muscleMap";

export const muscleMapRoot = (patientId: string) => ["training", "muscle-map", patientId] as const;

/** Um período do mapa muscular; trocar o período só troca a chave. Falha não derruba a ficha. */
export function useMuscleMap(patientId: string, period: MusclePeriod) {
  return useQuery({ queryKey: [...muscleMapRoot(patientId), period], queryFn: () => getPatientMuscleMap(patientId, period), staleTime: 30_000, retry: 1 });
}
