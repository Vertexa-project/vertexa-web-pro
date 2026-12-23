/**
 * Blocos de peso e composição compartilhados pelo Relatório de Evolução e pelo Relatório do paciente (modelos 01 e 02 do cliente):
 * herói com a variação validada, mosaico de índices, degraus, qualidade dos dados, curva, tabela de pesagens com status,
 * composição corporal e fotos comparativas. Tudo sai da MESMA série validada (dataRules.validateWeighings).
 */
import type { ReactNode } from "react";
import { Image, View } from "@react-pdf/renderer";

import { Text } from "./pdfText";
import {
  bodyComposition, goalProgress, type GoalStatus, fmtCompact, fmtDateBR, fmtDayMonth, fmtDelta, missingPhotosNote, photoProtocolNote, present, sampleEven,
  shortWeighingReason, validateWeighings, vriDateText, vriDisplay, weeklyPace, weighingQuality,
  type WeighingInput, type WeighingValidation,
} from "./dataRules";
import { Hero, MonoLabel, CurveLegend, LabeledPanel, StackedBar, WhitePanel } from "./blocks";
import { Arc, BigNumber, Mosaic, Note, Panel, Phases, Ruler, Section, Signal, Steps, Table, Tag, VriBadge, WeightCurve, useBrand } from "./primitives";
import { CONTENT_W, FONT, RADIUS, SP, TOKENS } from "./theme";

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "21/09/2026 – 16/12/2026" -> "21 set – 16 dez 2026"; texto livre passa direto. */
export function longPeriod(label: string): string {
  const m = /(\d{2})\/(\d{2})\/(\d{4})\D+(\d{2})\/(\d{2})\/(\d{4})/.exec(label);
  if (!m) return label;
  return `${Number(m[1])} ${MESES[Number(m[2]) - 1]} – ${Number(m[4])} ${MESES[Number(m[5]) - 1]} ${m[6]}`;
}

// ============================================================ fatos da série de peso
export interface WeightFacts {
  v: WeighingValidation;
  current: number | null;
  start: number | null;
  delta: number | null;
  pace: ReturnType<typeof weeklyPace>;
  quality: ReturnType<typeof weighingQuality>;
  goal: number | null;
  goalStatus: GoalStatus;
  /** Pesos validados (e avaliações) para o degrau e a linha de sinal. */
  refs: Array<{ date: string; weight: number }>;
}
export function buildWeightFacts(points: ReadonlyArray<WeighingInput & { weight: number | null }>, goal: number | null | undefined, objective?: string | null, reference?: number | null): WeightFacts {
  const clean = points.filter((p) => p.weight != null && Number.isFinite(Number(p.weight)) && p.date).map((p) => ({ date: p.date, weight: Number(p.weight), source: p.source }));
  const v = validateWeighings(clean);
  const refs = [...v.validated, ...v.clinical].sort((a, b) => a.date.localeCompare(b.date)).map((r) => ({ date: r.date, weight: r.weight }));
  const start = v.start?.weight ?? null;
  // peso atual = o mesmo do painel e do app; a variação segue só com as pesagens validadas
  const current = reference ?? v.current?.weight ?? null;
  return { v, current, start, delta: v.delta, pace: weeklyPace(v), quality: weighingQuality(v), goal: goal ?? null, goalStatus: goalProgress({ objective, start, current, target: goal }), refs };
}

const kgTxt = (n: number): string => fmtCompact(n, 1) ?? "";

// ============================================================ herói com a variação validada
export function WeightHero({ facts, label, title, subtitle }: { facts: WeightFacts; label: string; title: string; subtitle: string }) {
  const { delta, start, current, pace, refs, v } = facts;
  const sample = sampleEven(refs, 6);
  const caption =
    delta !== null && v.start && v.current
      ? `No período, desde ${fmtDateBR(v.start.date)} · variação validada · ${kgTxt(v.start.weight)} kg (${fmtDayMonth(v.start.date)}) > ${kgTxt(v.current.weight)} kg (${fmtDayMonth(v.current.date)})${pace ? ` · ritmo ${fmtDelta(pace.perWeek, 2)} kg/sem` : ""}`
      : current !== null && v.current
        ? `Último peso validado em ${fmtDateBR(v.current.date)}`
        : null;
  void start;
  return (
    <Hero
      variant="brand"
      label={label}
      corner={current !== null ? { label: "Peso atual", value: kgTxt(current), unit: "kg" } : null}
      title={title}
      subtitle={subtitle}
      big={delta !== null ? { value: fmtDelta(delta, 1) ?? "", unit: "kg", caption } : null}
      side={sample.length >= 2 ? <Signal values={sample.map((p) => p.weight)} labels={sample.map((p) => fmtDayMonth(p.date) ?? "")} width={240} height={80} /> : null}
    />
  );
}

