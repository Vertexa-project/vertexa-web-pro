import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchPlanSource } from "@/lib/api/carePlan";
import {
  checkReturnReport, getReturnReport, listPlanVersions, saveReturnReport, uploadAndIssue, type IssueInput,
} from "@/lib/api/returnReport";
import type { PlanContent } from "@/lib/domain/carePlan/types";
import type { ReportMilestone } from "@/lib/domain/returnReport";
import { qk } from "@/lib/queryKeys";

/** Rascunho salvo + data do último plano aprovado. Sem acesso clínico a RPC recusa (erro): a tela esconde o bloco. */
export const useReturnReportState = (patientId: string) =>
  useQuery({ queryKey: qk.patientReturnReport(patientId), queryFn: () => getReturnReport(patientId), enabled: Boolean(patientId), retry: false });

/** As fontes do plano; relidas sempre que a tela abre ou volta ao foco, para acusar o que mudou. */
export const usePlanSource = (args: { patientId: string; patientName: string; encounterId: string | null; periodFrom: string | null; enabled: boolean }) =>
  useQuery({
    queryKey: [...qk.patientReturnReport(args.patientId), "source", args.encounterId, args.periodFrom],
    queryFn: () => fetchPlanSource(args),
    enabled: args.enabled && Boolean(args.patientId),
    staleTime: 0,
  });

export const usePlanVersions = (patientId: string) =>
  useQuery({ queryKey: [...qk.patientReturnReport(patientId), "versions"], queryFn: () => listPlanVersions(patientId), enabled: Boolean(patientId), retry: false });

/** Aprovar mexe em vários lugares: plano, documentos, entregas ao app, cronograma e fila do Hoje, lembretes. */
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
    mutationFn: (v: { encounterId: string | null; content: PlanContent; milestones: ReportMilestone[] }) => saveReturnReport(patientId, v.encounterId, v.content, v.milestones),
    onSuccess: done,
  });
}

export function useApprovePlan(patientId: string) {
  const done = useRefresh(patientId);
  return useMutation({
    /** `build` só roda depois de o banco aceitar o conteúdo salvo. */
    mutationFn: async (i: Omit<IssueInput, "blob"> & { build: () => Promise<Blob> }) => {
      if ((await checkReturnReport(i.reportId)).already) return { documentId: "", milestones: 0, already: true };
      return uploadAndIssue({ ...i, blob: await i.build() });
    },
    onSuccess: done,
    onError: done,
  });
}
