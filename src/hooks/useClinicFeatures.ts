import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { listClinicFeatures, setClinicFeature } from "@/lib/api/clinicFeatures";

const key = (clinicId: string | null | undefined) => ["clinic-features", clinicId ?? "none"] as const;

export const useClinicFeatures = (clinicId: string | null | undefined) =>
  useQuery({ queryKey: key(clinicId), queryFn: () => listClinicFeatures(clinicId as string), enabled: Boolean(clinicId), staleTime: 60_000, retry: false });

/** Ligada só com certeza: carregando, sem tabela ou com erro = desligada (a tela funciona como antes). */
export const useClinicFeature = (clinicId: string | null | undefined, feature: string): boolean =>
  useClinicFeatures(clinicId).data?.[feature] === true;

export function useSetClinicFeature(clinicId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { key: string; enabled: boolean }) => setClinicFeature(clinicId as string, v.key, v.enabled),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(clinicId) }),
  });
}
