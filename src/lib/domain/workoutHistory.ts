// Treino feito pelo paciente no app (Quadro #3118): o que a ficha mostra ao profissional, prescrito ao lado do feito.
// Funções puras de texto; as contas e a junção vêm prontas do servidor (patient_workout_history).
import { isoDateBRText } from "@/lib/domain/patientReminders";
import { isForgottenSession } from "@/lib/pdf/dataRules";

export interface PrescribedSets { sets: number | null; reps: number | string | null; load_kg: number | null }
export interface DoneSet { set_index: number; weight_kg: number; reps_done: number }
export interface HistoryExercise {
  workout_exercise_id: string | null;
  exercise_name: string;
  /** null = o exercício saiu do plano depois do treino. */
  prescribed: PrescribedSets | null;
  done: DoneSet[];
  note: string | null;
}
export interface HistorySession {
  id: string;
  workout_id: string | null;
  workout_name: string | null;
  performed_on: string;
  started_at: string | null;
  completed_at: string | null;
  duration_min: number | null;
  exercises: HistoryExercise[];
}
export interface WorkoutHistory { days: number; sessions: HistorySession[] }

export const HISTORY_EMPTY_TEXT = "Ainda sem treino registrado pelo app";
export const HISTORY_PERIODS = [30, 90] as const;
export type HistoryPeriod = (typeof HISTORY_PERIODS)[number];
export const HISTORY_PREVIEW = 5;

const nf = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
export const kgText = (n: number): string => nf.format(n);

/** "Prescrito 3 × 12 · 20 kg" (sem carga prescrita: só "3 × 12"). */
export function prescribedText(p: PrescribedSets | null): string {
  if (!p) return "Sem prescrição atual (exercício saiu do plano)";
  const body = [p.sets && p.reps != null && p.reps !== "" ? `${p.sets} × ${p.reps}` : p.sets ? `${p.sets} séries` : null, p.load_kg ? `${kgText(p.load_kg)} kg` : null].filter(Boolean).join(" · ");
  return body ? `Prescrito ${body}` : "Prescrito: sem detalhe";
}

/** "20 × 12" (carga × repetições); peso do corpo (0) aparece como "corpo × 12". */
export function setText(s: DoneSet): string {
  return `${s.weight_kg > 0 ? kgText(s.weight_kg) : "corpo"} × ${s.reps_done}`;
}

/** "Feito 20×12, 22,5×10, 22,5×8"; nada marcado = "Nenhuma série marcada". */
export function doneText(done: DoneSet[]): string {
  return done.length ? `Feito ${done.map(setText).join(", ")}` : "Nenhuma série marcada";
}

/** Séries a mais ou a menos que o prescrito, em palavras ("1 série extra", "2 de 3 séries"); null se bateu ou não há prescrito. */
export function setsDiffText(p: PrescribedSets | null, done: DoneSet[]): string | null {
  if (!p?.sets || !done.length) return null;
  if (done.length > p.sets) { const n = done.length - p.sets; return n === 1 ? "1 série extra" : `${n} séries extras`; }
  if (done.length < p.sets) return `${done.length} de ${p.sets} séries`;
  return null;
}

export function sessionTitle(s: HistorySession): string {
  return `${isoDateBRText(s.performed_on)} · ${s.workout_name?.trim() || "Treino"}`;
}
export const durationText = (min: number | null): string | null => (min && min > 0 ? `${min} min${isForgottenSession(min) ? " · esquecida aberta" : ""}` : null);

/** Quantas séries e quantas notas a sessão tem (resumo da linha). */
export function sessionSummary(s: HistorySession): string {
  const sets = s.exercises.reduce((n, e) => n + e.done.length, 0);
  const notes = s.exercises.filter((e) => e.note).length;
  return [sets === 1 ? "1 série" : `${sets} séries`, notes ? (notes === 1 ? "1 nota" : `${notes} notas`) : null, durationText(s.duration_min)].filter(Boolean).join(" · ");
}
