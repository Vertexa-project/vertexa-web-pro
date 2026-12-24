// Salas por local e sala ocupada (Quadro #3428, E10 C23). O servidor decide quem cadastra (só o administrador).
import { supabase } from "@/lib/supabase";
import type { ClinicRoom, RoomBusy } from "@/lib/domain/clinicRooms";

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const listRooms = (clinicId: string) => rpc<ClinicRoom[] | null>("ag_list_rooms", { p_clinic: clinicId }).then((r) => r ?? []);
export const saveRoom = (clinicId: string, i: { id: string | null; unitId: string | null; name: string; active: boolean }) =>
  rpc<string>("ag_save_room", { p_clinic: clinicId, p_id: i.id, p_unit: i.unitId, p_name: i.name.trim(), p_active: i.active });
export const roomBusy = (clinicId: string, roomId: string, starts: string[], ends: (string | null)[], exclude: string | null) =>
  rpc<RoomBusy[] | null>("ag_room_busy", { p_clinic: clinicId, p_room: roomId, p_starts: starts, p_ends: ends, p_exclude: exclude }).then((r) => r ?? []);
