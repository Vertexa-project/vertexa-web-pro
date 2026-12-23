/**
 * RELATÓRIO DE PONTOS / VRI (VERTEXA) — documento @react-pdf montado sobre a mesma CASCA
 * reutilizável do Relatório de Evolução (ReportShell + primitivos). Foco em PONTUAÇÃO/
 * ENGAJAMENTO (VRI), motivacional, pensado para o paciente LEVAR ao retorno.
 *
 * Puramente apresentacional: recebe `PointsReportData` já resolvido. O VRI é LIDO do último
 * adherence_snapshots (a web NUNCA recalcula — PENDÊNCIA #3). NÃO há métrica de EXECUÇÃO de
 * treino (S-EXEC não existe): só dados REAIS. Cada bloco degrada com elegância se vazio.
 */
import type { ReactNode } from "react";
import { View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import { BigNumber, Chip, Document, Mosaic, Panel, Pill, ReportShell, Ring, Section, WeightCurve, useBrand, type IdentityField, type ReportBrand } from "./primitives";
import { ArrowDot, CheckDot, Hero, Meter, MonoLabel, ReviewNote, WhitePanel } from "./blocks";
import { buildWeightFacts } from "./weightBlocks";
import { fmtDateBR, cleanGenerated, fmtCompact, fmtDelta, initialsOf, periodLabelDays, present, vriDateText, vriDisplay, vriIncoherenceNote } from "./dataRules";
import { professionalTypeLabel } from "@/lib/domain/format";
import { CONTENT_W, FONT, RADIUS, SP, TOKENS } from "./theme";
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
    calculatedAt?: string | null;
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

/** Primeiro nome para a saudação do herói. */
const firstName = (full: string): string => full.trim().split(/\s+/)[0] ?? full;

/** Frase do herói pelo nível do VRI (com a cobertura: abaixo de 30% o nível some e o índice é só indicativo). */
export function pointsHeadline(name: string, d: ReturnType<typeof vriDisplay>): string {
  const n = firstName(name);
  const lv = (d.levelLabel ?? "").toLowerCase();
  if (lv === "alta") return `${n}, seu VRI está alto.`;
  if (lv === "moderada") return `${n}, seu VRI está moderado.`;
  if (lv === "baixa" || lv === "risco" || lv === "inativo") return `${n}, vamos retomar o seu ritmo.`;
  if (d.scoreText) return `${n}, seu índice ainda é indicativo.`;
  return `${n}, este é o seu relatório de pontos.`;
}

function ItemList({ items, icon, sub }: { items: string[]; icon: ReactNode; sub?: boolean }) {
  return (
    <View>
      {items.map((f, i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "flex-start", marginTop: i === 0 ? 0 : 7 }}>
          <View style={{ marginRight: 7, marginTop: 1 }}>{icon}</View>
          <Text style={{ flex: 1, fontSize: 8.8, fontWeight: 500, lineHeight: 1.35 }}>{f}</Text>
        </View>
      ))}
      {sub ? null : null}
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

  const facts = buildWeightFacts(data.weightPoints, data.targetWeight, data.goal);
  const start = facts.start ?? data.startWeight;
  const current = data.currentWeight ?? facts.current;
  const d = vriDisplay(data.vri?.score, data.vri?.level, data.vri?.coverage);
  const days = periodLabelDays(data.periodLabel);
  const statusLabel = data.vri?.status ? (STATUS_LABEL[data.vri.status] ?? null) : null;
  const hasPositives = data.positiveFactors.length > 0;
  const hasRisks = data.riskFactors.length > 0;
  const g = facts.goalStatus;
  const way = g.state !== "conferir" && g.state !== "sem_meta" && start != null && current != null && data.targetWeight != null && Math.abs(start - data.targetWeight) > 0.05 ? Math.max(0, Math.min(100, Math.round((((start - current) * Math.sign(start - data.targetWeight)) / Math.abs(start - data.targetWeight)) * 100))) : null;
  const incoherence = vriIncoherenceNote(data.vri?.score, data.vri?.weeklyRate, data.vri?.coverage);
  const weightDelta = facts.delta;
  // o início é o primeiro peso do período do relatório, não o do acompanhamento inteiro (telas e app)
  const sinceLabel = facts.v.start ? `No período, desde ${fmtDateBR(facts.v.start.date)}:` : "Início";

  return (
    <Document title={`Relatório de Pontos · ${data.patientName}`} author={data.clinicName} subject="Relatório de Pontos / VRI do paciente" creator="VERTEXA">
      <ReportShell
        eyebrow="Relatório de Pontos"
        patientName={data.patientName}
        identity={identity}
        clinicName={data.clinicName}
        emittedAt={data.emittedAt}
        footerLabel="Relatório de Pontos"
        brand={data.brand ?? null}
        heroNode={
          <Hero
            variant="black"
            chip="Índice Vertexa de Retenção"
            title={pointsHeadline(data.patientName, d)}
            subtitle={`Quanto mais você registra, mais precisa fica a sua evolução. Esse é o retrato do seu engajamento${days ? ` nos últimos ${days} dias` : " no período"}.`}
            extras={
              <View style={{ flexDirection: "row" }}>
                {statusLabel ? <Pill label={statusLabel} tone="brand" /> : null}
                <View style={{ width: statusLabel ? 4 : 0 }} />
                <Pill label={data.periodLabel} tone="black" />
              </View>
            }
            side={
              d.scoreText ? (
                <View style={{ alignItems: "center" }}>
                  <View style={{ width: 118, height: 118, alignItems: "center", justifyContent: "center" }}>
                    <View style={{ position: "absolute", top: 0, left: 0 }}>
                      <PointsRing value={Number(d.scoreText)} />
                    </View>
                    <Text style={{ fontFamily: FONT.body, fontWeight: 300, fontSize: 40, lineHeight: 1.05, color: TOKENS.white }}>{d.scoreText}</Text>
                    <Text style={{ fontFamily: FONT.mono, fontSize: 6.4, lineHeight: 1.3, color: TOKENS.white, letterSpacing: 0.5 }}>{`/ 100${d.levelLabel ? ` · ${d.levelLabel}` : ""}`}</Text>
                  </View>
                  {vriDateText(data.vri?.calculatedAt) ? <Text style={{ fontFamily: FONT.mono, fontSize: 6.4, lineHeight: 1.3, color: TOKENS.white, marginTop: 4, textAlign: "center" }}>{vriDateText(data.vri?.calculatedAt)}</Text> : null}
                  {d.tag || d.coverageText ? (
                    <Text style={{ fontFamily: FONT.mono, fontSize: 6.4, lineHeight: 1.3, color: TOKENS.white, marginTop: 4, textAlign: "center" }}>{[d.tag ? d.tag.toUpperCase() : null, d.coverageText].filter(Boolean).join(" · ")}</Text>
                  ) : null}
                </View>
              ) : null
            }
          />
        }
      >
        <View style={{ marginTop: SP.lg }}>
          <Mosaic cols={3}>
            {data.vri?.weeklyRate != null ? (
              <Panel tone="gray" title="Treino na semana">
                <View style={{ marginTop: SP.sm }}>
                  <BigNumber value={String(Math.round(data.vri.weeklyRate))} unit="%" size={28} />
                </View>
                <View style={{ marginTop: SP.sm }}>
                  <Meter pct={data.vri.weeklyRate} />
                </View>
              </Panel>
            ) : null}
            {data.vri?.streak != null ? (
              <Panel tone="gray" title="Sequência ativa">
                <View style={{ marginTop: SP.sm }}>
                  <BigNumber value={String(data.vri.streak)} unit={data.vri.streak === 1 ? "dia" : "dias"} size={28} />
                </View>
                {data.vri.streak === 0 ? <Text style={{ fontSize: 7.8, lineHeight: 1.3, color: TOKENS.muted, marginTop: 4 }}>Registre hoje para começar uma nova</Text> : null}
              </Panel>
            ) : null}
            {weightDelta !== null && facts.v.start && facts.v.current ? (
              <Panel tone="gray" title="Peso no período">
                <View style={{ marginTop: SP.sm }}>
                  <BigNumber value={fmtDelta(weightDelta, 1) ?? ""} unit="kg" size={28} />
                </View>
                <Text style={{ fontSize: 7.8, lineHeight: 1.3, color: TOKENS.muted, marginTop: 4 }}>{`No período, desde ${fmtDateBR(facts.v.start.date)}: ${fmtCompact(facts.v.start.weight, 1)} kg > ${fmtCompact(facts.v.current.weight, 1)} kg${data.targetWeight != null ? ` · meta ${fmtCompact(data.targetWeight, 1)} kg` : ""}`}</Text>
              </Panel>
            ) : null}
          </Mosaic>

          <View style={{ marginTop: 3 }}>
            <View style={{ flexDirection: "row" }} wrap={false}>
              <View style={{ flex: 1, backgroundColor: TOKENS.white, borderRadius: RADIUS.md, borderWidth: 1, borderColor: TOKENS.line, padding: 14 }}>
                <MonoLabel color={TOKENS.muted}>Seus pontos fortes</MonoLabel>
                <Text style={{ fontSize: 11, lineHeight: 1.3, marginTop: 3, marginBottom: SP.md }}>O que está indo bem</Text>
                {hasPositives ? <ItemList items={data.positiveFactors} icon={<CheckDot />} /> : <Text style={{ fontSize: 8.6, lineHeight: 1.4, color: TOKENS.muted }}>Registre treinos, peso e hábitos no app para desbloquear seus primeiros pontos fortes.</Text>}
              </View>
              <BrandSoftColumn>
                <MonoLabel>Próximos passos</MonoLabel>
                <Text style={{ fontSize: 11, lineHeight: 1.3, marginTop: 3, marginBottom: SP.md }}>Onde evoluir juntos</Text>
                {hasRisks ? <ItemList items={data.riskFactors} icon={<ArrowDot />} /> : <Text style={{ fontSize: 8.6, lineHeight: 1.4 }}>Nenhum ponto de atenção no momento. Continue assim.</Text>}
              </BrandSoftColumn>
            </View>
          </View>
        </View>

        <View break>
          <Section index="02 · Evolução" title="Seu progresso" desc="Só entram na curva as pesagens validadas pelo sistema." />
          {facts.v.items.length > 0 ? (
            <WhitePanel
              title="Sua curva de peso"
              right={way !== null ? <Pill label={`${way}% do caminho`} tone="brand" /> : null}
            >
              {start != null && current != null ? <Text style={{ fontSize: 9, lineHeight: 1.3, fontWeight: 500, marginBottom: SP.sm }}>{`${sinceLabel} ${fmtCompact(start, 1)} kg · atual ${fmtCompact(current, 1)} kg${data.targetWeight != null ? ` · meta ${fmtCompact(data.targetWeight, 1)} kg` : ""}`}</Text> : null}
              <BrandCurve points={facts.v.items.map((i) => i.input)} goal={data.targetWeight} />
            </WhitePanel>
          ) : null}
          {way !== null && start != null && current != null && data.targetWeight != null ? (
            <View style={{ marginTop: 3 }}>
              <WhitePanel title="Caminho até a meta">
                <Meter pct={way} height={5} />
                <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}>
                  <Text style={{ fontSize: 7.8, lineHeight: 1.3, color: TOKENS.muted }}>{`${sinceLabel} ${fmtCompact(start, 1)} kg`}</Text>
                  <Text style={{ fontSize: 7.8, lineHeight: 1.3 }}>{`Você está aqui · ${fmtCompact(current, 1)} kg`}</Text>
                  <Text style={{ fontSize: 7.8, lineHeight: 1.3, color: TOKENS.muted }}>{`Meta ${fmtCompact(data.targetWeight, 1)} kg`}</Text>
                </View>
              </WhitePanel>
            </View>
          ) : null}
          <View style={{ marginTop: 3 }}>
            <Panel tone="black">
              <View style={{ flexDirection: "row", alignItems: "center", marginBottom: SP.md }}>
                <BrandInitials text={initialsOf(data.professionalName ?? data.clinicName)} />
                <View>
                  <Text style={{ fontSize: 10, fontWeight: 600, lineHeight: 1.3, color: TOKENS.white }}>Recado da sua equipe</Text>
                  {present(data.professionalName) ? <Text style={{ fontSize: 7.8, lineHeight: 1.3, color: TOKENS.white }}>{data.professionalName}</Text> : null}
                </View>
              </View>
              <Text style={{ fontSize: 10, lineHeight: 1.5, color: TOKENS.white }}>{cleanGenerated(data.motivationalMessage)}</Text>
            </Panel>
          </View>
          <View style={{ marginTop: 3 }}>
            <Panel tone="gray">
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <View>
                  <MonoLabel>Próximo retorno</MonoLabel>
                  <Text style={{ fontSize: 10, fontWeight: 500, lineHeight: 1.3, marginTop: 3 }}>Agende pelo app Vertexa</Text>
                </View>
                <Chip label="Abrir app" tone="black" />
              </View>
            </Panel>
          </View>
          <View style={{ marginTop: SP.lg }}>
            <ReviewNote items={[g.note, incoherence]} />
          </View>
        </View>
      </ReportShell>
    </Document>
  );
}

