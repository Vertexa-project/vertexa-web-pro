import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  discardReturnReport, fetchReturnReportSource, getReturnReport, saveReturnReport, uploadAndIssue, type IssueInput,
} from "@/lib/api/returnReport";
import type { ReportMilestone, ReturnReportContent } from "@/lib/domain/returnReport";
import { qk } from "@/lib/queryKeys";

/** Rascunho salvo + data do último relatório emitido. Sem acesso clínico a RPC recusa (erro): a tela esconde o bloco. */
export const useReturnReportState = (patientId: string) =>
  useQuery({ queryKey: qk.patientReturnReport(patientId), queryFn: () => getReturnReport(patientId), enabled: Boolean(patientId), retry: false });

/** O que a ficha já tem (para montar o rascunho por regras). Só lê quando o diálogo abre e ainda não há rascunho. */
export const useReturnReportSource = (args: { patientId: string; patientName: string; encounterId: string | null; periodFrom: string | null; enabled: boolean }) =>
  useQuery({
    queryKey: [...qk.patientReturnReport(args.patientId), "source", args.encounterId, args.periodFrom],
    queryFn: () => fetchReturnReportSource(args),
    enabled: args.enabled && Boolean(args.patientId),
    staleTime: 0,
    gcTime: 0,
  });

/** Emitir mexe em vários lugares: relatório, documentos, entregas ao app, cronograma e fila do Hoje, lembretes. */
function useRefresh(patientId: string) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: qk.patientReturnReport(patientId) });
    qc.invalidateQueries({ queryKey: qk.patientDeliveries(patientId) });
    qc.invalidateQueries({ queryKey: qk.patientExams(patientId) });
    qc.invalidateQueries({ queryKey: qk.patientCare(patientId) });
    qc.invalidateQueries({ queryKey: qk.patientReminders(patientId) });
    qc.invalidateQueries({ queryKey: qk.secretaryAll });
    qc.invalidateQueries({ queryKey: qk.clinicReminders });
  };
}

export function useSaveReturnReport(patientId: string) {
  const done = useRefresh(patientId);
  return useMutation({
    mutationFn: (v: { encounterId: string | null; content: ReturnReportContent; milestones: ReportMilestone[] }) => saveReturnReport(patientId, v.encounterId, v.content, v.milestones),
    onSuccess: done,
  });
}
export function useDiscardReturnReport(patientId: string) {
  const done = useRefresh(patientId);
  return useMutation({ mutationFn: (id: string) => discardReturnReport(id), onSuccess: done });
}
export function useIssueReturnReport(patientId: string) {
  const done = useRefresh(patientId);
  return useMutation({ mutationFn: (i: IssueInput) => uploadAndIssue(i), onSuccess: done, onError: done });
}
