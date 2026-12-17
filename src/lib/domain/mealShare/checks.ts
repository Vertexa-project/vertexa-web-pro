// Checagens antes de exportar o PDF (Quadro #3181). São AVISOS: exportar continua possível.
import { calcItem, dayTotal, hasAllValues, type FoodIndex } from "./calc";
import type { ShareItem, SharePlan } from "./types";

export type CheckCode = "kcal_faixa" | "sem_medida" | "rotulo_sem_valores" | "sem_cadastro" | "opcao_vazia" | "sem_refeicoes";

export interface PlanCheck {
  code: CheckCode;
  texto: string;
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

export function runChecks(plan: SharePlan, foods: FoodIndex): PlanCheck[] {
  const out: PlanCheck[] = [];
  if (plan.refeicoes.length === 0) return [{ code: "sem_refeicoes", texto: "O plano não tem nenhuma refeição." }];

  const day = dayTotal(plan, foods);
  const kcal = Math.round(day.macros.kcal);
  const { faixa_kcal_min: min, faixa_kcal_max: max } = plan;
  if (day.counted > 0 && min != null && kcal < min) out.push({ code: "kcal_faixa", texto: `O dia soma ${kcal} kcal, abaixo da faixa de ${min} a ${max ?? min} kcal.` });
  else if (day.counted > 0 && max != null && kcal > max) out.push({ code: "kcal_faixa", texto: `O dia soma ${kcal} kcal, acima da faixa de ${min ?? max} a ${max} kcal.` });

  for (const m of plan.refeicoes) {
    for (const o of m.opcoes) if (o.incluida && o.itens.length === 0 && m.itens_comuns.length === 0) out.push({ code: "opcao_vazia", mealId: m.id, texto: `${m.nome}, opção ${o.letra}: sem alimentos.` });
  }

  eachItem(plan, (it, mealId, mealName, where) => {
    const label = `${mealName}, ${where}: ${it.nome}`;
    // em unidades a medida é a própria quantidade ("2 unidades"); só falta quando não há medida nem quantidade em unidades
    if (!it.medida_caseira.trim() && !(it.unidade === "un" && it.quantidade != null)) out.push({ code: "sem_medida", mealId, itemId: it.id, texto: `${label} está sem medida caseira.` });
    const food = it.alimento_id ? foods.get(it.alimento_id) : undefined;
    if (food && food.source === "rotulo" && !hasAllValues(food)) out.push({ code: "rotulo_sem_valores", mealId, itemId: it.id, texto: `${label} é de rótulo sem valores nutricionais; não entra na soma.` });
    else if (!food) out.push({ code: "sem_cadastro", mealId, itemId: it.id, texto: `${label} não está na base; o PDF mostra só a porção e não soma.` });
    else if (calcItem(it, foods).reason === "sem_conversao") out.push({ code: "sem_cadastro", mealId, itemId: it.id, texto: `${label}: sem peso por unidade; informe em gramas para somar.` });
  });
  return out;
}
