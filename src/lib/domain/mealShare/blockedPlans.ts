// Migração das dietas BLOQUEADAS por importação ambígua (Quadro #3181, item 5). Pura: decide o que mudaria; quem grava é o script.
// Como o bloqueio é marcado (#2114/#2663): planStructureIssues(meals) acusa refeição cujos itens trazem "Opção 2" como se fosse alimento
// (as opções ficaram coladas como texto) ou refeição sem alimentos; com qualquer aviso, "Enviar ao paciente" fica bloqueado.
// Conserto: cada "Opção N" vira uma alternativa de verdade em meals.options (a Opção 1 é a própria refeição), sem inventar calorias nem quantidades.
import { MAX_ALTERNATIVES } from "../mealOptions";
import { planStructureIssues, type EnergyMeal } from "../planEnergy";
import { groupOptionLines } from "./splitPlan";

export interface MigMeal extends EnergyMeal {
  id: string;
  time?: string | null;
  order_index?: number | null;
  items: string[] | null;
  options?: Array<{ items: string[]; calories: number | null }> | null;
}

export interface MealChange {
  mealId: string;
  name: string | null;
  before: { items: string[]; options: Array<{ items: string[]; calories: number | null }> };
  after: { items: string[]; options: Array<{ items: string[]; calories: number | null }> };
}

export type PlanStatus = "ok" | "convertivel" | "revisar";

export interface PlanMigration {
  status: PlanStatus;
  issuesBefore: string[];
  issuesAfter: string[];
  changes: MealChange[];
  /** Refeições com opção colada que NÃO foram convertidas (passam de 5 alternativas) e por quê. */
  skipped: Array<{ mealId: string; name: string | null; reason: string }>;
}

const OPTION_AS_FOOD = /^\s*(?:[-–•*·▪]\s*)?op[cç][aã]o\s*\d+\b/i;

const clean = (items: string[] | null | undefined): string[] => (items ?? []).filter((x) => typeof x === "string" && x.trim() !== "");

export function planMigration(meals: MigMeal[]): PlanMigration {
  const issuesBefore = planStructureIssues(meals);
  const changes: MealChange[] = [];
  const skipped: PlanMigration["skipped"] = [];
  const next: MigMeal[] = meals.map((m) => {
    const items = clean(m.items);
    if (!items.some((x) => OPTION_AS_FOOD.test(x))) return m;
    const groups = groupOptionLines(items);
    const base = groups[0] ?? [];
    const extra = groups.slice(1);
    const existing = (m.options ?? []).filter((o) => clean(o.items).length > 0);
    if (existing.length + extra.length > MAX_ALTERNATIVES) {
      skipped.push({ mealId: m.id, name: m.name, reason: `passaria de ${MAX_ALTERNATIVES} alternativas (${existing.length + extra.length})` });
      return m;
    }
    const options = [...existing, ...extra.map((g) => ({ items: g, calories: null as number | null }))];
    changes.push({ mealId: m.id, name: m.name, before: { items, options: m.options ?? [] }, after: { items: base, options } });
    return { ...m, items: base, options };
  });
  const issuesAfter = planStructureIssues(next);
  const status: PlanStatus = issuesBefore.length === 0 ? "ok" : issuesAfter.length === 0 ? "convertivel" : "revisar";
  return { status, issuesBefore, issuesAfter, changes, skipped };
}
