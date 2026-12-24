// Calorias salvas no plano ativo aplicadas ao plano compartilhável (Quadro #3428, D268): a soma dos alimentos da tabela é
// parcial quando há alimento sem cadastro, então o total do dia e das refeições é o salvo, com a conta de planEnergy.
import { mealKcal, planEnergy, type PlanEnergy } from "../planEnergy";
import { dayTotal, firstOption, optionTotal, type FoodIndex } from "./calc";
import { normalizeName } from "./normalize";
import { groupOptionLines, type SourceMeal } from "./splitPlan";
import type { ShareMeal, ShareOption, SharePlan } from "./types";

/** Casa cada refeição do compartilhável com a do plano ativo: nome e horário; depois só o nome; depois só o horário. */
export function matchSavedMeals(meals: ShareMeal[], saved: SourceMeal[]): Map<string, SourceMeal> {
  const out = new Map<string, SourceMeal>();
  if (meals.some((m) => m.origem != null)) {
    for (const m of meals) if (m.origem != null && saved[m.origem]) out.set(m.id, saved[m.origem]);
    return out;
  }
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

export interface OptionEnergy {
  kcal: number;
  /** Soma só parte dos alimentos. */
  partial: boolean;
}

/**
 * Calorias da opção para o PDF: as do plano, com o que mudou no rascunho somado ou descontado.
 * Nulo quando o plano não tem número para ela (vale a soma dos alimentos).
 */
export function optionEnergy(m: ShareMeal, o: ShareOption, source: SourceMeal | undefined, foods: FoodIndex): OptionEnergy | null {
  if (!source) return null;
  // rascunho sem a origem gravada: vale a posição
  const origin = m.opcoes.some((x) => x.origem != null) ? o.origem : o.ordem;
  if (origin == null) return null;
  const complete = savedOptionKcal(source, origin);
  const raw = complete ?? (origin === 0 ? mealKcal(source) : null);
  if (raw == null) return null;
  const before = source.calc?.[origin];
  const delta = before == null ? 0 : optionTotal(m, o, foods).macros.kcal - before;
  return { kcal: Math.max(0, raw + (Math.abs(delta) < 0.5 ? 0 : delta)), partial: complete == null };
}

export interface DayEnergy {
  matched: Map<string, SourceMeal>;
  /** Conta da tela sobre a primeira opção mostrada de cada refeição; total null = nenhuma refeição com calorias salvas. */
  energy: PlanEnergy;
  computed: ReturnType<typeof dayTotal>;
}

export function dayEnergy(plan: Pick<SharePlan, "refeicoes">, foods: FoodIndex, saved: SourceMeal[]): DayEnergy {
  const matched = matchSavedMeals(plan.refeicoes, saved);
  const shown = plan.refeicoes.flatMap((m) => {
    const o = firstOption(m);
    return o ? [{ m, o, e: optionEnergy(m, o, matched.get(m.id), foods) }] : [];
  });
  const anySaved = shown.some((x) => x.e);
  const energy = planEnergy(shown.map(({ m, o, e }) => {
    let v = e;
    // opção sem número no plano mas com alimentos calculados: entra no dia pelo mesmo valor que a refeição mostra.
    // A refeição como veio do plano fica de fora, igual ao cartão ("3 de 4 refeições com calorias").
    const untouched = matched.has(m.id) && (o.origem ?? o.ordem) === 0;
    if (!v && anySaved && !untouched) {
      const t = optionTotal(m, o, foods);
      if (t.counted > 0) v = { kcal: t.macros.kcal, partial: t.skipped > 0 };
    }
    return { name: m.nome, items: null, calories: v && !v.partial ? v.kcal : null, partial_calories: v?.partial ? v.kcal : null };
  }));
  return { matched, energy, computed: dayTotal(plan, foods) };
}

/** Macros calculados só acompanham o total salvo quando todos os alimentos têm valor e a soma fica a até 5% dele. */
export const macrosMatch = (computedKcal: number, skipped: number, savedKcal: number): boolean =>
  skipped === 0 && Math.abs(computedKcal - savedKcal) <= savedKcal * 0.05;
