import { useQuery } from "@tanstack/react-query";

import { getPatientMobilityWeek } from "@/lib/api/mobility";

export const mobilityKey = (patientId: string) => ["mobility", "week", patientId] as const;

/** Semana atual de mobilidade do paciente (realizado/meta). Falha não derruba a ficha. A meta se define em useSaveTrainingGoals (Semana de treinamento). */
export function useMobilityWeek(patientId: string) {
  return useQuery({ queryKey: mobilityKey(patientId), queryFn: () => getPatientMobilityWeek(patientId), staleTime: 30_000, retry: 1 });
}
