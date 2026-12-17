import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { createLabelFood, deleteGuidanceModel, getMealShareDraft, listFoods, listMealOptionItems, listGuidanceModels, markMealShareExported, saveGuidanceModel, saveMealShareDraft, type ExportChannel, type LabelFoodInput } from "@/lib/api/mealShare";
import type { GuidanceModel, SharePlan } from "@/lib/domain/mealShare/types";

const keys = {
  foods: ["mealShare", "foods"] as const,
  draft: (patientId: string) => ["mealShare", "draft", patientId] as const,
  models: ["mealShare", "guidanceModels"] as const,
};

export const useFoodCatalog = (enabled = true) => useQuery({ queryKey: keys.foods, queryFn: listFoods, enabled, staleTime: 5 * 60_000 });

export const useMealShareDraft = (patientId: string, enabled = true) => useQuery({ queryKey: keys.draft(patientId), queryFn: () => getMealShareDraft(patientId), enabled: enabled && Boolean(patientId) });

export const useMealOptionItems = (mealIds: string[]) => useQuery({ queryKey: ["mealShare", "optionItems", ...mealIds] as const, queryFn: () => listMealOptionItems(mealIds), staleTime: 60_000 });

export const useGuidanceModels = (enabled = true) => useQuery({ queryKey: keys.models, queryFn: listGuidanceModels, enabled });

export function useSaveMealShareDraft(patientId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (plan: SharePlan) => saveMealShareDraft(patientId, plan), onSuccess: () => qc.invalidateQueries({ queryKey: keys.draft(patientId) }) });
}

export function useMarkMealShareExported(patientId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (channel: ExportChannel) => markMealShareExported(patientId, channel), onSuccess: () => qc.invalidateQueries({ queryKey: keys.draft(patientId) }) });
}

export function useSaveGuidanceModel(clinicId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { name: string; orientations: GuidanceModel["orientations"] }) => {
      if (!clinicId) throw new Error("Clínica não identificada.");
      return saveGuidanceModel(clinicId, v.name, v.orientations);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.models }),
  });
}

export function useDeleteGuidanceModel() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => deleteGuidanceModel(id), onSuccess: () => qc.invalidateQueries({ queryKey: keys.models }) });
}

export function useCreateLabelFood() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (i: LabelFoodInput) => createLabelFood(i), onSuccess: () => qc.invalidateQueries({ queryKey: keys.foods }) });
}
