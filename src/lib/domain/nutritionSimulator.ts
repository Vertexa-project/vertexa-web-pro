// Simulador nutricional (Quadro #2055, Entrega 4). Puro. Os números vêm da RPC patient_nutrition_simulation (conta feita no servidor, uma chamada);
// aqui ficam só os tipos, o texto para leigo e a montagem da seleção (uma opção por refeição). Regra: especificacao-v2.txt, NUT-04 e "Simulador: valores estimados e margem de preparo".
import { formatNumber } from "./format";

export type ItemReason = "sem_quantidade" | "sem_conversao" | "sem_macros";
export type TargetStatus = "dentro" | "abaixo" | "acima" | "sem_meta" | "sem_total";

export interface SimItem {
  id: string; name: string; quantity: number | null; unit: string | null; optional: boolean; counted: boolean; included: boolean; reason: ItemReason | null;
  grams: number | null; grams_per_unit: number | null; kcal_100g: number | null; protein_100g: number | null; carb_100g: number | null; fat_100g: number | null;
  kcal: number | null; protein_g: number | null; carb_g: number | null; fat_g: number | null; source: string | null;
}
export interface SimOption {
  index: number; text_items: string[]; declared_kcal: number | null; items: SimItem[]; counted_items: number; missing_items: number;
  kcal: number | null; protein_g: number | null; carb_g: number | null; fat_g: number | null;
}
export interface SimMeal { meal_id: string; name: string | null; time: string | null; can_skip: boolean; selected: number; range_kcal: { min: number; max: number } | null; options: SimOption[] }
export interface SimTotal {
  counted_items: number; missing_items: number; kcal: number | null; protein_g: number | null; carb_g: number | null; fat_g: number | null;
  kcal_with_margin: number | null; complete: boolean; incomplete_meals: string[];
}
export interface SimVsTarget { status: TargetStatus; kcal_diff_min: number | null; kcal_diff_max: number | null; protein_g_diff: number | null; carb_g_diff: number | null; fat_g_diff: number | null }
export interface NutritionSimulation {
  has_plan: boolean; plan_id?: string; title?: string; notice?: string;
  target?: { kcal: number | null; protein_g: number | null; carb_g: number | null; fat_g: number | null };
  margin?: { kcal: number; source: "simulacao" | "plano" | "padrao" };
  meals?: SimMeal[]; total?: SimTotal; vs_target?: SimVsTarget;
}
export interface SimSelection { options: Record<string, number>; optional: string[] }
export const EMPTY_SELECTION: SimSelection = { options: {}, optional: [] };

export const ESTIMATE_BADGE = "Valores estimados";
export const NO_DATA_TEXT = "Sem informação nutricional";
export const NO_PLAN_TEXT = "Este paciente ainda não tem plano alimentar. Crie o plano para simular o dia.";
export const NOT_INCLUDED = "Não vou incluir";
export const REASON_TEXT: Record<ItemReason, string> = {
  sem_quantidade: "sem quantidade, fora do total",
  sem_conversao: "unidade sem conversão para gramas, fora do total",
  sem_macros: "sem informação nutricional, fora do total",
};
export const MARGIN_SOURCE_TEXT: Record<"simulacao" | "plano" | "padrao", string> = {
  simulacao: "margem desta simulação",
  plano: "margem do plano",
  padrao: "margem padrão de 100 kcal (a nutricionista pode ajustar)",
};

const n0 = (v: number) => formatNumber(v, 0);
const n1 = (v: number) => formatNumber(v, 1);

/** "≈ 854 kcal" (sempre com ≈: é estimativa) ou o texto de dado faltando; nunca "0". */
export const kcalText = (v: number | null | undefined): string => (v == null ? NO_DATA_TEXT : `≈ ${n0(v)} kcal`);
export const gramsText = (v: number | null | undefined): string => (v == null ? "sem informação" : `≈ ${n1(v)} g`);

/** Uma opção: "≈ 412 kcal" ou "Sem informação nutricional" (opção sem alimento calculado) ou "≈ 300 kcal, faltam dados" (parcial). */
export function optionKcalText(o: SimOption): string {
  if (o.counted_items === 0) return NO_DATA_TEXT;
  return o.missing_items > 0 ? `${kcalText(o.kcal)}, com itens fora` : kcalText(o.kcal);
}