// ============================================================ painéis de índice
export function VriPanel({ score, level, coverage, calculatedAt }: { score: number | null | undefined; level: string | null | undefined; coverage: { daysWith: number; days: number } | null | undefined; calculatedAt?: string | null }) {
  const brand = useBrand();
  const d = vriDisplay(score, level, coverage);
  if (!d.scoreText) return null;
  return (
    <Panel tone="gray">
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ lineHeight: 1.3, fontSize: 11 }}>VRI</Text>
        <MonoLabel>0 a 100</MonoLabel>
      </View>
      <View style={{ alignItems: "center", marginTop: SP.xs }}>
        <Arc value={Number(d.scoreText)} width={92} color={brand.brand} />
        <View style={{ marginTop: -24, alignItems: "center" }}>
          <BigNumber value={d.scoreText} size={26} />
        </View>
        <View style={{ marginTop: SP.sm }}>
          <VriBadge level={level} coverage={coverage} />
        </View>
        {vriDateText(calculatedAt) ? <Text style={{ fontSize: 7.8, lineHeight: 1.3, color: TOKENS.muted, marginTop: 3 }}>{vriDateText(calculatedAt)}</Text> : null}
      </View>
    </Panel>
  );
}

export function FatPanel({ pct, method, date, count, delta }: { pct: number; method: string | null; date: string | null; count: number; /** Variação em p.p. entre a primeira e a última avaliação (só com o mesmo método). */ delta?: { pp: number; since: string } | null }) {
  const brand = useBrand();
  return (
    <Panel tone="gray">
      <Text style={{ lineHeight: 1.3, fontSize: 11 }}>Gordura corporal</Text>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: SP.md }}>
        <View style={{ flex: 1, paddingRight: SP.sm }}>
          <BigNumber value={fmtCompact(pct, 1) ?? ""} unit="%" size={30} />
          {present(method) || present(date) ? <Text style={{ lineHeight: 1.3, fontSize: 7.8, color: TOKENS.muted, marginTop: 4 }}>{[method, fmtDayMonth(date)].filter(present).join(" · ")}</Text> : null}
          <Text style={{ lineHeight: 1.3, fontSize: 7.8, color: TOKENS.muted }}>{`${count} ${count === 1 ? "avaliação" : "avaliações"} no período`}</Text>
          {delta ? <Text style={{ lineHeight: 1.3, fontSize: 7.8, color: TOKENS.muted }}>{`${fmtDelta(delta.pp, 1) ?? ""} p.p. desde ${fmtDayMonth(delta.since) ?? ""}`}</Text> : null}
        </View>
        <Ruler value={pct} lo={10} hi={45} height={76} width={34} color={brand.brand} />
      </View>
    </Panel>
  );
}

export function StepsPanel({ facts, width = 470 }: { facts: WeightFacts; width?: number; /** Colunas que o painel ocupa no Mosaic (lido pelo Mosaic). */ span?: number }) {
  const brand = useBrand();
  const sample = sampleEven(facts.refs, 6);
  if (sample.length === 0) return null;
  const g = facts.goalStatus;
  const right = facts.goal != null ? `Meta ${kgTxt(facts.goal)} kg${g.state === "falta" && g.remaining !== null ? ` · faltam ${kgTxt(g.remaining)} kg` : g.state === "atingida" ? " · atingida" : g.state === "conferir" ? " · conferir meta" : ""}` : null;
  return (
    <Panel tone="gray">
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ lineHeight: 1.3, fontSize: 11 }}>Peso · registros validados</Text>
        {right ? <MonoLabel>{right}</MonoLabel> : null}
      </View>
      <View style={{ marginTop: SP.sm }}>
        <Steps values={sample.map((p) => p.weight)} labels={sample.map((p) => fmtDayMonth(p.date) ?? "")} width={width} height={50} color={brand.brand} />
      </View>
    </Panel>
  );
}

