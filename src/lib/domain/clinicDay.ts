// Visão "Clínica inteira": uma coluna por profissional no dia (Quadro #3428, C17). Puro.
import type { AgendaItem } from "@/types/db";

export const DAY_START = 6 * 60;
export const DAY_END = 23 * 60;
export const NO_PRO = "sem";

export interface DayEvent { item: AgendaItem; top: number; bottom: number; lane: number; lanes: number }
export interface DayColumn { id: string; name: string; events: DayEvent[]; allDay: AgendaItem[] }

const proOf = (it: AgendaItem): string | null | undefined =>
  it.source === "block" ? it.block?.professional_id : it.source === "reminder" ? it.reminder?.professional_id : it.appointment?.professional_id;

/** Minutos do dia ocupados pelo item dentro da faixa 06:00–23:00; nulo quando não toca o dia. */
export function minutesInDay(item: AgendaItem, day: Date): { top: number; bottom: number } | null {
  const start = new Date(item.starts_at).getTime();
  const end = item.ends_at ? new Date(item.ends_at).getTime() : start + (item.source === "reminder" ? 30 : 60) * 60_000;
  const at = (m: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, m).getTime();
  if (end <= at(DAY_START) || start >= at(DAY_END)) return null;
  const min = (t: number) => Math.round((Math.min(Math.max(t, at(DAY_START)), at(DAY_END)) - at(0)) / 60_000);
  return { top: min(start), bottom: Math.max(min(end), min(start) + 15) };
}

/** Itens que se sobrepõem dividem a largura da coluna. */
function lanes(events: DayEvent[]): DayEvent[] {
  events.sort((a, b) => a.top - b.top || b.bottom - a.bottom);
  let group: DayEvent[] = [];
  let ends: number[] = [];
  const close = () => { for (const e of group) e.lanes = ends.length; group = []; ends = []; };
  for (const e of events) {
    if (group.length && e.top >= Math.max(...ends)) close();
    const free = ends.findIndex((end) => end <= e.top);
    e.lane = free < 0 ? ends.length : free;
    ends[e.lane] = e.bottom;
    group.push(e);
  }
  close();
  return events;
}

const sameDate = (iso: string, day: Date) => iso === `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;

/**
 * Uma coluna por profissional, mais "Sem profissional" quando algo não cabe em nenhuma.
 * Bloqueio da clínica toda aparece em todas; eventos do Google vão para a coluna de quem está logado.
 */
export function clinicDayColumns(items: AgendaItem[], pros: { id: string; name: string }[], day: Date, selfId: string | null): DayColumn[] {
  const known = new Set(pros.map((p) => p.id));
  const all = [...pros, { id: NO_PRO, name: "Sem profissional" }];
  const bucket = new Map(all.map((p) => [p.id, { id: p.id, name: p.name, events: [] as DayEvent[], allDay: [] as AgendaItem[] }]));
  for (const item of items) {
    const own = item.source === "google" ? selfId : proOf(item);
    // consulta antiga em nome de quem não atende: coluna com o nome da pessoa, não "Sem profissional"
    if (own && !known.has(own) && item.source === "internal" && item.appointment?.professional_name) {
      known.add(own);
      bucket.set(own, { id: own, name: item.appointment.professional_name, events: [], allDay: [] });
    }
    const targets = item.source === "block" && !own ? (pros.length ? pros.map((p) => p.id) : [NO_PRO]) : [own && known.has(own) ? own : NO_PRO];
    if (item.all_day) {
      if (sameDate(item.starts_at.slice(0, 10), day)) for (const t of targets) bucket.get(t)!.allDay.push(item);
      continue;
    }
    const span = minutesInDay(item, day);
    if (span) for (const t of targets) bucket.get(t)!.events.push({ item, ...span, lane: 0, lanes: 1 });
  }
  return [...bucket.values()].filter((c) => c.id !== NO_PRO || c.events.length + c.allDay.length > 0).map((c) => ({ ...c, events: lanes(c.events) }));
}

/** Clique na coluna: horário em passos de 30 minutos. */
export function slotAt(day: Date, offsetPx: number, hourPx: number): Date {
  const raw = DAY_START + Math.floor((offsetPx / hourPx) * 2) * 30;
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, Math.max(DAY_START, Math.min(DAY_END - 30, raw)));
}
