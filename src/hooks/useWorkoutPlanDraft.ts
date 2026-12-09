import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useWriteGuard } from "@/hooks/useDisciplines";
import {
  discardWorkoutPlanDraft,
  getWorkoutPlanDraft,
  saveWorkoutPlanDraft,
  type WorkoutPlanDraftPayload,
} from "@/lib/api/workoutPlanDraft";
import { qk } from "@/lib/queryKeys";

/** Rascunho guardado do plano de treino publicado (Quadro #2693). `enabled` = só busca quando a tela precisa (plano publicado, sem rascunho da IA). */
export function useWorkoutPlanDraft(patientId: string, enabled: boolean) {
  return useQuery({
    queryKey: qk.workoutPlanDraft(patientId),
    queryFn: () => getWorkoutPlanDraft(patientId),
    enabled: enabled && Boolean(patientId),
    retry: false,
    refetchOnWindowFocus: false, // não reescreve o formulário aberto
  });
}

export function useSaveWorkoutPlanDraft(patientId: string) {
  const qc = useQueryClient();
  const guard = useWriteGuard();
  return useMutation({
    mutationFn: (payload: WorkoutPlanDraftPayload) => {
      guard("workout");
      return saveWorkoutPlanDraft(patientId, payload);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.workoutPlanDraft(patientId) }),
  });
}

export function useDiscardWorkoutPlanDraft(patientId: string) {
  const qc = useQueryClient();
  const guard = useWriteGuard();
  return useMutation({
    mutationFn: () => {
      guard("workout");
      return discardWorkoutPlanDraft(patientId);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.workoutPlanDraft(patientId) }),
  });
}
