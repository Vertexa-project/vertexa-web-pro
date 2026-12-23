// Checagens antes de exportar o PDF (Quadro #3181). São AVISOS: exportar continua possível.
import { calcItem, hasAllValues, type FoodIndex } from "./calc";
import { dayEnergy } from "./savedKcal";
import type { SourceMeal } from "./splitPlan";
import type { ShareItem, SharePlan } from "./types";

export type CheckCode = "kcal_faixa" | "sem_medida" | "rotulo_sem_valores" | "sem_cadastro" | "opcao_vazia" | "sem_refeicoes";

export interface PlanCheck {
  code: CheckCode;
  texto: string;
  /** "dica" não conta como aviso: é só sugestão (ex.: alimento em g/ml já tem quantidade clara). */
  severity?: "aviso" | "dica";
  /** Linhas do grupo (um alimento por linha), para o aviso expansível. */
  details?: string[];
  mealId?: string;
  itemId?: string;
}

function eachItem(plan: SharePlan, fn: (it: ShareItem, mealId: string, mealName: string, where: string) => void): void {
  for (const m of plan.refeicoes) {
    for (const it of m.itens_comuns) fn(it, m.id, m.nome, "Em todas");
    for (const o of m.opcoes) {
      if (!o.incluida) continue;
      for (const it of o.itens) fn(it, m.id, m.nome, `opção ${o.letra}`);
    }
  }
}

export function runChecks(plan: SharePlan, foods: FoodIndex, saved: SourceMeal[] = []): PlanCheck[] {
  const out: PlanCheck[] = [];
  if (plan.refeicoes.length === 0) return [{ code: "sem_refeicoes", texto: "O plano não tem nenhuma refeição." }];

  const { energy, computed: day } = dayEnergy(plan, foods, saved);
  const kcal = Math.round(energy.total ?? day.macros.kcal);
  const counted = energy.total != null || day.counted > 0;
  const { faixa_kcal_min: min, faixa_kcal_max: max } = plan;
  if (counted && min != null && kcal < min) out.push({ code: "kcal_faixa", texto: `O dia soma ${kcal} kcal, abaixo da faixa de ${min} a ${max ?? min} kcal.` });
  else if (counted && max != null && kcal > max) out.push({ code: "kcal_faixa", texto: `O dia soma ${kcal} kcal, acima da faixa de ${min ?? max} a ${max} kcal.` });

  for (const m of plan.refeicoes) {
    for (const o of m.opcoes) if (o.incluida && o.itens.length === 0 && m.itens_comuns.length === 0) out.push({ code: "opcao_vazia", mealId: m.id, texto: `${m.nome}, opção ${o.letra}: sem alimentos.` });
  }

  // "sem medida caseira" vai num aviso só. Em unidades a medida é a própria quantidade ("2 unidades"); em g/ml com quantidade clara a falta é só dica.
  const noHouse: string[] = [];
  const noHouseTip: string[] = [];
  eachItem(plan, (it, mealId, mealName, where) => {
    const label = `${mealName}, ${where}: ${it.nome}`;
    if (!it.medida_caseira.trim() && !(it.unidade === "un" && it.quantidade != null)) (it.quantidade != null && it.quantidade > 0 ? noHouseTip : noHouse).push(label);
    const food = it.alimento_id ? foods.get(it.alimento_id) : undefined;
    if (food && food.source === "rotulo" && !hasAllValues(food)) out.push({ code: "rotulo_sem_valores", mealId, itemId: it.id, texto: `${label} é de rótulo sem valores nutricionais; não entra na soma.` });
    else if (!food) out.push({ code: "sem_cadastro", mealId, itemId: it.id, texto: `${label} não está na base; o PDF mostra só a porção e não soma.` });
    else if (calcItem(it, foods).reason === "sem_conversao") out.push({ code: "sem_cadastro", mealId, itemId: it.id, texto: `${label}: sem peso por unidade; informe em gramas para somar.` });
  });
  const group = (list: string[], severity: "aviso" | "dica", tail: string) => {
    if (list.length) out.push({ code: "sem_medida", severity, texto: `${list.length} ${list.length === 1 ? "alimento sem medida caseira" : "alimentos sem medida caseira"}${tail}`, details: list });
  };
  group(noHouse, "aviso", "");
  group(noHouseTip, "dica", " (já têm quantidade em g/ml; a medida caseira é opcional)");
  return out;
}
