// Adesão por área (Quadro #3428, C04): os números vêm prontos de public.patient_adherence; aqui só o texto. Puro.
export type AdherenceArea = "treino" | "cardio" | "dieta" | "suplementos" | "remedios";
export interface AdherenceAreaRow {
  area: AdherenceArea;
  previsto: number;
  feito: number;
  unidade: string;
  dias_periodo: number;
  dias_com_registro: number;
  /** 0 a 100; null = sem plano ou sem registro (nunca vira 0%). */
  percentual: number | null;
}

export const AREA_LABEL: Record<AdherenceArea, string> = { treino: "Treino", cardio: "Cardio", dieta: "Dieta", suplementos: "Suplementos", remedios: "Remédios" };
export const NOT_RECORDED = "não registrado";

export const adherenceValue = (r: Pick<AdherenceAreaRow, "percentual">): string => (r.percentual == null ? NOT_RECORDED : `${r.percentual}%`);

export function adherenceDetail(r: AdherenceAreaRow): string {
  if (!(r.previsto > 0)) return "sem previsão no plano";
  return `${r.feito} de ${r.previsto} ${r.unidade} · registro em ${r.dias_com_registro} de ${r.dias_periodo} ${r.dias_periodo === 1 ? "dia" : "dias"}`;
}
