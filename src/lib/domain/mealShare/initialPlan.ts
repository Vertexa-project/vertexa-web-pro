// Plano compartilhável inicial a partir do plano alimentar ativo (Quadro #3181). Nada é gravado aqui.
import { splitMeals, type IdFactory, type PendingLink, type SourceMeal, type SplitResult } from "./splitPlan";
import type { Food, SharePlan } from "./types";

export interface InitialContext {
  patientName: string;
  professionalName: string;
  registro: string;
}

export function firstName(full: string): string {
  return full.trim().split(/\s+/)[0] ?? "";
}

export function greetingFor(patientName: string): string {
  const n = firstName(patientName);
  return n ? `Seu plano, ${n} 👋` : "Seu plano 👋";
}

export interface InitialResult {
  plan: SharePlan;
  pending: PendingLink[];
  stats: SplitResult["stats"];
}

export function buildInitialPlan(meals: SourceMeal[], foods: Food[], ctx: InitialContext, newId?: IdFactory): InitialResult {
  const split = splitMeals(meals, foods, newId);
  return {
    plan: {
      versao: 1,
      paciente_nome: ctx.patientName,
      saudacao: greetingFor(ctx.patientName),
      faixa_kcal_min: null,
      faixa_kcal_max: null,
      refeicoes: split.refeicoes,
      orientacoes: [],
      rodape: { profissional_nome: ctx.professionalName, registro: ctx.registro },
    },
    pending: split.pending,
    stats: split.stats,
  };
}
