// Calorias salvas no plano ativo aplicadas ao plano compartilhável (Quadro #3428, D268): a soma dos alimentos da tabela é
// parcial quando há alimento sem cadastro, então o total do dia e das refeições é o salvo, com a conta de planEnergy.
import { planEnergy, type PlanEnergy } from "../planEnergy";
import { dayTotal, firstOption, optionTotal, type FoodIndex } from "./calc";
import { normalizeName } from "./normalize";
import { groupOptionLines, type SourceMeal } from "./splitPlan";
import type { ShareMeal, ShareOption, SharePlan } from "./types";

/** Casa cada refeição do compartilhável com a do plano ativo: nome e horário; depois só o nome; depois só o horário. */
export function matchSavedMeals(meals: ShareMeal[], saved: SourceMeal[]): Map<string, SourceMeal> {
  const out = new Map<string, SourceMeal>();
  const free = new Set(saved);
  const name = (s: SourceMeal) => normalizeName(s.name ?? "");
  const time = (s: SourceMeal) => (s.time ?? "").trim().slice(0, 5);
  const passes: Array<(m: ShareMeal, s: SourceMeal) => boolean> = [
    (m, s) => name(s) === normalizeName(m.nome) && time(s) === m.horario,
    (m, s) => name(s) === normalizeName(m.nome),
    (m, s) => Boolean(m.horario) && time(s) === m.horario,
  ];
  for (const same of passes)
    for (const m of meals) {
      if (out.has(m.id)) continue;
      const hit = [...free].find((s) => same(m, s));
      if (hit) {
        out.set(m.id, hit);
        free.delete(hit);
      }
    }
  return out;
}

/** Calorias salvas da opção na posição `ordem`: a primeira é a da refeição; as alternativas vêm depois dos blocos do texto. */
export function savedOptionKcal(source: SourceMeal | undefined, ordem: number): number | null {
  if (!source) return null;
  if (ordem === 0) return source.calories;
  const fromText = Math.max(1, groupOptionLines((source.items ?? []).filter((x) => x.trim() !== "")).length);
  return source.options?.[ordem - fromText]?.calories ?? null;
}

/** Quanto a opção mudou no rascunho desde a montagem; zero sem registro ou sem mudança. */
export function draftDelta(m: ShareMeal, option: ShareOption, foods: FoodIndex, source: SourceMeal | undefined, ordem = option.ordem): number {
  const before = source?.calc?.[ordem];
  if (before == null) return 0;
  const d = optionTotal(m, option, foods).macros.kcal - before;
  return Math.abs(d) < 0.5 ? 0 : d;
}

/** Calorias da refeição com o que foi mudado no rascunho. */
function adjusted(m: ShareMeal, source: SourceMeal, foods: FoodIndex): SourceMeal {
  const a = firstOption(m);
  const d = a ? draftDelta(m, a, foods, source, 0) : 0;
  if (!d) return source;
  const add = (v: number | null | undefined) => (v == null ? v : Math.max(0, v + d));
  return { ...source, calories: add(source.calories) ?? null, partial_calories: add(source.partial_calories) };
}

export interface DayEnergy {
  matched: Map<string, SourceMeal>;
  /** Conta da tela sobre as refeições mostradas; total null = nenhuma refeição com calorias salvas. */
  energy: PlanEnergy;
  computed: ReturnType<typeof dayTotal>;
}

export function dayEnergy(plan: Pick<SharePlan, "refeicoes">, foods: FoodIndex, saved: SourceMeal[]): DayEnergy {
  const matched = matchSavedMeals(plan.refeicoes, saved);
  for (const m of plan.refeicoes) {
    const s = matched.get(m.id);
    if (s) matched.set(m.id, adjusted(m, s, foods));
  }
  const shown = plan.refeicoes.filter((m) => firstOption(m));
  const energy = planEnergy(shown.map((m) => ({ name: m.nome, items: null, calories: matched.get(m.id)?.calories ?? null, partial_calories: matched.get(m.id)?.partial_calories })));
  return { matched, energy, computed: dayTotal(plan, foods) };
}

/** Macros calculados só acompanham o total salvo quando todos os alimentos têm valor e a soma fica a até 5% dele. */
export const macrosMatch = (computedKcal: number, skipped: number, savedKcal: number): boolean =>
  skipped === 0 && Math.abs(computedKcal - savedKcal) <= savedKcal * 0.05;
