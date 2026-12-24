// Salas e filtros da agenda única (Quadro #3428, E10 C23). Puro.
import { matchesProfessional } from "./agendaExtras";
import type { AgendaItem } from "@/types/db";

export interface ClinicRoom { id: string; unit_id: string; name: string; is_active: boolean }
export interface RoomBusy { starts_at: string; ends_at: string | null; professional_name: string | null }

/** Filtros da agenda: "todos", um id ou "sem". */
export interface AgendaFilters { unit: string; professional: string; service: string; room: string }

const match = (filter: string, id: string | null | undefined) => filter === "todos" || (filter === "sem" ? !id : id === filter);

/**
 * Compromisso da agenda (interno ou Google). O Google é da própria pessoa: aparece sem filtro de local, serviço e sala,
 * com "todos" os profissionais ou só os dela.
 */
export function matchesAgenda(item: AgendaItem, f: AgendaFilters, selfId: string | null): boolean {
  if (item.source === "google") return f.unit === "todos" && f.service === "todos" && f.room === "todos" && (f.professional === "todos" || f.professional === selfId);
  if (item.source !== "internal") return true;
  const a = item.appointment;
  return match(f.unit, a?.unit_id) && match(f.service, a?.service_id) && match(f.room, a?.room_id) && matchesProfessional(item, f.professional);
}

/** Salas que o compromisso pode usar: ativas (ou a que ele já tem), do local escolhido. */
export function roomOptions(rooms: ClinicRoom[], unitId: string | null, current: string | null): ClinicRoom[] {
  return rooms.filter((r) => (r.is_active || r.id === current) && (!unitId || r.unit_id === unitId));
}

export function roomErrorText(error: unknown): string {
  const msg = String((error as { message?: unknown } | null)?.message ?? "");
  if (msg.includes("ROOM_DUPLICATE")) return "Já existe uma sala com esse nome neste local.";
  if (msg.includes("ROOM_NAME")) return "Informe o nome da sala (até 60 letras).";
  if (msg.includes("ROOM_NOT_FOUND")) return "Essa sala não existe mais. Atualize a página.";
  if (msg.includes("forbidden")) return "Só o administrador cadastra salas.";
  return "Não foi possível salvar a sala. Tente novamente.";
}
