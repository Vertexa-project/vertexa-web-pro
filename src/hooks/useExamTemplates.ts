import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { archiveExamTemplate, duplicateExamTemplate, listExamTemplates, saveExamTemplate, type ExamTemplateScope, type SaveExamTemplateInput } from "@/lib/api/examTemplates";

const KEY = ["exam-templates"] as const;

export const useExamTemplates = (includeArchived: boolean, enabled = true) =>
  useQuery({ queryKey: [...KEY, includeArchived], queryFn: () => listExamTemplates(includeArchived), enabled });

function useExamTemplateMutation<TVars>(fn: (v: TVars) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: KEY }) });
}
export const useSaveExamTemplate = () => useExamTemplateMutation((v: SaveExamTemplateInput) => saveExamTemplate(v));
export const useDuplicateExamTemplate = () => useExamTemplateMutation((v: { id: string; scope: ExamTemplateScope }) => duplicateExamTemplate(v.id, v.scope));
export const useArchiveExamTemplate = () => useExamTemplateMutation((v: { id: string; archived: boolean }) => archiveExamTemplate(v.id, v.archived));
