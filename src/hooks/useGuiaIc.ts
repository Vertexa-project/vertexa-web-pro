import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { approveGuideDoc, generateGuide, getGuideDoc, getGuideFacts, getGuideLibrary, listGuideDocs, listGuideModels, markGuideExported, newGuideVersion, saveGuideDoc, type GuideExportChannel } from "@/lib/api/guiaIc";
import type { GuiaDoc } from "../../supabase/functions/_shared/guiaIc/types";

const K = ["guiaIc"] as const;

/** Modelos da clínica (RLS: só equipe clínica da própria clínica). Vazio = sem botão. */
export const useGuideModels = (enabled = true) => useQuery({ queryKey: [...K, "models"], queryFn: listGuideModels, enabled, staleTime: 5 * 60_000 });
export const useGuideLibrary = (modelKey: string | null, version?: string) =>
  useQuery({ queryKey: [...K, "library", modelKey, version ?? "latest"], queryFn: () => getGuideLibrary(modelKey as string, version), enabled: Boolean(modelKey), staleTime: 10 * 60_000 });
export const useGuideDoc = (id: string | null) => useQuery({ queryKey: [...K, "doc", id], queryFn: () => getGuideDoc(id as string), enabled: Boolean(id), staleTime: 0, gcTime: 0 });
export const useGuideDocs = (patientId: string, enabled = true) => useQuery({ queryKey: [...K, "list", patientId], queryFn: () => listGuideDocs(patientId), enabled: enabled && Boolean(patientId), staleTime: 15_000 });
export const useGuideFacts = (patientId: string, enabled = true) => useQuery({ queryKey: [...K, "facts", patientId], queryFn: () => getGuideFacts(patientId), enabled: enabled && Boolean(patientId), staleTime: 0, gcTime: 0 });

export function useGuideMutations(patientId: string) {
  const qc = useQueryClient();
  const refreshList = () => qc.invalidateQueries({ queryKey: [...K, "list", patientId] });
  return {
    generate: useMutation({ mutationFn: (modelKey: string) => generateGuide(patientId, modelKey), onSuccess: refreshList }),
    save: useMutation({ mutationFn: (v: { id: string; content: GuiaDoc }) => saveGuideDoc(v.id, v.content), onSuccess: refreshList }),
    approve: useMutation({ mutationFn: (id: string) => approveGuideDoc(id), onSuccess: refreshList }),
    newVersion: useMutation({ mutationFn: (id: string) => newGuideVersion(id), onSuccess: refreshList }),
    exported: useMutation({ mutationFn: (v: { id: string; channel: GuideExportChannel }) => markGuideExported(v.id, v.channel), onSuccess: refreshList }),
  };
}
