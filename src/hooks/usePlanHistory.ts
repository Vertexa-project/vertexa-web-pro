import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getNutritionPlanHistory, restoreNutritionPlanVersion } from "@/lib/api/planHistory";
import { useWriteGuard } from "@/hooks/useDisciplines";
import { qk } from "@/lib/queryKeys";
import { simulationRoot } from "@/hooks/useNutritionSimulation";

const historyKey = (patientId: string) => [...qk.nutritionPlan(patientId), "history"] as const;

export const useNutritionPlanHistory = (patientId: string, enabled: boolean) =>
  useQuery({ queryKey: historyKey(patientId), queryFn: () => getNutritionPlanHistory(patientId), enabled: enabled && Boolean(patientId), staleTime: 0 });

export function useRestoreNutritionPlan(patientId: string) {
  const qc = useQueryClient();
  const guard = useWriteGuard();
  return useMutation({
    mutationFn: (v: { versionId: string; expectedAt: string | null }) => {
      guard("nutrition");
      return restoreNutritionPlanVersion(v.versionId, v.expectedAt);
    },
    // a chave do plano cobre também o histórico
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: qk.nutritionPlan(patientId) }),
      qc.invalidateQueries({ queryKey: simulationRoot(patientId) }),
      qc.invalidateQueries({ queryKey: qk.allPlans }),
    ]),
  });
}
