/**
 * RELATÓRIO DE EVOLUÇÃO (VERTEXA) — documento @react-pdf montado sobre a CASCA reutilizável
 * (ReportShell + primitivos). Puramente apresentacional: recebe `EvolutionReportData` já
 * resolvido (dados + fotos em data URI) e desenha 4 seções: KPIs, gráfico de peso vetorial,
 * antropometria/composição e fotos antes/depois. Cada seção degrada com elegância se vazia.
 *
 * Treino/Dieta reaproveitarão ReportShell + SectionTitle + KpiRow + DataTable trocando só o
 * conteúdo das seções (ver PASSO 7C do relatório).
 */
import type { ReactNode } from "react";
import { View } from "@react-pdf/renderer";

import {
  Document,
  ReportShell,
  DataTable,
  DeltaBadge,
  EmptyState,
  Mosaic,
  type IdentityField,
} from "./primitives";
import { MonoLabel, ReviewNote, WhitePanel } from "./blocks";
import { buildWeightFacts, CompositionSection, CurvePanel, FatPanel, PhotosSection, QualityPanel, StepsPanel, VriPanel, WeightHero, WeightTableSection, type PhotoRowData } from "./weightBlocks";
import { SP } from "./theme";
import { fatMethodCheck, periodLabelDays, validateWeighings } from "./dataRules";
import { methodLabel } from "@/lib/domain/anthropometry";
import { computeBmi } from "@/lib/domain/bodyMetrics";
import { formatBmi, formatWeight, professionalTypeLabel } from "@/lib/domain/format";
import type { BodyAssessment, ProfessionalType, WeightPoint } from "@/types/db";
import type { ReportBrand } from "./primitives";

export interface EvolutionReportData {
  patientName: string;
  goal: string | null;
  sex: string | null;
  heightCm: number | null;
  professionalName: string | null;
  professionalType: ProfessionalType | null;
  clinicName: string;
  /** Identidade da clínica (logo/cor) — null = marca Vertexa. */
  brand?: ReportBrand | null;
  periodLabel: string; // ex.: "01/04/2026 – 30/06/2026"
  emittedAt: string; // ex.: "30 de jun. de 2026"
  startWeight: number | null;
  currentWeight: number | null;
  targetWeight: number | null;
  adherence: { score: number | null; level: string | null; streak: number | null; weeklyRate: number | null; coverage: { daysWith: number; days: number } | null; calculatedAt?: string | null } | null;
  weightPoints: WeightPoint[]; // já filtrados ao período
  assessments: BodyAssessment[]; // já filtrados ao período (asc)
  /** Um par antes/depois por posição (frente/lado/costas); `label` null quando as fotos não têm posição. */
  photos: Array<{ label: string | null; beforeUri: string | null; beforeCaption: string; afterUri: string | null; afterCaption: string }> | null;
}

const num = (v: number, digits = 1) => v.toLocaleString("pt-BR", { maximumFractionDigits: digits });
const imcOf = computeBmi; // altura normalizada (metros/cm) — fonte única em bodyMetrics

/** Lê uma medida numérica do jsonb measurements (aceita number ou string numérica). */
function measNum(meas: Record<string, unknown> | null | undefined, key: string): number | null {
  if (!meas) return null;
  const v = meas[key];
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
  return null;
}

// Circunferências exibidas na tabela (chaves do jsonb measurements → rótulo).
const MEAS_ROWS: Array<{ key: string; label: string }> = [
  { key: "cintura", label: "Cintura" },
  { key: "quadril", label: "Quadril" },
  { key: "abdomen", label: "Abdômen" },
  { key: "torax", label: "Tórax" },
  { key: "braco", label: "Braço" },
  { key: "coxa", label: "Coxa" },
  { key: "panturrilha", label: "Panturrilha" },
];

/**
 * Linhas da tabela de antropometria (Parâmetro | Início | Atual | Variação).
 * Peso e IMC saem da SÉRIE UNIFICADA (mesma do gráfico) → tabela coerente com a curva.
 * % Gordura vem das avaliações clínicas (primeira/última medição com valor).
 */
