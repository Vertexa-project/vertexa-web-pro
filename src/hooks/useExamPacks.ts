import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { archiveExamPack, listExamPacks, saveExamPack } from "@/lib/api/examPacks";

const KEY = ["exam-packs"] as const;
export const useExamPacks = () => useQuery({ queryKey: KEY, queryFn: listExamPacks });
export function useSaveExamPack() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: saveExamPack, onSuccess: () => qc.invalidateQueries({ queryKey: KEY }) });
}
export function useArchiveExamPack() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: archiveExamPack, onSuccess: () => qc.invalidateQueries({ queryKey: KEY }) });
}
