// Energia e estrutura do plano alimentar (Quadro #2114, BUG-02 / IMP-03 da especificação V2). Puro.
// Regra: só a Opção 1 de cada refeição entra no total (as opções 2+ são alternativas exclusivas); refeição sem kcal não vira zero.
import { formatNumber } from "./format";

export interface EnergyMeal {
  name: string | null;
  items: string[] | null;
  calories: number | null;
  /** Soma só dos itens com dado, quando a refeição tem alimento fora da tabela (calories nulo). Achado D301: tela e editor davam totais diferentes. */
  partial_calories?: number | null;
  options?: unknown;
}

export interface PlanEnergy {
  /** Soma das kcal das refeições que têm valor; null quando nenhuma tem. */
  total: number | null;
  /** Refeições com kcal / refeições do plano. */
  counted: number;
  meals: number;
  /** Das contadas, quantas têm alimento sem dado (valor parcial). */
  partial: number;
}

/** kcal da refeição: a gravada ou, sem ela, a soma parcial dos itens conhecidos. */
export const mealKcal = (m: Pick<EnergyMeal, "calories" | "partial_calories">): number | null => m.calories ?? (m.partial_calories ? m.partial_calories : null);

export function planEnergy(meals: EnergyMeal[]): PlanEnergy {
  const withKcal = meals.filter((m) => { const v = mealKcal(m); return typeof v === "number" && Number.isFinite(v); });
  return {
    total: withKcal.length ? withKcal.reduce((a, m) => a + (mealKcal(m) as number), 0) : null,
    counted: withKcal.length,
    meals: meals.length,
    partial: withKcal.filter((m) => m.calories == null).length,
  };
}

export const energyComplete = (e: PlanEnergy): boolean => e.counted === e.meals && e.partial === 0;
/** Ressalva do total: "3 de 4 refeições com calorias", "1 refeição com alimento sem dado"; vazia no total completo. */
export const energyGap = (e: PlanEnergy): string => [
  e.counted < e.meals ? `${e.counted} de ${e.meals} refeições com calorias` : "",
  e.partial > 0 ? `${e.partial} ${e.partial === 1 ? "refeição" : "refeições"} com alimento sem dado` : "",
].filter(Boolean).join(" · ");

/** Texto do total: "1.785 kcal/dia", "≈ 1.225 kcal/dia · 3 de 4 refeições com calorias" ou "Calorias não calculadas". */
export function energyLabel(e: PlanEnergy): string {
  if (e.total == null) return "Calorias não calculadas";
  const n = formatNumber(e.total, 0);
  if (!energyComplete(e)) return `≈ ${n} kcal/dia · ${energyGap(e)}`;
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
