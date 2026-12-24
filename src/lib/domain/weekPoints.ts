// Card de pontos da semana (Quadro #3428, C16). Números, pontos forte e a melhorar e recado vêm PRONTOS de
// public.patient_week_points (a mesma resposta do app); aqui só o texto de tela. Puro.
import { NOTE_MAX } from "@/lib/domain/weeklyNote";

export type GoalStatus = "cumprida" | "em_andamento" | "sem_registro";
export interface WeekGoal { area: string; label: string; done: number; expected: number; unit: string; status: GoalStatus }
export interface WeekPoints {
  from: string;
  to: string;
  week_start: string;
  vri: number | null;
  streak: number | null;
  goals: WeekGoal[];
  goals_met: number;
  goals_total: number;
  strong: { area: string; text: string } | null;
  strong_empty: string | null;
  improve: { area: string; text: string } | null;
  improve_empty: string | null;
  note: { body: string; author: string; date: string } | null;
}

export const NO_DATA = "sem registro suficiente";
const brDay = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

export const vriText = (p: WeekPoints): string => (p.vri == null ? NO_DATA : `${p.vri} de 100`);
export const streakText = (p: WeekPoints): string => (p.streak == null ? NO_DATA : `${p.streak} ${p.streak === 1 ? "dia" : "dias"}`);
export const goalsText = (p: WeekPoints): string => (p.goals_total === 0 ? NO_DATA : `${p.goals_met} de ${p.goals_total}`);
export const goalText = (g: WeekGoal): string => (g.status === "sem_registro" ? "sem registro" : `${g.done} de ${g.expected} ${g.unit}${g.status === "cumprida" ? " · cumprida" : ""}`);
export const periodText = (p: WeekPoints): string => `${brDay(p.from)} a ${brDay(p.to)}`;
export const noteSignature = (n: NonNullable<WeekPoints["note"]>): string => `${n.author} · ${brDay(n.date)}`;

/** Rascunho do recado a partir do que o dado confirma. Só vai ao paciente depois de um profissional aprovar. */
export function noteSuggestion(p: WeekPoints): string {
  return [p.strong?.text, p.improve?.text].filter(Boolean).join(" ").slice(0, NOTE_MAX).trim();
}
