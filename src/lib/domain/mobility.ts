/** Mobilidade como modalidade acompanhada (cartão 2055, Entrega 1). Puro: rótulos e texto de progresso. Nada aqui infere ganho de amplitude. */
import { regionLabel } from "./exerciseTaxonomy";

export interface MobilitySessionRow {
  id: string;
  performed_on: string;
  duration_min: number;
  regions: string[];
  difficulty: number;
  context: "independente" | "aquecimento" | "final";
  workout_name: string | null;
  exercises: { id: string; name: string; version: number }[];
}
export interface MobilityWeek {
  week_start: string;
  week_end: string;
  done: number;
  minutes: number;
  /** null = sem meta (nunca 0%) */
  goal: number | null;
  /** null quando não há meta; trava em 100 */
  pct: number | null;
  extra: number;
  sessions: MobilitySessionRow[];
  can_set_goal?: boolean;
}

export const CONTEXT_LABEL: Record<MobilitySessionRow["context"], string> = { independente: "Sessão independente", aquecimento: "Aquecimento do treino", final: "Final do treino" };
export const GOAL_MAX = 14;

/** "1 de 3 sessões" com meta; "Sem meta" sem ela (nunca "0%"). */
export function mobilityProgressText(w: Pick<MobilityWeek, "done" | "goal">): string {
  if (w.goal == null) return "Sem meta";
  return `${w.done} de ${w.goal} ${w.goal === 1 ? "sessão" : "sessões"}`;
}
export function sessionsText(n: number): string { return `${n} ${n === 1 ? "sessão" : "sessões"}`; }
export function regionsText(regions: string[]): string { return regions.map(regionLabel).join(", "); }
export function dayBR(iso: string): string { const [, m, d] = iso.split("-"); return `${d}/${m}`; }

/** Meta digitada → número 1..14, ou null se vazio/inválido. */
export function parseGoal(raw: string): number | null {
  const n = Number(raw.trim());
  return Number.isInteger(n) && n >= 1 && n <= GOAL_MAX ? n : null;
}
