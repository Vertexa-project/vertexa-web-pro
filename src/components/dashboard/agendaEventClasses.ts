// Classes do item da agenda, iguais no calendário e na "Clínica inteira". Cor = tipo; formato = o que é; barra = situação.
import { GOOGLE_META, SITUATION_META, situationOf, TYPE_META } from "@/lib/domain/agenda";
import type { AgendaItem } from "@/types/db";

export function agendaItemClasses(item: AgendaItem, teleIds: ReadonlySet<string>): string[] {
  if (item.source === "google") return [GOOGLE_META.className];
  if (item.source === "block") return ["vtx-kind-block"];
  if (item.source === "reminder") return ["vtx-kind-reminder"];
  const out: string[] = [];
  if (item.appointmentType) out.push(TYPE_META[item.appointmentType].className);
  if (item.appointment) out.push(teleIds.has(item.appointment.id) ? "vtx-kind-tele" : "vtx-kind-office", "fc-evt-sit", SITUATION_META[situationOf(item.appointment)].className);
  return out;
}
