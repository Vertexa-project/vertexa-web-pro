import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { listReportedMessages, moderateMessage, type ModerationAction } from "@/lib/api/muralModeration";

export const reportedKey = (clinicId: string | null) => ["expedicoes", "moderacao", clinicId] as const;

/** Mensagens denunciadas da clínica (só da própria; o servidor garante). */
export const useReportedMessages = (clinicId: string | null, enabled: boolean) =>
  useQuery({ queryKey: reportedKey(clinicId), queryFn: () => listReportedMessages(clinicId as string), enabled: Boolean(clinicId) && enabled, staleTime: 15_000, retry: 1 });

/** Manter ou Remover: depois de decidir (ou de um erro, p. ex. outra pessoa decidiu antes) a lista é recarregada. */
export const useModerateMessage = (clinicId: string | null) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { postId: string; action: ModerationAction }) => moderateMessage(clinicId as string, v.postId, v.action),
    onSettled: () => { void qc.invalidateQueries({ queryKey: reportedKey(clinicId) }); },
  });
};
