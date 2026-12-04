import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getPatientMobilityWeek, setMobilityGoal } from "@/lib/api/mobility";

export const mobilityKey = (patientId: string) => ["mobility", "week", patientId] as const;

/** Semana atual de mobilidade do paciente (realizado/meta). Falha não derruba a ficha. */
export function useMobilityWeek(patientId: string) {
  return useQuery({ queryKey: mobilityKey(patientId), queryFn: () => getPatientMobilityWeek(patientId), staleTime: 30_000, retry: 1 });
}

export function useSetMobilityGoal(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sessions: number | null) => setMobilityGoal(patientId, sessions),
    onSuccess: () => qc.invalidateQueries({ queryKey: mobilityKey(patientId) }),
  });
}
