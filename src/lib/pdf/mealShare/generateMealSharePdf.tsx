// Gera (no navegador) o PDF do plano alimentar compartilhável com a marca da clínica (Quadro #3181).
import { pdf } from "@react-pdf/renderer";

import { buildView } from "@/lib/domain/mealShare/view";
import type { SourceMeal } from "@/lib/domain/mealShare/splitPlan";
import type { Food, SharePlan } from "@/lib/domain/mealShare/types";
import { loadContext } from "../generatePlanPdf";
import { MealSharePdf } from "./MealSharePdf";
import { registerMealShareAssets, WORDMARK_SRC } from "./registerAssets";

export interface MealSharePdfInput {
  plan: SharePlan;
  foods: Food[];
  patientName: string;
  professionalName: string | null;
  /** Refeições do plano ativo: as calorias salvas valem para os totais. */
  savedMeals?: SourceMeal[];
}

export async function buildMealSharePdf(i: MealSharePdfInput): Promise<Blob> {
  const ctx = await loadContext({ patientName: i.patientName, professionalName: i.professionalName });
  registerMealShareAssets();
  const view = buildView(i.plan, new Map(i.foods.map((f) => [f.id, f])), i.savedMeals);
  return pdf(<MealSharePdf view={view} clinicName={ctx.clinicName} logoUri={ctx.brand.logoUri} color={ctx.brand.color} wordmarkSrc={WORDMARK_SRC} />).toBlob();
}