function anthropometryRows(data: EvolutionReportData) {
  const wp = data.weightPoints;
  const a = data.assessments;
  if (wp.length === 0 && a.length === 0) return null;

  // Peso: início = avaliação clínica do período (senão a 1ª validada); atual = último validado; só pesagens VALIDADAS entram na variação.
  const wv = validateWeighings(wp);
  let w0: number | null = wv.start?.weight ?? null;
  let w1: number | null = data.currentWeight ?? wv.current?.weight ?? null;
  let hasTwoW = wv.delta !== null;
  if (wp.length === 0 && a.length > 0) {
    w0 = a[0].weight != null ? Number(a[0].weight) : null;
    w1 = a[a.length - 1].weight != null ? Number(a[a.length - 1].weight) : null;
    hasTwoW = a.length >= 2;
  }

  const dash = null;
  const rows: Array<Record<string, ReactNode>> = [];

  rows.push({
    param: "Peso",
    inicio: w0 != null ? formatWeight(w0) : "",
    atual: w1 != null ? formatWeight(w1) : "",
    variacao: hasTwoW && w0 != null && w1 != null ? <DeltaBadge value={w1 - w0} unit="kg" goodDirection="down" /> : dash,
  });

  // % Gordura — primeira/última avaliação clínica QUE TENHAM valor.
  const bf0 = a.find((x) => x.body_fat_pct != null)?.body_fat_pct ?? null;
  const bfLast = [...a].reverse().find((x) => x.body_fat_pct != null)?.body_fat_pct ?? null;
  const bfBoth = bf0 != null && bfLast != null && bf0 !== bfLast;
  rows.push({
    param: "% Gordura",
    inicio: bf0 != null ? `${num(Number(bf0))}%` : "",
    atual: bfLast != null ? `${num(Number(bfLast))}%` : "",
    variacao: bfBoth ? <DeltaBadge value={Number(bfLast) - Number(bf0)} unit="p.p." goodDirection="down" /> : dash,
  });

  if (data.heightCm) {
    const imc0 = imcOf(w0, data.heightCm);
    const imc1 = imcOf(w1, data.heightCm);
    rows.push({
      param: "IMC",
      inicio: imc0 != null ? formatBmi(imc0) : "",
      atual: imc1 != null ? formatBmi(imc1) : "",
      variacao: hasTwoW && imc0 != null && imc1 != null ? <DeltaBadge value={imc1 - imc0} goodDirection="down" /> : dash,
    });
  }

  // Circunferências (cm) das avaliações clínicas — primeira/última medição COM valor por chave.
  for (const mk of MEAS_ROWS) {
    const firstM = a.find((x) => measNum(x.measurements, mk.key) != null);
    const lastM = [...a].reverse().find((x) => measNum(x.measurements, mk.key) != null);
    if (!firstM || !lastM) continue; // degrada: sem a medida, não cria a linha
    const c0 = measNum(firstM.measurements, mk.key) as number;
    const c1 = measNum(lastM.measurements, mk.key) as number;
    const both = firstM !== lastM && c0 !== c1;
    rows.push({
      param: mk.label,
      inicio: `${num(c0)} cm`,
      atual: `${num(c1)} cm`,
      variacao: both ? <DeltaBadge value={c1 - c0} unit="cm" goodDirection="down" /> : dash,
    });
  }

  return rows;
}

/** "21/09/2026" -> "2026-09-21"; outro formato devolve null. */
export function isoFromBR(s: string | null | undefined): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((s ?? "").trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}
/** "21/09/2026 – 16/12/2026" -> "21/09 – 16/12/2026" (ano só no fim, como no modelo). */
export function shortPeriod(label: string): string {
  return label.replace(/^(\d{2}\/\d{2})\/\d{4}(\D+)/, "$1$2");
}

