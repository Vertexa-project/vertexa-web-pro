/**
 * RELATÓRIO DE PONTOS / VRI (VERTEXA) — documento @react-pdf montado sobre a mesma CASCA
 * reutilizável do Relatório de Evolução (ReportShell + primitivos). Foco em PONTUAÇÃO/
 * ENGAJAMENTO (VRI), motivacional, pensado para o paciente LEVAR ao retorno.
 *
 * Puramente apresentacional: recebe `PointsReportData` já resolvido. O VRI é LIDO do último
 * adherence_snapshots (a web NUNCA recalcula — PENDÊNCIA #3). NÃO há métrica de EXECUÇÃO de
 * treino (S-EXEC não existe): só dados REAIS. Cada bloco degrada com elegância se vazio.
 */
import { View, StyleSheet, Svg, Path } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import {
  Document,
  ReportShell,
  SectionTitle,
  KpiRow,
  Chip,
  VriBadge,
  DeltaBadge,
  useBrand,
  EmptyState,
  type Kpi,
  type IdentityField,
  type ReportBrand,
} from "./primitives";
import { WeightChartPdf } from "./WeightChartPdf";
import { NEUTRAL, SP, RADIUS, FONT, TOKENS } from "./theme";
import { cleanGenerated, validateWeighings, vriDisplay } from "./dataRules";
import { formatWeight, formatPercent, professionalTypeLabel } from "@/lib/domain/format";
import { streakLabel } from "@/lib/domain/plural";
import type { ProfessionalType, WeightPoint } from "@/types/db";

export interface PointsReportData {
  patientName: string;
  goal: string | null;
  professionalName: string | null;
  professionalType: ProfessionalType | null;
  clinicName: string;
  periodLabel: string; // ex.: "01/04/2026 – 30/06/2026"
  emittedAt: string; // ex.: "02 de jul. de 2026"
  // VRI LIDO do snapshot (nunca recalculado). null = sem pontuação registrada ainda.
  vri: {
    score: number | null;
    level: string | null;
    status: string | null;
    streak: number | null;
    weeklyRate: number | null;
    /** Dias com registro no período (a cobertura real do VRI). null = não apurada. */
    coverage: { daysWith: number; days: number } | null;
  } | null;
  /** Identidade da clínica (logo e cor); null = marca Vertexa. */
  brand?: ReportBrand | null;
  positiveFactors: string[];
  riskFactors: string[];
  startWeight: number | null;
  currentWeight: number | null;
  targetWeight: number | null;
  weightPoints: WeightPoint[]; // já filtrados ao período
  motivationalMessage: string; // copy derivada do nível (não é métrica inventada)
}

const STATUS_LABEL: Record<string, string> = {
  novo: "Novo",
  em_acompanhamento: "Em acompanhamento",
  atencao: "Em atenção",
  em_risco: "Em risco",
  inativo: "Inativo",
};

