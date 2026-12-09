import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { generateAiSummary, listAiSummaries } from "@/lib/api/aiSummary";
import { getLastFinalizedConsultAt } from "@/lib/api/lastConsultation";
import type { AiSummaryKind } from "@/lib/domain/aiSummary";

const key = (patientId: string) => ["patient", patientId, "aiSummaries"] as const;

/** Lê os resumos guardados (sem gerar nada). Erro = sem acesso clínico: as telas escondem o bloco. */
export const useAiSummaries = (patientId: string, enabled = true) =>
  useQuery({ queryKey: key(patientId), queryFn: () => listAiSummaries(patientId), enabled: Boolean(patientId) && enabled, staleTime: 30_000, retry: false });

export function useGenerateAiSummary(patientId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { kind: AiSummaryKind; preConsultaId?: string }) => generateAiSummary(v.kind, patientId, v.preConsultaId),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(patientId) }),
  });
}

/** Mesma chave do botão de relatório da ficha: a data é compartilhada, não vira outra ida ao banco. */
export const useLastFinalizedConsult = (patientId: string) =>
  useQuery({ queryKey: ["patient", patientId, "last-finalized-consult"], queryFn: () => getLastFinalizedConsultAt(patientId), enabled: Boolean(patientId), staleTime: 60_000 });