/** Anel do VRI na cor da clínica. */
function PointsRing({ value }: { value: number }) {
  const brand = useBrand();
  return <Ring value={value} size={118} stroke={4} color={brand.brand} />;
}
/** Curva de peso na cor da clínica (precisa do contexto da marca, por isso é um componente). */
function BrandCurve({ points, goal }: { points: WeightPoint[] | Array<{ date: string; weight: number; source?: string | null }>; goal: number | null }) {
  const brand = useBrand();
  return <WeightCurve points={points as never} goal={goal} width={CONTENT_W - 30} height={150} color={brand.brand} />;
}
/** Quadrado com as iniciais, na cor da clínica. */
function BrandInitials({ text }: { text: string }) {
  const brand = useBrand();
  return (
    <View style={{ width: 22, height: 22, borderRadius: 4, backgroundColor: brand.brandBg, alignItems: "center", justifyContent: "center", marginRight: SP.md }}>
      <Text style={{ fontFamily: FONT.body, fontWeight: 600, fontSize: 8, lineHeight: 1.2, color: TOKENS.white }}>{text}</Text>
    </View>
  );
}

/** Coluna de próximos passos: fundo suave da cor da clínica, no lugar do painel cinza. */
function BrandSoftColumn({ children }: { children: ReactNode }) {
  const brand = useBrand();
  return <View style={{ flex: 1, marginLeft: 3, backgroundColor: brand.brandSoft, borderRadius: RADIUS.md, padding: 14 }}>{children}</View>;
}