export function EvolutionReportDoc({ data }: { data: EvolutionReportData }) {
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

  const facts = buildWeightFacts(data.weightPoints, data.targetWeight, data.goal, data.currentWeight);
  const fatCheck = fatMethodCheck(data.assessments);
  const days = periodLabelDays(data.periodLabel);
  const fats = data.assessments.filter((x) => x.body_fat_pct != null);
  const lastFat = fats[fats.length - 1] ?? null;
  const compAssess = [...data.assessments].reverse().find((x) => x.body_fat_pct != null && x.weight != null) ?? null;
  const circ = anthropometryRows(data);
  const circRows = circ ? circ.filter((r) => r.param !== "Peso" && r.param !== "% Gordura" && r.param !== "IMC") : [];
  const hasVri = data.adherence?.score != null;

  const photoRows: PhotoRowData[] = (data.photos ?? [])
    .filter((p) => p.beforeUri || p.afterUri)
    .map((p) => ({ label: p.label, beforeUri: p.beforeUri, beforeCaption: p.beforeCaption, afterUri: p.afterUri, afterCaption: p.afterCaption, beforeDate: isoFromBR(p.beforeCaption), afterDate: isoFromBR(p.afterCaption) }));

  return (
    <Document title={`Relatório de Evolução · ${data.patientName}`} author={data.clinicName} subject="Relatório de Evolução do paciente" creator="VERTEXA">
      <ReportShell
        eyebrow="Relatório de Evolução"
        patientName={data.patientName}
        identity={identity}
        clinicName={data.clinicName}
        emittedAt={data.emittedAt}
        brand={data.brand ?? null}
        heroNode={
          <WeightHero
            facts={facts}
            label={`Relatório de evolução · ${shortPeriod(data.periodLabel)}${days ? ` · ${days} dias` : ""}`}
            title={data.patientName}
            subtitle="Evolução corporal no período: peso validado, composição e registro fotográfico."
          />
        }
      >
        <View style={{ marginTop: SP.lg }}>
          {(() => {
            const cells = [
              hasVri ? <VriPanel key="v" score={data.adherence?.score} level={data.adherence?.level} coverage={data.adherence?.coverage} calculatedAt={data.adherence?.calculatedAt} /> : null,
              lastFat ? <FatPanel key="f" pct={Number(lastFat.body_fat_pct)} method={lastFat.method ? methodLabel(lastFat.method) : null} date={lastFat.assessed_at} count={fats.length} delta={fatCheck.comparable ? { pp: Number(lastFat.body_fat_pct) - Number(fats[0]!.body_fat_pct), since: fats[0]!.assessed_at ?? "" } : null} /> : null,
              facts.quality ? <QualityPanel key="q" facts={facts} /> : null,
            ].filter((c) => c !== null);
            return cells.length > 0 ? <Mosaic cols={cells.length}>{cells}</Mosaic> : null;
          })()}
          {facts.refs.length > 0 ? (
            <View style={{ marginTop: 3 }}>
              <StepsPanel facts={facts} />
            </View>
          ) : null}
          {facts.v.items.length > 0 ? (
            <View style={{ marginTop: 3 }}>
              <CurvePanel facts={facts} periodLabel={data.periodLabel} />
            </View>
          ) : (
            <EmptyState text="Sem registros de peso no período." />
          )}
        </View>

        <View break>
          <WeightTableSection facts={facts} />
          <CompositionSection
            comp={compAssess ? { weight: Number(compAssess.weight), fatPct: Number(compAssess.body_fat_pct), method: compAssess.method ? methodLabel(compAssess.method) : null, date: compAssess.assessed_at, count: fats.length } : null}
            weightLoss={facts.delta}
          />
          {circRows.length > 0 ? (
            <View style={{ marginTop: SP.lg }} wrap={false}>
              <WhitePanel title="Medidas (cm)" right={<MonoLabel>início · atual</MonoLabel>}>
                <DataTable
                  columns={[
                    { key: "param", label: "Medida", flex: 2 },
                    { key: "inicio", label: "Início", flex: 1.4, align: "right" },
                    { key: "atual", label: "Atual", flex: 1.4, align: "right" },
                    { key: "variacao", label: "Variação", flex: 1.6, align: "right" },
                  ]}
                  rows={circRows}
                />
              </WhitePanel>
            </View>
          ) : null}
          <View style={{ marginTop: SP.lg }}>
            <ReviewNote items={[facts.goalStatus.note, fatCheck.note]} />
          </View>
          {facts.v.items.length === 0 && data.assessments.length === 0 ? <EmptyState text="Sem avaliações clínicas registradas no período." /> : null}
        </View>

        <View break>
          <PhotosSection rows={photoRows} />
        </View>
      </ReportShell>
    </Document>
  );
}
