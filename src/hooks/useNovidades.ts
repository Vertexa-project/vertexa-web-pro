import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { createAnnouncement, listAnnouncements, updateAnnouncement } from "@/lib/api/novidades";
import type { AnnouncementInput } from "@/lib/domain/novidades";

export const novidadesKey = (clinicId: string | null) => ["novidades", clinicId] as const;

export const useAnnouncements = (clinicId: string | null, enabled: boolean) =>
  useQuery({ queryKey: novidadesKey(clinicId), queryFn: () => listAnnouncements(clinicId as string), enabled: Boolean(clinicId) && enabled, staleTime: 15_000, retry: 1 });

/** Criar, editar, fixar ou arquivar: depois (ou num erro) a lista é recarregada do servidor. */
export function useAnnouncementMutations(clinicId: string | null) {
  const qc = useQueryClient();
  const refresh = () => { void qc.invalidateQueries({ queryKey: novidadesKey(clinicId) }); };
  return {
    create: useMutation({ mutationFn: (v: AnnouncementInput) => createAnnouncement(clinicId as string, v), onSettled: refresh }),
    update: useMutation({ mutationFn: (v: { id: string; patch: Partial<AnnouncementInput> & { archived?: boolean } }) => updateAnnouncement(v.id, v.patch), onSettled: refresh }),
  };
}
