import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { getSuggestHistory, listMuscleKeywords, recordSuggestionEvent, type SuggestionEvent } from "@/lib/api/workoutSuggest";
import type { Keyword } from "@/lib/domain/workoutSuggest";

const NO_KEYWORDS: Keyword[] = [];

/** Palavras-chave dos grupos (tabela muscle_keywords): mudam raramente, cache longo. Sem a tabela, sem detecção (a caixa só não aparece). */
export function useMuscleKeywords(enabled: boolean) {
  const q = useQuery({ queryKey: ["muscleKeywords"], queryFn: listMuscleKeywords, staleTime: 60 * 60 * 1000, enabled, retry: false });
  return q.data ?? NO_KEYWORDS;
}

/** Histórico do profissional por grupo (90 dias). Só consulta quando há grupo detectado. */
export function useSuggestHistory(groups: string[], enabled: boolean) {
  const key = [...groups].sort().join("|");
  const q = useQuery({ queryKey: ["workoutSuggestHistory", key], queryFn: () => getSuggestHistory(groups), staleTime: 5 * 60 * 1000, enabled: enabled && groups.length > 0, retry: false });
  return useMemo(() => new Map(Object.entries(q.data ?? {})), [q.data]);
}

export function useSuggestionEvents(patientId: string) {
  return useCallback((e: SuggestionEvent) => { void recordSuggestionEvent(patientId, e); }, [patientId]);
}
