// Treino com texto (Quadro #2660, D262): as regras leem exato e na hora. A IA só entra quando sobra algo que as regras não entenderam,
// e a resposta dela não pode trazer menos exercícios do que as regras já acharam.
import type { DocReadResult, ReadField } from "./types.ts";

/** Linha que sobrou e parece exercício (séries, repetições, tempo, distância ou carga). */
const LOOKS_LIKE_EXERCISE = /\d\s*(?:x|×)\s*\d|\b(?:s[eé]ries?|reps?|repeti[cç][oõ]es|kg|km|min(?:utos?)?|seg(?:undos)?|bpm)\b/i;

const blockOf = (key: string) => key.split(".").slice(0, 2).join(".");
const blocks = (fields: ReadField[]) =>
  new Set(fields.filter((f) => !fields.some((t) => t.key === `${blockOf(f.key)}.tipo` && (t.value === null || t.value === "ignorar"))).map((f) => blockOf(f.key)));

/** Quantos blocos de verdade (musculação, cardio, aquecimento, mobilidade) a leitura traz; linha a conferir não conta. */
export const workoutBlockCount = (r: DocReadResult | null): number => (r ? blocks(r.fields).size : 0);

/** As regras entenderam o documento inteiro? */
export function rulesReadIsComplete(r: DocReadResult): boolean {
  if (r.kind !== "treino" || !r.legible || workoutBlockCount(r) === 0) return false;
  if (r.fields.some((f) => f.key.endsWith(".tipo") && f.value === null)) return false;
  if (r.fields.some((f) => f.key.endsWith(".sets") && f.value === null)) return false;
  return !r.unrecognized.some((l) => LOOKS_LIKE_EXERCISE.test(l));
}

/** IA x regras: fica a que traz mais exercícios; no empate, a IA (entende melhor o texto livre). */
export const betterWorkout = (ai: DocReadResult | null, rules: DocReadResult | null): DocReadResult | null =>
  !ai || !ai.legible ? (workoutBlockCount(rules) > 0 ? rules : ai) : workoutBlockCount(rules) > workoutBlockCount(ai) ? rules : ai;
