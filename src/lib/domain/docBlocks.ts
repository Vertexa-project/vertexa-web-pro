// Conferir por bloco (Quadro #2680) — regras PURAS da conferência do plano alimentar: cada refeição é um bloco (com as opções dela).
// "Conferir bloco" confirma de uma vez só os itens SEM alerta; item com alerta (quantidade não encontrada, texto cortado, valor recusado,
// incerto ainda não conferido) fica de fora e é resolvido um a um. O bloco só fica verde quando todos os itens estão conferidos.
import { validateValue } from "../../../supabase/functions/_shared/docread/validate";
import type { ConferenceState, DocReadResult, ReadField } from "./docImport";
import { foodPending } from "./docFoodLinks";

export interface BlockCheck { by: string; at: string }

const ITEM_KEY = /^m\d+(?:o\d+)?\.i\d+$/;
const MEAL_OF = /^(m\d+)/;

export const mealOfKey = (key: string): string | null => MEAL_OF.exec(key)?.[1] ?? null;
export const isItemKey = (key: string) => ITEM_KEY.test(key);

/** Refeições do plano (blocos), na ordem do documento. */
export function mealBlocks(result: DocReadResult): { id: string; title: string }[] {
  return result.groups.filter((g) => !g.parent).map((g) => ({ id: g.id, title: g.title }));
}

/** O que conta para o bloco: os alimentos (todas as opções) e qualquer outro campo da refeição que esteja incerto (horário, kcal). */
export function blockFields(result: DocReadResult, mealId: string): ReadField[] {
  const gids = new Set(result.groups.filter((g) => g.id === mealId || g.parent === mealId).map((g) => g.id));
  return result.fields.filter((f) => f.group != null && gids.has(f.group) && (isItemKey(f.key) || f.uncertain));
}

/** Alerta = o profissional ainda precisa olhar este campo: incerto sem conferir, vazio (alimento) ou valor recusado pelas regras. */
export function hasAlert(f: ReadField, st: ConferenceState, today: string): boolean {
  const v = (st.values[f.key] ?? "").trim();
  if (f.uncertain && !st.checked[f.key]) return true;
  if (isItemKey(f.key) && v === "") return true;
  if (foodPending(st, f.key)) return true;
  return validateValue("dieta", f.key, st.values[f.key], f.required, today) != null;
}

/** Conferido = sem alerta e (incerto que o profissional confirmou, ou certo que entrou num "Conferir bloco"). */
export function isConferred(f: ReadField, st: ConferenceState, today: string): boolean {
  if (hasAlert(f, st, today)) return false;
  return f.uncertain ? Boolean(st.checked[f.key]) : Boolean(st.reviewed?.[f.key]);
}

export interface BlockStats {
  id: string;
  title: string;
  total: number;
  done: number;
  /** Itens com alerta (ficam abertos, um a um). */
  alerts: number;
  /** Todos conferidos E o botão foi usado: bloco verde, recolhido. */
  checked: boolean;
  log: BlockCheck | null;
}

export function blockStats(result: DocReadResult, st: ConferenceState, mealId: string, today: string): BlockStats {
  const fs = blockFields(result, mealId);
  const done = fs.filter((f) => isConferred(f, st, today)).length;
  const alerts = fs.filter((f) => hasAlert(f, st, today)).length;
  const log = st.blocks?.[mealId] ?? null;
  const title = result.groups.find((g) => g.id === mealId)?.title ?? mealId;
  return { id: mealId, title, total: fs.length, done, alerts, checked: Boolean(log) && fs.length > 0 && done === fs.length, log };
}

/** "Conferir bloco": marca como conferidos os itens sem alerta e registra quem e quando. Item com alerta não entra. */
export function checkBlock(result: DocReadResult, st: ConferenceState, mealId: string, by: string, at: string, today: string): ConferenceState {
  const reviewed = { ...(st.reviewed ?? {}) };
  for (const f of blockFields(result, mealId)) if (!f.uncertain && !hasAlert(f, st, today)) reviewed[f.key] = true;
  return { ...st, reviewed, blocks: { ...(st.blocks ?? {}), [mealId]: { by, at } } };
}

/** "Desfazer": o bloco volta a ficar aberto; o que o profissional confirmou item a item continua confirmado. */
export function undoBlock(result: DocReadResult, st: ConferenceState, mealId: string): ConferenceState {
  const reviewed = { ...(st.reviewed ?? {}) };
  for (const f of blockFields(result, mealId)) delete reviewed[f.key];
  const blocks = { ...(st.blocks ?? {}) };
  delete blocks[mealId];
  return { ...st, reviewed, blocks };
}

/** Editar um item que o "Conferir bloco" já tinha conferido reabre o bloco: o valor novo precisa de conferência. (Digitar num item em alerta não desfaz nada.) */
export function reopenOnEdit(st: ConferenceState, key: string): ConferenceState {
  const meal = mealOfKey(key);
  if (!meal || !st.reviewed?.[key]) return st;
  const reviewed = { ...(st.reviewed ?? {}) };
  delete reviewed[key];
  const blocks = { ...(st.blocks ?? {}) };
  delete blocks[meal];
  return { ...st, reviewed, blocks };
}

/** Blocos que ainda impedem o "Salvar plano". */
export function pendingBlocks(result: DocReadResult, st: ConferenceState, today: string): string[] {
  return mealBlocks(result).filter((m) => !blockStats(result, st, m.id, today).checked).map((m) => m.id);
}

/** Log para o servidor (sem valores lidos): nome do bloco, horário e contagem. O autor é o usuário do JWT, gravado pela função. */
export function blocksLog(result: DocReadResult, st: ConferenceState, today: string): { block: string; at: string; checked: number; total: number }[] {
  return mealBlocks(result).flatMap((m) => {
    const s = blockStats(result, st, m.id, today);
    return s.checked && s.log ? [{ block: m.title, at: s.log.at, checked: s.done, total: s.total }] : [];
  });
}

export const clockTime = (iso: string): string => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
