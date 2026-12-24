// Bloqueios e lembretes no calendário, e a repetição do bloqueio (Quadro #3428, C17). Puro.
import { BLOCK_LABEL, type BlockKind } from "./agendaOnline";
import type { AgendaItem } from "@/types/db";

export interface CalendarBlock {
  id: string; professional_id: string | null; kind: BlockKind; starts_at: string; ends_at: string;
  note: string | null; series_id: string | null; can_edit: boolean;
}
export interface CalendarReminder {
  id: string; title: string; starts_at: string | null; due_on: string | null;
  patient_id: string | null; patient_name: string | null; professional_id: string | null;
}
export interface CalendarExtras { blocks: CalendarBlock[]; reminders: CalendarReminder[] }

export const BLOCK_REPEAT = { nenhuma: "Não repetir", diaria: "Todo dia", semanal: "Toda semana", quinzenal: "A cada 15 dias", mensal: "Todo mês" } as const;
export type BlockRepeat = keyof typeof BLOCK_REPEAT;
export const MAX_REPEAT = 60;
const STEP_DAYS: Record<Exclude<BlockRepeat, "nenhuma" | "mensal">, number> = { diaria: 1, semanal: 7, quinzenal: 14 };

/** Mesmo horário do relógio, `n` passos depois. No mensal, dia que não existe vira o último do mês. */
function shift(d: Date, repeat: BlockRepeat, n: number): Date {
  const out = new Date(d);
  if (repeat === "mensal") {
    out.setDate(1);
    out.setMonth(out.getMonth() + n);
    out.setDate(Math.min(d.getDate(), new Date(out.getFullYear(), out.getMonth() + 1, 0).getDate()));
  } else if (repeat !== "nenhuma") out.setDate(out.getDate() + STEP_DAYS[repeat] * n);
  return out;
}

/** Os períodos a bloquear. `times` é o total de vezes, contando a primeira. */
export function blockPeriods(start: Date, end: Date, repeat: BlockRepeat, times: number): { starts_at: string; ends_at: string }[] {
  const total = repeat === "nenhuma" ? 1 : Math.max(1, Math.min(MAX_REPEAT, Math.floor(times) || 1));
  const duration = end.getTime() - start.getTime();
  return Array.from({ length: total }, (_, i) => {
    const s = shift(start, repeat, i);
    return { starts_at: s.toISOString(), ends_at: new Date(s.getTime() + duration).toISOString() };
  });
}

export function blockTitle(b: CalendarBlock, proName: string | null): string {
  const who = b.professional_id ? proName : "toda a clínica";
  return ["Bloqueio", BLOCK_LABEL[b.kind], who, b.note].filter(Boolean).join(" · ");
}

export function reminderTitle(r: CalendarReminder): string {
  return ["Lembrete", r.title, r.patient_name].filter(Boolean).join(" · ");
}

export function extrasToItems(extras: CalendarExtras | null | undefined, proNames: Record<string, string>): AgendaItem[] {
  const base = { patient_name: null, professional_name: null };
  const blocks: AgendaItem[] = (extras?.blocks ?? []).map((b) => ({
    ...base, id: `block:${b.id}`, source: "block", title: blockTitle(b, b.professional_id ? proNames[b.professional_id] ?? null : null),
    starts_at: b.starts_at, ends_at: b.ends_at, all_day: false, block: b,
  }));
  const reminders: AgendaItem[] = (extras?.reminders ?? []).map((r) => ({
    ...base, id: `reminder:${r.id}`, source: "reminder", title: reminderTitle(r),
    // sem hora (criado fora da agenda): fica em "Dia todo" na data do prazo
    starts_at: r.starts_at ?? r.due_on ?? "", ends_at: null, all_day: !r.starts_at, reminder: r,
  }));
  return [...blocks, ...reminders];
}

/** Filtro por profissional: bloqueio da clínica toda vale para qualquer um. */
export function matchesProfessional(item: AgendaItem, filter: string): boolean {
  if (filter === "todos") return true;
  if (item.source === "block") return !item.block?.professional_id || item.block.professional_id === filter;
  const id = item.source === "reminder" ? item.reminder?.professional_id : item.appointment?.professional_id;
  if (item.source === "google") return false;
  return filter === "sem" ? !id : id === filter;
}