const h = StyleSheet.create({
  hero: {
    flexDirection: "row",
    borderWidth: 1,
    borderColor: NEUTRAL.hair,
    borderRadius: RADIUS.md,
    backgroundColor: NEUTRAL.surface,
    overflow: "hidden",
  },
  heroAccent: { width: 4, backgroundColor: TOKENS.inverse },
  heroMain: { flex: 1, flexDirection: "row", alignItems: "center", paddingVertical: SP.xl, paddingHorizontal: SP.xxl },
  heroScoreCol: { flex: 1.3 },
  heroLabel: { fontSize: 8, letterSpacing: 0.8, textTransform: "uppercase", color: NEUTRAL.inkSoft, marginBottom: SP.sm },
  heroScoreRow: { flexDirection: "row", alignItems: "flex-end" },
  heroScore: { fontFamily: FONT.display, fontWeight: 300, fontSize: 46, lineHeight: 1 },
  heroScoreMax: { fontSize: 12, color: NEUTRAL.inkFaint, marginLeft: 4, marginBottom: 6 },
  heroBadgeRow: { flexDirection: "row", alignItems: "center", marginTop: SP.md },
  heroStatus: { fontSize: 9, color: NEUTRAL.inkSoft, marginLeft: SP.md },
  heroStats: { flex: 1, borderLeftWidth: 1, borderLeftColor: NEUTRAL.hair, paddingLeft: SP.xxl, marginLeft: SP.lg },
  heroStat: { marginBottom: SP.lg },
  heroStatValue: { fontFamily: FONT.display, fontWeight: 300, fontSize: 18, color: NEUTRAL.ink },
  heroStatLabel: { fontSize: 8, letterSpacing: 0.6, textTransform: "uppercase", color: NEUTRAL.inkSoft, marginTop: 1 },

  factorsWrap: { flexDirection: "row", flexWrap: "wrap" },
  factorChip: { marginRight: SP.sm, marginBottom: SP.sm },

  weightDeltaRow: { flexDirection: "row", alignItems: "center", marginTop: SP.md },
  weightDeltaLabel: { fontSize: 8.5, color: NEUTRAL.inkSoft, marginRight: SP.sm },

  callout: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: RADIUS.lg,
    backgroundColor: TOKENS.brandSoft,
    paddingVertical: SP.lg,
    paddingHorizontal: SP.xl,
  },
  calloutText: { fontSize: 10, color: NEUTRAL.ink, lineHeight: 1.5, flex: 1, marginLeft: SP.lg },
});

/** Estrela/spark autoral (não copia ícones de terceiros) para o recado motivacional. */
function SparkIcon({ color }: { color: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24">
      <Path d="M12 2 L14 9 L21 12 L14 15 L12 22 L10 15 L3 12 L10 9 Z" fill={color} />
    </Svg>
  );
}

/** Chip de ponto forte, na cor da clínica. */
function BrandChip({ label }: { label: string }) {
  const brand = useBrand();
  return <Chip label={label} color={brand.brandInk} tint={brand.brandSoft} dotColor={brand.brand} />;
}

/** Recado da equipe, na cor da clínica. */
function Callout({ text }: { text: string }) {
  const brand = useBrand();
  return (
    <View style={[h.callout, { backgroundColor: brand.brandSoft }]}>
      <SparkIcon color={brand.brand} />
      <Text style={h.calloutText}>{text}</Text>
    </View>
  );
}

