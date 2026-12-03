import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  archiveClinicExpedition, createClinicExpedition, getExpeditionsOverview, getExpeditionsStats, setClinicExpeditions, updateClinicExpedition,
  type ExpeditionInput,
} from "@/lib/api/expedicoesPainel";

export const overviewKey = (clinicId: string | null) => ["expedicoes", "painel", clinicId] as const;
export const statsKey = (clinicId: string | null) => ["expedicoes", "acompanhamento", clinicId] as const;

export const useExpeditionsOverview = (clinicId: string | null, enabled: boolean) =>
  useQuery({ queryKey: overviewKey(clinicId), queryFn: () => getExpeditionsOverview(clinicId as string), enabled: Boolean(clinicId) && enabled, staleTime: 15_000, retry: 1 });

export const useExpeditionsStats = (clinicId: string | null, enabled: boolean) =>
  useQuery({ queryKey: statsKey(clinicId), queryFn: () => getExpeditionsStats(clinicId as string), enabled: Boolean(clinicId) && enabled, staleTime: 30_000, retry: 1 });

/** Depois de qualquer mudança (ou erro, p. ex. outra pessoa mexeu antes) a lista e o acompanhamento são recarregados. */
function useRefresh(clinicId: string | null) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: overviewKey(clinicId) });
    void qc.invalidateQueries({ queryKey: statsKey(clinicId) });
  };
}

export const useSetClinicExpeditions = (clinicId: string | null) => {
  const refresh = useRefresh(clinicId);
  return useMutation({ mutationFn: (enabled: boolean) => setClinicExpeditions(clinicId as string, enabled), onSettled: refresh });
};

export const useSaveExpedition = (clinicId: string | null) => {
  const refresh = useRefresh(clinicId);
  return useMutation({
    mutationFn: (v: { id: string | null; input: ExpeditionInput }) =>
      v.id ? updateClinicExpedition(clinicId as string, v.id, v.input) : createClinicExpedition(clinicId as string, v.input),
    onSettled: refresh,
  });
};

export const useArchiveExpedition = (clinicId: string | null) => {
  const refresh = useRefresh(clinicId);
  return useMutation({ mutationFn: (v: { id: string; archived: boolean }) => archiveClinicExpedition(clinicId as string, v.id, v.archived), onSettled: refresh });
};
