import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getPatientTrainingWeek, setTrainingGoals } from "@/lib/api/trainingWeek";
import { setMobilityGoal } from "@/lib/api/mobility";
import { mobilityKey } from "@/hooks/useMobility";

export const trainingWeekRoot = (patientId: string) => ["training", "week", patientId] as const;

/** Uma semana de treinamento (null = a atual). Navegar troca só a chave; falha não derruba a ficha. */
export function useTrainingWeek(patientId: string, weekStart: string | null) {
  return useQuery({ queryKey: [...trainingWeekRoot(patientId), weekStart ?? "atual"], queryFn: () => getPatientTrainingWeek(patientId, weekStart), staleTime: 30_000, retry: 1 });
}

export interface GoalsInput { strength: number | null; cardio: number | null; mobility: number | null; mobilityChanged: boolean }

/** Salva as três metas: força e cardio na mesma chamada; a de mobilidade só se mudou (continua em patient_mobility_goals). */
export function useSaveTrainingGoals(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (g: GoalsInput) => {
      await setTrainingGoals(patientId, g.strength, g.cardio);
      if (g.mobilityChanged) await setMobilityGoal(patientId, g.mobility);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: trainingWeekRoot(patientId) });
      qc.invalidateQueries({ queryKey: mobilityKey(patientId) });
    },
  });
}