function VriHero({ vri }: { vri: PointsReportData["vri"] }) {
  const score = vri?.score ?? null;
  const level = vri?.level ?? null;
  const brand = useBrand();
  // Cobertura real (dias com registro no período): abaixo de 30% sem nível, de 30% a 50% com "indicativo"; sempre o texto dos dias.
  const d = vriDisplay(score, level, vri?.coverage);
  const statusLabel = vri?.status ? (STATUS_LABEL[vri.status] ?? null) : null;

  return (
    <View style={h.hero}>
      <View style={h.heroAccent} />
      <View style={h.heroMain}>
        <View style={h.heroScoreCol}>
          <Text style={h.heroLabel}>Índice VERTEXA de Retenção (VRI)</Text>
          <View style={h.heroScoreRow}>
            <Text style={[h.heroScore, { color: d.tone === "brand" ? brand.brandInk : NEUTRAL.ink }]}>{d.scoreText ?? ""}</Text>
            {d.scoreText ? <Text style={h.heroScoreMax}>/100</Text> : null}
          </View>
          <View style={h.heroBadgeRow}>
            <VriBadge level={level} coverage={vri?.coverage} />
            {statusLabel ? <Text style={h.heroStatus}>{statusLabel}</Text> : null}
          </View>
        </View>
        <View style={h.heroStats}>
          <View style={h.heroStat}>
            <Text style={h.heroStatValue}>{streakLabel(vri?.streak)}</Text>
            <Text style={h.heroStatLabel}>Sequência ativa</Text>
          </View>
          <View>
            <Text style={h.heroStatValue}>{formatPercent(vri?.weeklyRate)}</Text>
            <Text style={h.heroStatLabel}>Adesão semanal</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

export function PointsReportDoc({ data }: { data: PointsReportData }) {
  const professionalLabel = data.professionalName
    ? data.professionalType
      ? `${data.professionalName} · ${professionalTypeLabel(data.professionalType)}`
      : data.professionalName
    : "";

  const identity: IdentityField[] = [
    { label: "Profissional", value: professionalLabel },
    { label: "Clínica", value: data.clinicName },
    { label: "Período", value: data.periodLabel },
    { label: "Objetivo", value: data.goal ?? "" },
  ];

  // Peso pela regra do guia: início = avaliação clínica (senão 1ª validada), atual = último validado; inconsistentes ficam fora.
  const wv = validateWeighings(data.weightPoints);
  const start = wv.start?.weight ?? data.startWeight;
  const current = wv.current?.weight ?? data.currentWeight;
  const weightKpis: Kpi[] = [
    { label: "Peso inicial", value: formatWeight(start) },
    { label: "Peso atual", value: formatWeight(current) },
    { label: "Meta", value: formatWeight(data.targetWeight) },
  ];
  const weightDelta = wv.delta !== null ? wv.delta : start != null && current != null && wv.items.length === 0 ? current - start : null;
  const hasWeightDelta = weightDelta !== null && Number.isFinite(weightDelta);

  const hasPositives = data.positiveFactors.length > 0;
  const hasRisks = data.riskFactors.length > 0;

  return (
    <Document
      title={`Relatório de Pontos · ${data.patientName}`}
      author={data.clinicName}
      subject="Relatório de Pontos / VRI do paciente"
      creator="VERTEXA"
    >
      <ReportShell
        eyebrow="Relatório de Pontos"
        patientName={data.patientName}
        identity={identity}
        clinicName={data.clinicName}
        emittedAt={data.emittedAt}
        footerLabel="Relatório de Pontos"
        brand={data.brand ?? null}
      >
        <SectionTitle title="Sua pontuação de engajamento" hint="quanto maior, melhor" />
        <VriHero vri={data.vri} />

        <SectionTitle title="Seus pontos fortes" hint={hasPositives ? "o que está indo bem" : undefined} />
        {hasPositives ? (
          <View style={h.factorsWrap}>
            {data.positiveFactors.map((f, i) => (
              <View key={i} style={h.factorChip}>
                <BrandChip label={f} />
              </View>
            ))}
          </View>
        ) : (
          <EmptyState text="Registre treinos, peso e hábitos no app para desbloquear seus primeiros pontos fortes." />
        )}

        <SectionTitle title="Onde podemos evoluir juntos" />
        {hasRisks ? (
          <View style={h.factorsWrap}>
            {data.riskFactors.map((f, i) => (
              <View key={i} style={h.factorChip}>
                <Chip label={f} color={TOKENS.inverse} tint={TOKENS.panel} dotColor={TOKENS.inverse} />
              </View>
            ))}
          </View>
        ) : (
          <EmptyState text="Nenhum ponto de atenção no momento. Continue assim, você está no caminho certo!" />
        )}

        <SectionTitle title="Resumo de peso" hint="início · atual · meta" />
        <KpiRow items={weightKpis} />
        {hasWeightDelta ? (
          <View style={h.weightDeltaRow}>
            <Text style={h.weightDeltaLabel}>Variação no período:</Text>
            {/* goodDirection neutro: o objetivo varia (perda x ganho) — não julgamos a cor. */}
            <DeltaBadge value={weightDelta as number} unit="kg" goodDirection="neutral" />
          </View>
        ) : null}
        <View style={{ marginTop: SP.lg }}>
          <WeightChartPdf points={data.weightPoints} goal={data.targetWeight} />
        </View>

        <SectionTitle title="Recado da sua equipe" />
        <Callout text={cleanGenerated(data.motivationalMessage)} />
      </ReportShell>
    </Document>
  );
}