/** Faixa entre as alternativas de uma refeição (só opções completas): "entre ≈ 120 e ≈ 412 kcal"; null se não há o que comparar. */
export function rangeText(r: SimMeal["range_kcal"]): string | null {
  if (!r || r.min === r.max) return null;
  return `entre ≈ ${n0(r.min)} e ≈ ${n0(r.max)} kcal`;
}

/** Mensagem sobre a meta, sem tom de cobrança. */
export function targetMessage(sim: NutritionSimulation): string {
  const v = sim.vs_target; const t = sim.target?.kcal; const tot = sim.total;
  if (!v || v.status === "sem_meta") return "O plano ainda não tem meta de calorias. A nutricionista pode definir a meta abaixo.";
  if (v.status === "sem_total" || !tot || tot.kcal == null || tot.kcal_with_margin == null || t == null) return "Faltam valores nutricionais para comparar com a meta.";
  // as diferenças saem dos números JÁ arredondados que a tela mostra, para a conta fechar na vista (855, 955 e meta 1.000: faltam 45 a 145)
  const rLo = Math.round(tot.kcal); const rHi = Math.round(tot.kcal_with_margin); const rT = Math.round(t);
  const lo = n0(rLo); const hi = n0(rHi);
  if (v.status === "dentro") return `A meta de ${n0(t)} kcal está dentro da faixa estimada deste dia (de ${lo} a ${hi} kcal).`;
  if (v.status === "abaixo") return `A faixa estimada deste dia (de ${lo} a ${hi} kcal) fica ${n0(rT - rHi)} a ${n0(rT - rLo)} kcal abaixo da meta de ${n0(t)} kcal.`;
  return `A faixa estimada deste dia (de ${lo} a ${hi} kcal) fica ${n0(rLo - rT)} a ${n0(rHi - rT)} kcal acima da meta de ${n0(t)} kcal.`;
}

/** Diferença de um macro contra a meta: "faltam ≈ 7 g" / "passa ≈ 3 g" / "na meta"; null sem meta. */
export function macroDiffText(diff: number | null | undefined): string | null {
  if (diff == null) return null;
  if (Math.abs(diff) < 0.05) return "na meta";
  return diff < 0 ? `faltam ≈ ${n1(Math.abs(diff))} g` : `passa ≈ ${n1(diff)} g`;
}

/** Aviso do que ficou de fora: "3 alimentos ficaram fora do total por falta de informação (Café da manhã, Almoço)." */
export function missingText(t: SimTotal): string | null {
  if (t.missing_items === 0 && t.incomplete_meals.length === 0) return null;
  const where = t.incomplete_meals.length ? ` Refeições com dado faltando: ${t.incomplete_meals.join(", ")}.` : "";
  const items = t.missing_items === 0 ? "" : `${t.missing_items} ${t.missing_items === 1 ? "alimento ficou fora" : "alimentos ficaram fora"} do total por falta de informação.`;
  return `${items}${where}`.trim();
}

export function withOption(sel: SimSelection, mealId: string, index: number): SimSelection {
  return { ...sel, options: { ...sel.options, [mealId]: index } };
}
export function withOptional(sel: SimSelection, itemId: string, on: boolean): SimSelection {
  const rest = sel.optional.filter((x) => x !== itemId);
  return { ...sel, optional: on ? [...rest, itemId] : rest };
}

/** Número digitado em pt-BR ("1,5", "2.5", " 3 "): "" vira null; texto inválido ou negativo vira NaN (o formulário avisa). */
export function parseDecimal(raw: string): number | null {
  const t = raw.trim().replace(/\s/g, "").replace(",", ".");
  if (t === "") return null;
  if (!/^\d+(\.\d+)?$/.test(t)) return Number.NaN;
  return Number(t);
}

export const UNIT_HINT = "g e kg o sistema converte sozinho. Em outra unidade (colher, fatia, ml), informe quantos gramas tem 1 unidade.";
