// Energia e estrutura do plano alimentar (Quadro #2114, BUG-02 / IMP-03 da especificação V2). Puro.
// Regra: só a Opção 1 de cada refeição entra no total (as opções 2+ são alternativas exclusivas); refeição sem kcal não vira zero.
import { formatNumber } from "./format";

export interface EnergyMeal {
  name: string | null;
  items: string[] | null;
  calories: number | null;
  options?: unknown;
}

export interface PlanEnergy {
  /** Soma das kcal das refeições que têm valor; null quando nenhuma tem. */
  total: number | null;
  /** Refeições com kcal / refeições do plano. */
  counted: number;
  meals: number;
}

export function planEnergy(meals: EnergyMeal[]): PlanEnergy {
  const withKcal = meals.filter((m) => typeof m.calories === "number" && Number.isFinite(m.calories));
  return {
    total: withKcal.length ? withKcal.reduce((a, m) => a + (m.calories as number), 0) : null,
    counted: withKcal.length,
    meals: meals.length,
  };
}

/** Texto do total: "1.785 kcal/dia", "≈ 1.225 kcal/dia · 3 de 4 refeições com calorias" ou "Calorias não calculadas". */
export function energyLabel(e: PlanEnergy): string {
  if (e.total == null) return "Calorias não calculadas";
  const n = formatNumber(e.total, 0);
  if (e.counted < e.meals) return `≈ ${n} kcal/dia · ${e.counted} de ${e.meals} refeições com calorias`;
  return `${n} kcal/dia`;
}

const OPTION_AS_FOOD = /^\s*op[cç][aã]o\s*\d+\b/i;

/** Problemas de estrutura que deixam o plano ambíguo para o paciente; com algum, o envio fica bloqueado. */
export function planStructureIssues(meals: EnergyMeal[]): string[] {
  const out: string[] = [];
  meals.forEach((m, i) => {
    const name = m.name?.trim() || `Refeição ${i + 1}`;
    const items = (m.items ?? []).filter((x) => typeof x === "string" && x.trim() !== "");
    if (items.length === 0) out.push(`${name}: sem alimentos.`);
    const opt = items.find((x) => OPTION_AS_FOOD.test(x));
    if (opt) {
      const label = opt.trim().match(OPTION_AS_FOOD)?.[0].trim() ?? "Opção";
      out.push(`${name}: "${label}" está como alimento, misturando as opções. Edite o plano e separe as opções.`);
    }
  });
  return out;
}
