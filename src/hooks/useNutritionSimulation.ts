import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getPatientNutritionSimulation, saveMealOptionItems, setNutritionTargets, type OptionItemInput, type TargetsInput } from "@/lib/api/nutritionSimulator";
import { qk } from "@/lib/queryKeys";
import type { SimSelection } from "@/lib/domain/nutritionSimulator";

export const simulationRoot = (patientId: string) => ["nutrition", "simulation", patientId] as const;

/** Trocar a opção só troca a chave; a tela mantém o resultado anterior até o novo chegar (sem piscar). */
export function useNutritionSimulation(patientId: string, planId: string, selection: SimSelection, marginKcal: number | null) {
  return useQuery({
    queryKey: [...simulationRoot(patientId), planId, selection, marginKcal],
    queryFn: () => getPatientNutritionSimulation(patientId, selection, marginKcal),
    placeholderData: keepPreviousData, staleTime: 15_000, retry: 1,
  });
}

export function useSaveOptionItems(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { mealId: string; optionIndex: number; items: OptionItemInput[] }) => saveMealOptionItems(v.mealId, v.optionIndex, v.items),
    // o cartão do plano e o PDF somam os mesmos itens
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: simulationRoot(patientId) }), qc.invalidateQueries({ queryKey: qk.nutritionPlan(patientId) }), qc.invalidateQueries({ queryKey: ["mealShare", "optionItems"] })]),
  });
}

export function useSaveTargets(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (t: TargetsInput) => setNutritionTargets(patientId, t),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: simulationRoot(patientId) }), qc.invalidateQueries({ queryKey: qk.nutritionPlan(patientId) })]),
  });
}
