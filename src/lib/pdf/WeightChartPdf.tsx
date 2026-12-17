/**
 * Gráfico de evolução de peso do PDF: moldura sobre a WeightCurve (charts.tsx) + legenda + nota das pesagens inconsistentes.
 * Só as pesagens validadas (regra do guia, dataRules.validateWeighings) entram no traço na cor da clínica; as inconsistentes aparecem
 * como × cinza fora do traço, listadas abaixo com data, peso e motivo ("× pesagem inconsistente, fora do cálculo"); a avaliação clínica
 * é ponto preto. Recebe pontos JÁ filtrados pelo período. Sem registro nenhum, não desenha nada.
 */
import { View } from "@react-pdf/renderer";

import { Text } from "./pdfText";
import { WeightCurve } from "./charts";
import { fmtDateBR, validateWeighings } from "./dataRules";
import { CONTENT_W, SP, TOKENS } from "./theme";
import { Chip, useBrand } from "./primitives";

export interface WeightChartPoint {
  date: string;
  weight: number | null;
  source?: string | null;
}

const MAX_NOTES = 8;
const kg = (n: number): string => n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function WeightChartPdf({ points, goal = null, width = CONTENT_W - 4, height = 200 }: { points: ReadonlyArray<WeightChartPoint>; goal?: number | null; width?: number; height?: number }) {
  const brand = useBrand();
  const data = points.filter((p) => p.weight != null && Number.isFinite(Number(p.weight)) && p.date).map((p) => ({ date: p.date, weight: Number(p.weight), source: p.source }));
  if (data.length === 0) return null;
  const v = validateWeighings(data);
  const bad = v.inconsistent;
  return (
    <View>
      <View wrap={false}>
        <WeightCurve points={data} goal={goal} width={width} height={height} color={brand.brand} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: SP.md }}>
          <View style={{ marginRight: SP.lg }}>
            <Chip label="Pesagem validada" color={brand.brandInk} tint={brand.brandSoft} dotColor={brand.brand} />
          </View>
          {v.clinical.length > 0 ? (
            <View style={{ marginRight: SP.lg }}>
              <Chip label="Avaliação clínica" color={TOKENS.inverse} tint={TOKENS.panel} dotColor={TOKENS.inverse} />
            </View>
          ) : null}
          {bad.length > 0 ? <Chip label="× pesagem inconsistente, fora do cálculo" color={TOKENS.muted} tint={TOKENS.panel} /> : null}
        </View>
      </View>
      {bad.length > 0 ? (
        <View style={{ marginTop: SP.sm }} wrap={false}>
          {bad.slice(0, MAX_NOTES).map((b) => (
            <Text key={`${b.date}|${b.weight}`} style={{ fontSize: 7.8, color: TOKENS.muted, lineHeight: 1.45 }}>
              {`× ${fmtDateBR(b.date) ?? b.date} · ${kg(b.weight)} kg · ${b.reason ?? "fora da curva"}`}
            </Text>
          ))}
          {bad.length > MAX_NOTES ? <Text style={{ fontSize: 7.8, color: TOKENS.muted }}>{`e mais ${bad.length - MAX_NOTES} pesagens inconsistentes`}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}
