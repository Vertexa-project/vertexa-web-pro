import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  archiveTemplate,
  deleteTemplate,
  duplicateTemplate,
  getStartOptions,
  listTemplates,
  listTemplateVersions,
  saveTemplate,
  setDefaultTemplate,
  type SaveTemplateInput,
  type TemplateScope,
} from "@/lib/api/clinicalTemplates";

const KEY = ["clinical", "templates"] as const;

export const useTemplates = (includeArchived: boolean, enabled = true) =>
  useQuery({ queryKey: [...KEY, "list", includeArchived], queryFn: () => listTemplates(includeArchived), enabled });

export const useTemplateVersions = (id: string | null) =>
  useQuery({ queryKey: [...KEY, "versions", id], queryFn: () => listTemplateVersions(id as string), enabled: Boolean(id) });

export const useStartOptions = (patientId: string, enabled: boolean) =>
  useQuery({ queryKey: [...KEY, "start", patientId], queryFn: () => getStartOptions(patientId), enabled: enabled && Boolean(patientId), staleTime: 0, gcTime: 0 });

function useTemplateMutation<TVars>(fn: (v: TVars) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: KEY }) });
}

export const useSaveTemplate = () => useTemplateMutation((v: SaveTemplateInput) => saveTemplate(v));
export const useDuplicateTemplate = () => useTemplateMutation((v: { id: string; scope: TemplateScope; name?: string }) => duplicateTemplate(v.id, v.scope, v.name));
export const useArchiveTemplate = () => useTemplateMutation((v: { id: string; archived: boolean }) => archiveTemplate(v.id, v.archived));
export const useDeleteTemplate = () => useTemplateMutation((v: { id: string }) => deleteTemplate(v.id));
export const useSetDefaultTemplate = () => useTemplateMutation((v: { id: string; isDefault: boolean }) => setDefaultTemplate(v.id, v.isDefault));
