import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { listRooms, roomBusy, saveRoom } from "@/lib/api/clinicRooms";

export const useRooms = (clinicId: string | null | undefined) =>
  useQuery({ queryKey: ["clinicRooms", clinicId ?? "none"], queryFn: () => listRooms(clinicId as string), enabled: Boolean(clinicId), staleTime: 60_000 });

export function useSaveRoom(clinicId: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (i: Parameters<typeof saveRoom>[1]) => saveRoom(clinicId, i), onSuccess: () => qc.invalidateQueries({ queryKey: ["clinicRooms", clinicId] }) });
}

/** Aviso (não impede salvar): o que já ocupa a sala nos horários escolhidos. */
export const useRoomBusy = (clinicId: string, roomId: string | null, starts: string[], ends: (string | null)[], exclude: string | null) =>
  useQuery({
    queryKey: ["roomBusy", clinicId, roomId, starts, ends, exclude],
    queryFn: () => roomBusy(clinicId, roomId as string, starts, ends, exclude),
    enabled: Boolean(roomId && starts.length),
    staleTime: 0,
  });
