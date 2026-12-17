/**
 * Gráfico de evolução de peso do PDF: moldura fina sobre a WeightCurve (charts.tsx). Só as pesagens validadas
 * (regra do guia, dataRules.validateWeighings) entram no traço laranja; as inconsistentes aparecem como × cinza
 * fora do traço e a avaliação clínica como ponto preto. Recebe pontos JÁ filtrados pelo período.
 * Sem registro nenhum, não desenha nada (o bloco some ou o documento mostra o motivo).
 */
import { View } from "@react-pdf/renderer";

import { WeightCurve } from "./charts";
import { CONTENT_W } from "./theme";
import { useBrand } from "./primitives";
import type { WeightPoint } from "@/types/db";

export function WeightChartPdf({ points, goal = null, width = CONTENT_W - 4, height = 200 }: { points: WeightPoint[]; goal?: number | null; width?: number; height?: number }) {
  const brand = useBrand();
  const data = points.filter((p) => p.weight != null && p.date);
  if (data.length === 0) return null;
  return (
    <View wrap={false}>
      <WeightCurve points={data.map((p) => ({ date: p.date, weight: Number(p.weight), source: p.source }))} goal={goal} width={width} height={height} color={brand.brand} />
    </View>
  );
}
