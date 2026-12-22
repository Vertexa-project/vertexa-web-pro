import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { approveMobility, EMPTY_MOBILITY, loadMobilityData } from "@/lib/api/mobilityMap";

const KEY = ["mobilityMap"];

export function useMobilityMap(enabled = true) {
  const q = useQuery({ queryKey: KEY, queryFn: loadMobilityData, staleTime: 10 * 60 * 1000, enabled });
  return q.data ?? EMPTY_MOBILITY;
}

export function useApproveMobility() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: approveMobility, onSuccess: () => qc.invalidateQueries({ queryKey: KEY }) });
}
