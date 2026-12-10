import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  archivePdocTemplate, duplicatePdocTemplate, getPdocContext, getPdocProfile, listPdocTemplates, savePdocProfile, savePdocTemplate,
  type PdocScope, type SavePdocTemplateInput,
} from "@/lib/api/patientDocs";

const KEY = ["pdoc-templates"] as const;
const PROFILE_KEY = ["pdoc-profile"] as const;

export const usePdocTemplates = (includeArchived: boolean, enabled = true) =>
  useQuery({ queryKey: [...KEY, includeArchived], queryFn: () => listPdocTemplates(includeArchived), enabled });

function useTemplateMutation<TVars>(fn: (v: TVars) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: KEY }) });
}
export const useSavePdocTemplate = () => useTemplateMutation((v: SavePdocTemplateInput) => savePdocTemplate(v));
export const useDuplicatePdocTemplate = () => useTemplateMutation((v: { id: string; scope: PdocScope }) => duplicatePdocTemplate(v.id, v.scope));
export const useArchivePdocTemplate = () => useTemplateMutation((v: { id: string; archived: boolean }) => archivePdocTemplate(v.id, v.archived));

export const usePdocContext = (patientId: string, agendaAppointmentId: string | null, encounterId: string | null, enabled = true) =>
  useQuery({ queryKey: ["pdoc-context", patientId, agendaAppointmentId, encounterId], queryFn: () => getPdocContext(patientId, agendaAppointmentId, encounterId), enabled, staleTime: 0, gcTime: 0 });

export const usePdocProfile = (enabled = true) => useQuery({ queryKey: PROFILE_KEY, queryFn: getPdocProfile, enabled });
export function useSavePdocProfile() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: savePdocProfile, onSuccess: () => qc.invalidateQueries({ queryKey: PROFILE_KEY }) });
}