export function QualityPanel({ facts, black = false }: { facts: WeightFacts; black?: boolean }) {
  const brand = useBrand();
  const q = facts.quality;
  if (!q) return null;
  const onDark = black;
  return (
    <Panel tone={black ? "black" : "gray"}>
      <Text style={{ lineHeight: 1.3, fontSize: 11, color: onDark ? TOKENS.white : TOKENS.inverse }}>Qualidade dos dados</Text>
      <View style={{ flexDirection: "row", alignItems: "center", marginTop: SP.sm }}>
        <BigNumber value={String(q.used)} unit={`/${q.total}`} size={28} onDark={onDark} />
        <View style={{ marginLeft: SP.md }}>
          <Phases
            width={70}
            height={22}
            parts={[
              { value: q.used, color: onDark ? TOKENS.white : TOKENS.inverse },
              { value: q.inconsistent, color: brand.brand },
              { value: q.duplicates, color: TOKENS.dotOff },
            ]}
          />
        </View>
      </View>
      <Text style={{ lineHeight: 1.3, fontSize: 7, color: onDark ? TOKENS.white : TOKENS.muted, marginTop: 3 }}>
        {[q.used > 0 ? `${q.used} validado${q.used === 1 ? "" : "s"}` : null, q.inconsistent > 0 ? `${q.inconsistent} inconsistente${q.inconsistent === 1 ? "" : "s"}` : null, q.duplicates > 0 ? `${q.duplicates} duplicado${q.duplicates === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ")}
      </Text>
    </Panel>
  );
}

export function CurvePanel({ facts, periodLabel, width }: { facts: WeightFacts; periodLabel: string; width?: number }) {
  const brand = useBrand();
  const pts = facts.v.items.map((i) => i.input);
  if (pts.length === 0) return null;
  return (
    <WhitePanel title={`Curva de peso · ${longPeriod(periodLabel)}`} right={<CurveLegend inconsistent={facts.v.inconsistent.length > 0} clinical={facts.v.clinical.length > 0} />}>
      <WeightCurve points={pts} goal={facts.goal} width={width ?? CONTENT_W - 30} height={92} color={brand.brand} />
    </WhitePanel>
  );
}

// ============================================================ página 2: tabela e composição
const MAX_ROWS = 24;
export function WeightTableSection({ facts, periodLabelDays }: { facts: WeightFacts; periodLabelDays?: string | null }) {
  const { v, quality, pace } = facts;
  if (v.items.length === 0) return null;
  const shown = v.items.slice(0, MAX_ROWS);
  const rows = shown.map((r) => ({
    date: fmtDateBR(r.date) ?? "",
    weight: `${fmtCompact(r.weight, 1) ?? ""} kg`,
    origin: r.input.source === "assessment" ? "Avaliação" : "App",
    status: <Tag label={r.status === "clinica" ? "avaliação" : r.status} tone={r.status === "inconsistente" ? "brand" : "gray"} />,
    reason: shortWeighingReason(r) ?? "",
  }));
  return (
    <View>
      <Section index="02 · Peso" title="Peso e composição" desc="Todos os registros do período, com validação automática. Só os validados entram na curva e nas métricas." />
      <View style={{ flexDirection: "row" }}>
        <View style={{ flex: 2.2 }}>
          <WhitePanel>
            <Table
              columns={[
                { key: "date", label: "Data", flex: 1.3, mono: true },
                { key: "weight", label: "Peso", flex: 1.1, align: "right", mono: true },
                { key: "origin", label: "Origem", flex: 1 },
                { key: "status", label: "Status", flex: 1.4 },
                { key: "reason", label: "Motivo", flex: 1.7 },
              ]}
              rows={rows}
            />
            {v.items.length > MAX_ROWS ? <Text style={{ lineHeight: 1.3, fontSize: 7.8, color: TOKENS.muted, marginTop: SP.sm }}>{`e mais ${v.items.length - MAX_ROWS} registros mais antigos ou recentes na mesma série`}</Text> : null}
          </WhitePanel>
        </View>
        <View style={{ flex: 1, marginLeft: 3 }}>
          {quality ? (
            <Panel tone="black">
              <Text style={{ lineHeight: 1.3, fontSize: 8.4, color: TOKENS.white }}>Qualidade dos dados de peso</Text>
              <View style={{ marginTop: SP.md }}>
                <BigNumber value={`${quality.used}/${quality.total}`} size={30} onDark />
              </View>
              <Text style={{ lineHeight: 1.3, fontSize: 7.8, color: TOKENS.white, marginTop: 2 }}>registros usados no cálculo</Text>
              <Text style={{ fontSize: 7.8, color: TOKENS.white, marginTop: SP.md, lineHeight: 1.4 }}>Regra automática: variação acima de 5% e de 0,15 kg por dia contra a última pesagem validada é marcada como inconsistente e sai da curva.</Text>
            </Panel>
          ) : null}
          {pace ? (
            <View style={{ marginTop: 3 }}>
              <Panel tone="gray">
                <Text style={{ lineHeight: 1.3, fontSize: 8.4, color: TOKENS.muted }}>Ritmo médio</Text>
                <View style={{ marginTop: 4 }}>
                  <BigNumber value={fmtDelta(pace.perWeek, 2) ?? ""} unit="kg/sem" size={26} />
                </View>
                <Text style={{ lineHeight: 1.3, fontSize: 7.8, color: TOKENS.muted, marginTop: 4 }}>{`${fmtDayMonth(pace.from)} > ${fmtDayMonth(pace.to)} · ${pace.weeks} ${pace.weeks === 1 ? "semana" : "semanas"}${periodLabelDays ?? ""}`}</Text>
              </Panel>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

export interface CompositionInput {
  weight: number | null;
  fatPct: number | null;
  method: string | null;
  date: string | null;
  /** Quantas avaliações de composição (com % de gordura) o período tem. */
  count: number;
}
export function CompositionSection({ comp, weightLoss }: { comp: CompositionInput | null; weightLoss: number | null }) {
  if (!comp) return null;
  const c = bodyComposition(comp.weight, comp.fatPct);
  if (!c || comp.weight == null) return null;
  const when = fmtDateBR(comp.date);
  const lossTxt = weightLoss !== null && weightLoss < 0 ? `a perda de ${kgTxt(Math.abs(weightLoss))} kg` : weightLoss !== null && weightLoss > 0 ? `o ganho de ${kgTxt(weightLoss)} kg` : null;
  return (
    <View>
      <Section title="Composição corporal" desc={`${comp.method ? `${comp.method} de referência. ` : ""}Massa gorda e livre de gordura calculadas a partir do % de gordura.`} />
      <Mosaic cols={4}>
        <Panel tone="gray" label="Peso na avaliação"><View style={{ marginTop: 4 }}><BigNumber value={kgTxt(comp.weight)} unit="kg" size={22} /></View><Text style={{ lineHeight: 1.3, fontSize: 7.8, color: TOKENS.muted, marginTop: 3 }}>{when ?? ""}</Text></Panel>
        <Panel tone="gray" label="% Gordura"><View style={{ marginTop: 4 }}><BigNumber value={kgTxt(c.fatPct)} unit="%" size={22} /></View><Text style={{ lineHeight: 1.3, fontSize: 7.8, color: TOKENS.muted, marginTop: 3 }}>{comp.method ?? ""}</Text></Panel>
        <Panel tone="gray" label="Massa gorda"><View style={{ marginTop: 4 }}><BigNumber value={kgTxt(c.fatKg)} unit="kg" size={22} /></View><Text style={{ lineHeight: 1.3, fontSize: 7.8, color: TOKENS.muted, marginTop: 3 }}>Calculada (peso × %G)</Text></Panel>
        <Panel tone="gray" label="Massa livre de gordura"><View style={{ marginTop: 4 }}><BigNumber value={kgTxt(c.leanKg)} unit="kg" size={22} /></View><Text style={{ lineHeight: 1.3, fontSize: 7.8, color: TOKENS.muted, marginTop: 3 }}>Calculada</Text></Panel>
      </Mosaic>
      <View style={{ marginTop: 3 }}>
        <WhitePanel>
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: SP.sm }}>
            <MonoLabel>{`Composição${when ? ` em ${fmtDayMonth(comp.date)}` : ""}`}</MonoLabel>
            <MonoLabel>{`${kgTxt(comp.weight)} kg`}</MonoLabel>
          </View>
          <StackedBar right={c.fatPct} left={100 - c.fatPct} rightLabel={`Massa gorda ${kgTxt(c.fatPct)}%`} leftLabel={`Massa livre de gordura ${kgTxt(Math.round((100 - c.fatPct) * 10) / 10)}%`} />
        </WhitePanel>
      </View>
      {comp.count < 2 ? (
        <View style={{ marginTop: SP.md }}>
          <Note>
            <Text>
              <Text style={{ fontWeight: 600 }}>Nova avaliação de composição recomendada. </Text>
              {`A única ${comp.method ? comp.method.toLowerCase() : "avaliação"} é de ${when ?? "data não informada"}. Sem uma segunda medida não dá para saber se ${lossTxt ?? "a variação de peso"} veio de gordura ou de massa magra.`}
            </Text>
          </Note>
        </View>
      ) : null}
    </View>
  );
}

// ============================================================ fotos comparativas
export interface PhotoRowData {
  label: string | null;
  beforeUri: string | null;
  beforeCaption: string;
  afterUri: string | null;
  afterCaption: string;
  /** AAAA-MM-DD das duas fotos, para a nota de protocolo. */
  beforeDate?: string | null;
  afterDate?: string | null;
}
const PHOTO_H = 132;

function PhotoTile({ uri, tag, caption, brandTag }: { uri: string | null; tag: string; caption: string; brandTag?: boolean }) {
  const brand = useBrand();
  return (
    <View style={{ flex: 1, height: PHOTO_H, borderRadius: RADIUS.md, backgroundColor: TOKENS.panel, overflow: "hidden", marginLeft: 3 }}>
      {uri ? (
        <Image src={uri} style={{ width: "100%", height: PHOTO_H, objectFit: "contain" }} />
      ) : (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ lineHeight: 1.3, fontSize: 8.4, color: TOKENS.muted }}>{present(caption) ? "Imagem indisponível" : "Só uma foto desta vista no período"}</Text>
        </View>
      )}
      <View style={{ position: "absolute", top: 6, left: 6, backgroundColor: brandTag ? brand.brandBg : TOKENS.white, borderRadius: 2, paddingVertical: 2, paddingHorizontal: 5 }}>
        <Text style={{ fontFamily: FONT.body, fontWeight: 500, lineHeight: 1.3, fontSize: 7.4, color: brandTag ? TOKENS.white : TOKENS.inverse }}>{tag}</Text>
      </View>
      {present(caption) ? (
        <View style={{ position: "absolute", bottom: 6, left: 6, backgroundColor: TOKENS.inverse, borderRadius: 2, paddingVertical: 2, paddingHorizontal: 5 }}>
          <Text style={{ fontFamily: FONT.mono, lineHeight: 1.3, fontSize: 7, color: TOKENS.white }}>{caption}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function PhotosSection({ rows, index = "03 · Fotos", emptyText }: { rows: PhotoRowData[] | null; index?: string; emptyText?: string }) {
  const shown = (rows ?? []).filter((r) => r.beforeUri || r.afterUri || present(r.beforeCaption) || present(r.afterCaption));
  const missing = missingPhotosNote(shown.flatMap((r) => [{ uri: r.beforeUri, hasDate: present(r.beforeCaption) && /\d/.test(r.beforeCaption) }, { uri: r.afterUri, hasDate: present(r.afterCaption) && /\d/.test(r.afterCaption) }]));
  const first = shown[0];
  return (
    <View>
      <Section index={index} title="Fotos comparativas" desc="Registro visual enviado pelo paciente. Comparação só é confiável com mesmo local, distância, luz e postura." />
      {shown.length === 0 ? (
        <Note>{emptyText ?? "Sem fotos de progresso no período. As fotos enviadas pelo paciente no app aparecerão aqui."}</Note>
      ) : (
        <View>
          {shown.map((r, i) => (
            <View key={r.label ?? `p${i}`} style={{ flexDirection: "row", marginTop: i === 0 ? 0 : 3 }} wrap={false}>
              <View style={{ width: 62, paddingRight: SP.sm, justifyContent: "space-between", paddingVertical: 4 }}>
                <MonoLabel>Vista</MonoLabel>
                <Text style={{ lineHeight: 1.3, fontSize: 9 }}>{r.label ?? ""}</Text>
              </View>
              <PhotoTile uri={r.beforeUri} tag="Antes" caption={r.beforeCaption} />
              <PhotoTile uri={r.afterUri} tag="Depois" caption={r.afterCaption} brandTag />
            </View>
          ))}
          <View style={{ marginTop: SP.md }}>
            <Note>{missing ? `${photoProtocolNote(first?.beforeDate, first?.afterDate)} ${missing}` : photoProtocolNote(first?.beforeDate, first?.afterDate)}</Note>
          </View>
        </View>
      )}
    </View>
  );
}

export function PageBreak({ children }: { children?: ReactNode }) {
  return <View break>{children}</View>;
}

export { LabeledPanel };
