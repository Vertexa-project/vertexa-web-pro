import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { listLabFavorites, toggleLabFavorite } from "@/lib/api/examLabFavorites";
import { toggleLab } from "@/lib/domain/labExamCatalog";

const KEY = ["exam-lab-favorites"] as const;

export const useLabFavorites = (enabled = true) => useQuery({ queryKey: KEY, queryFn: listLabFavorites, enabled, staleTime: 60_000 });

/** A estrela muda na hora; se o servidor recusar, volta ao que era e a tela avisa. */
export function useToggleLabFavorite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => toggleLabFavorite(name),
    onMutate: async (name) => {
      await qc.cancelQueries({ queryKey: KEY });
      const before = qc.getQueryData<string[]>(KEY) ?? [];
      qc.setQueryData<string[]>(KEY, toggleLab(before, name));
      return { before };
    },
    onError: (_e, _n, ctx) => { if (ctx) qc.setQueryData(KEY, ctx.before); },
  });
}
