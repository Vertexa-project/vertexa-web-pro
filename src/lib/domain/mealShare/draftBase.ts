// De qual versão do plano alimentar o rascunho do PDF saiu (Quadro #3428, D304). Puro.
// A data não serve: exportar um rascunho antigo grava data nova e ele passava por atual, com os gramas de antes e o total de agora.
import { optionTotal, type FoodIndex } from "./calc";
import { matchSavedMeals } from "./savedKcal";
import type { SourceMeal } from "./splitPlan";
import type { ShareBaseMeal, ShareOption, SharePlan } from "./types";

/** Resumo curto e estável de um texto (FNV-1a em dois canais). */
function digest(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ text.charCodeAt(i), 0x5bd1e995);
  }
  return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}-${text.length}`;
}

const byOrder = (meals: SourceMeal[]) => [...meals].sort((x, y) => (x.order_index ?? 0) - (y.order_index ?? 0));

/** Muda quando muda qualquer coisa do plano que vai ao PDF; ids e datas não contam. */
export function sourceKey(meals: SourceMeal[], notes: string | null | undefined): string {
  const clean = (key: string, v: unknown) => (/(^id$|_id$|_at$)/.test(key) && key !== "food_id" ? undefined : v);
  return digest(JSON.stringify([notes?.trim() ?? "", byOrder(meals).map((m) => [m.time, m.name, m.items, m.calories, m.partial_calories ?? null, m.options ?? null, m.notes ?? null, m.kind ?? null, m.structured ?? null])], clean));
}

/** Prende o rascunho recém-montado à versão do plano. */
export function withBase(plan: SharePlan, meals: SourceMeal[], notes: string | null | undefined, foods: FoodIndex): SharePlan {
  const matched = matchSavedMeals(plan.refeicoes, meals);
  const base: ShareBaseMeal[] = [];
  const refeicoes = plan.refeicoes.map((m) => {
    const s = matched.get(m.id);
    if (!s) return m;
    const options = [...m.opcoes].sort((x, y) => x.ordem - y.ordem);
    base.push({ name: s.name, time: s.time, items: s.items, calories: s.calories, partial_calories: s.partial_calories ?? null, options: s.options ?? null, calc: options.map((o) => optionTotal(m, o, foods).macros.kcal) });
    return { ...m, origem: base.length - 1, opcoes: options.map((o, k) => ({ ...o, origem: k })) };
  });
  return { ...plan, refeicoes, base: { chave: sourceKey(meals, notes), refeicoes: base } };
}

/**
 * Rascunho salvo antes de a opção guardar de onde veio (D306): completa ao abrir, antes de qualquer edição, para as calorias seguirem a
 * opção quando ela muda de letra e a refeição quando muda de nome. Pela soma dos alimentos quando só uma opção tem aquele valor
 * (a ordem já pode ter sido trocada no rascunho); senão, pela posição.
 */
export function withOrigins(plan: SharePlan, foods: FoodIndex): SharePlan {
  if (!plan.base || plan.refeicoes.some((m) => m.origem != null)) return plan;
  const saved = plan.base.refeicoes;
  const matched = matchSavedMeals(plan.refeicoes, saved);
  const refeicoes = plan.refeicoes.map((m) => {
    const s = matched.get(m.id);
    if (!s) return m;
    const calc = saved[saved.findIndex((x) => x === s)].calc ?? [];
    const kcal = new Map(m.opcoes.map((o) => [o, optionTotal(m, o, foods).macros.kcal]));
    const same = (a: number, b: number) => Math.abs(a - b) < 0.5;
    const origins = new Map<ShareOption, number>();
    calc.forEach((c, k) => {
      const hits = m.opcoes.filter((o) => same(kcal.get(o)!, c));
      if (hits.length === 1 && calc.filter((x) => same(x, c)).length === 1) origins.set(hits[0], k);
    });
    const free = calc.map((_, k) => k).filter((k) => ![...origins.values()].includes(k));
    for (const o of [...m.opcoes].sort((x, y) => x.ordem - y.ordem)) {
      if (origins.has(o) || !free.length) continue;
      origins.set(o, free.includes(o.ordem) ? free.splice(free.indexOf(o.ordem), 1)[0] : free.shift()!);
    }
    return { ...m, origem: saved.findIndex((x) => x === s), opcoes: m.opcoes.map((o) => (origins.has(o) ? { ...o, origem: origins.get(o) } : o)) };
  });
  return { ...plan, refeicoes };
}

/** Calorias que valem para este rascunho: as do plano de onde ele saiu, nunca as de outra versão. */
export const baseMeals = (plan: SharePlan): SourceMeal[] => plan.base?.refeicoes ?? [];
