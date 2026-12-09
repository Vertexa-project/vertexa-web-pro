// Exercício livre (Quadro #2705): nome digitado no editor de treino, comparação com a biblioteca ("Você quis dizer…?") e vínculo com o item criado
// na biblioteca da clínica. PURO. A chave de nome é a MESMA da função SQL private.exercise_name_key (a prova SQL cobre as duas).
import { normalizeExerciseName } from "@/lib/domain/exerciseLibrary";
import {
  DEFAULTS, muscleKeyOfGroup, newKey, type EditorExercise, type EditorItem, type EditorPlan, type MuscleGroupPt,
} from "@/lib/domain/workoutEditor";
import type { Keyword } from "@/lib/domain/workoutSuggest";
import { detectGroups } from "@/lib/domain/workoutSuggest";

export const FREE_NAME_MAX = 80;

/** Nome como a pessoa digitou, só arrumado: sem espaços nas pontas nem repetidos, primeira letra maiúscula, até 80 caracteres. */
export function cleanTypedName(raw: string): string {
  const s = raw.replace(/\s+/g, " ").trim().slice(0, FREE_NAME_MAX).trim();
  return s ? s.charAt(0).toLocaleUpperCase("pt-BR") + s.slice(1) : "";
}

const ABBREV: Record<string, string> = { c: "com", incl: "inclinado", inclin: "inclinado", dec: "declinado", halter: "halteres", halt: "halteres", hal: "halteres" };
const STOP = new Set(["com", "de", "da", "do", "das", "dos", "no", "na", "nos", "nas", "em", "e", "a", "o", "para"]);
/** Palavras do nome sem acento/caixa/pontuação, abreviações abertas, sem "com/de/no…", sem repetir e em ordem alfabética. */
export function exerciseNameKey(name: string): string {
  const words = normalizeExerciseName(name).replace(/[^a-z0-9]+/g, " ").split(" ").filter(Boolean).map((w) => ABBREV[w] ?? w).filter((w) => !STOP.has(w));
  return [...new Set(words)].sort().join(" ");
}

const LEV_MIN = 0.8;
function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]; prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

/** 0–1: o maior entre a proporção de palavras em comum e a semelhança de letras (pega erro de digitação: "agachamnto"). */
export function nameSimilarity(a: string, b: string): number {
  const ka = exerciseNameKey(a), kb = exerciseNameKey(b);
  if (!ka || !kb) return 0;
  if (ka === kb) return 1;
  const ta = new Set(ka.split(" ")), tb = new Set(kb.split(" "));
  const inter = [...ta].filter((t) => tb.has(t)).length;
  const jac = inter / (ta.size + tb.size - inter);
  const lev = 1 - levenshtein(ka, kb) / Math.max(ka.length, kb.length);
  return Math.max(jac, lev >= LEV_MIN ? lev : 0); // letras só contam quando quase iguais (erro de digitação), senão "elevação lateral" e "frontal" perguntariam sempre
}

export const SIMILAR_MIN = 0.6;

export type FreeMatch = { kind: "exact"; item: EditorItem } | { kind: "similar"; item: EditorItem; score: number } | { kind: "none" };
const literal = (s: string) => normalizeExerciseName(s).replace(/[^a-z0-9]+/g, " ").trim();
/** Compara o digitado com a biblioteca já carregada (local, sem ida ao servidor). Exato = o mesmo texto (sem acento/caixa/pontuação) do nome
 *  ou de um apelido: entra direto. Mesma chave com texto diferente ("Supino incl. halter") ou ≥ 0,6 = parecido: pergunta "Você quis dizer…?". */
export function matchTyped(items: readonly EditorItem[], typed: string): FreeMatch {
  const key = exerciseNameKey(typed);
  if (!key) return { kind: "none" };
  const lit = literal(typed);
  let best: { item: EditorItem; score: number } | null = null;
  for (const it of items) {
    if (literal(it.name) === lit || it.aliases.some((a) => literal(a) === lit)) return { kind: "exact", item: it };
    const score = exerciseNameKey(it.name) === key || it.aliases.some((a) => exerciseNameKey(a) === key) ? 1 : nameSimilarity(typed, it.name);
    if (score >= SIMILAR_MIN && (!best || score > best.score)) best = { item: it, score };
  }
  return best ? { kind: "similar", ...best } : { kind: "none" };
}

/** Grupo pré-selecionado pelas palavras-chave do NOME do exercício (a mesma tabela muscle_keywords): só quando aponta um grupo só. */
export function guessGroup(name: string, keywords: readonly Keyword[]): MuscleGroupPt | null {
  const g = detectGroups(name, keywords);
  return g.length === 1 ? g[0] : null;
}

/** Exercício digitado, com as séries padrão (1 aquec. 12-15 + 3 válidas 8-12, RIR 1-2, 90 s) e "Salvar na biblioteca" marcado. */
export function freeExerciseFromText(raw: string, keywords: readonly Keyword[] = [], key = newKey()): EditorExercise | null {
  const name = cleanTypedName(raw);
  if (!name) return null;
  const group = guessGroup(name, keywords);
  return {
    key, libraryId: null, name, group, equipment: null, muscleKeys: muscleKeyOfGroup(group),
    setPlan: DEFAULTS.sets.map((s) => ({ ...s })), load: "", rir: DEFAULTS.rir, rest: String(DEFAULTS.rest), notes: "", saveToLibrary: true,
  };
}

/** Exercícios do plano que vão para a biblioteca da clínica ao salvar: digitados, ainda sem library_id, com nome e "Salvar na biblioteca" marcado. */
export function pendingLibraryExercises(plan: EditorPlan): EditorExercise[] {
  return plan.workouts.flatMap((w) => w.exercises.filter((e) => !e.block && e.libraryId == null && e.saveToLibrary && cleanTypedName(e.name) !== ""));
}

export interface ClinicExerciseResult { index: number; id: string; name: string; created: boolean }

/** Grava o library_id devolvido pela RPC (na ordem de `pendingLibraryExercises`) e deixa de tratar o exercício como digitado. */
export function applyLibraryIds(plan: EditorPlan, pending: readonly EditorExercise[], results: readonly ClinicExerciseResult[]): EditorPlan {
  const byKey = new Map<string, ClinicExerciseResult>();
  results.forEach((r) => { const e = pending[r.index]; if (e && r.id) byKey.set(e.key, r); });
  return { ...plan, workouts: plan.workouts.map((w) => ({ ...w, exercises: w.exercises.map((e) => { const r = byKey.get(e.key); return r ? { ...e, libraryId: r.id, saveToLibrary: false } : e; }) })) };
}
