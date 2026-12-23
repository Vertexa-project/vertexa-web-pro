/**
 * Seções do Relatório do paciente (modelo 01 do cliente): hábitos e cobertura, treino e adesão, plano alimentar, linha do tempo e origem
 * dos dados. Só aparece o que tem dado para o paciente (guia: "só entra no PDF se o dado existe"). Dados vêm de patientReportView.
 */
import { adherenceDetail, adherenceValue, AREA_LABEL } from "@/lib/domain/adherenceAreas";
import { planEnergy } from "@/lib/domain/planEnergy";
import { vriDateText } from "./dataRules";
import { View, Svg, Circle, Line, Text as SvgText } from "@react-pdf/renderer";

import { Text } from "./pdfText";
import { averageSessionMinutes, fmtCompact, fmtDateBR, fmtDayMonth, isForgottenSession, present, vriDisplay } from "./dataRules";
import { BigNumber, DotsRadial, Mosaic, Note, Panel, Section, Steps, Table, Tag, useBrand } from "./primitives";
import { MonoLabel, WhitePanel } from "./blocks";
import { mondayOf, oneDecimal, type PatientReportView } from "./patientReportView";
import { CONTENT_W, FONT, SP, TOKENS } from "./theme";

const L = (x: object): object => ({ lineHeight: 1.3, ...x });
const cap = (txt: string, extra: object = {}) => <Text style={L({ fontSize: 7.8, color: TOKENS.muted, marginTop: 3, ...extra }) as never}>{txt}</Text>;

// ============================================================ painéis da página 1
export function HydrationPanel({ v, periodDays }: { v: NonNullable<PatientReportView["hydration"]>; periodDays: number }) {
  const brand = useBrand();
  return (
    <Panel tone="gray">
      <Text style={L({ fontSize: 11 }) as never}>Hidratação</Text>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: SP.sm }}>
        <View style={{ flex: 1, paddingRight: SP.sm }}>
          <BigNumber value={oneDecimal(v.avg)} unit="L" size={28} />
          {cap(`média · ${v.n} de ${periodDays} ${periodDays === 1 ? "dia" : "dias"}`)}
        </View>
        <DotsRadial on={v.n} total={Math.max(1, periodDays)} size={70} color={brand.brand} />
      </View>
    </Panel>
  );
}

// ============================================================ hábitos e cobertura
export function HabitsSection({ view, index }: { view: PatientReportView; index: string }) {
  const brand = useBrand();
  const { habits, hydration, sleep, overall, intakes, supplements } = view;
  if (habits.rows.length === 0 && !hydration && !sleep && supplements.length === 0) return null;
  const colW = habits.weeks.length > 0 ? Math.min(30, (CONTENT_W - 28 - 70) / habits.weeks.length) : 30;
  const pct = overall.days > 0 ? Math.round((overall.daysWith / overall.days) * 100) : 0;
  const hydSteps = hydration ? hydration.weekly.slice(-6) : [];
  return (
    <View>
      <Section index={index} title="Hábitos e cobertura de dados" desc="Quanto o paciente registrou no app por semana. Médias com poucos dias de registro não representam o período." />
      {habits.rows.length > 0 ? (
        <WhitePanel title="Dias com registro por semana" right={<MonoLabel>{`${habits.weeks.length} semanas · ${view.periodDays} dias`}</MonoLabel>}>
          <View style={{ flexDirection: "row", marginBottom: 3 }}>
            <View style={{ width: 70 }} />
            {habits.weeks.map((w) => (
              <View key={w} style={{ width: colW, alignItems: "center" }}>
                <Text style={L({ fontFamily: FONT.mono, fontSize: 5.6, color: TOKENS.muted }) as never}>{fmtDayMonth(w) ?? ""}</Text>
              </View>
            ))}
          </View>
          {habits.rows.map((r) => (
            <View key={r.key} style={{ flexDirection: "row", alignItems: "center", marginTop: 2 }}>
              <View style={{ width: 70 }}>
                <Text style={L({ fontSize: 8.4 }) as never}>{r.label}</Text>
              </View>
              {r.counts.map((c, i) => (
                <View key={i} style={{ width: colW, height: 15, alignItems: "center", justifyContent: "center", paddingHorizontal: 1 }}>
                  <View style={{ width: colW - 3, height: 13, borderRadius: 2, backgroundColor: c > 0 ? brand.brandSoft : TOKENS.panel, alignItems: "center", justifyContent: "center" }}>
                    {c > 0 ? <Text style={L({ fontFamily: FONT.mono, fontSize: 6.6, color: brand.brandInk }) as never}>{String(c)}</Text> : null}
                  </View>
                </View>
              ))}
            </View>
          ))}
        </WhitePanel>
      ) : null}
      <View style={{ marginTop: 3 }}>
        <Mosaic cols={3}>
          {hydration ? (
            <Panel tone="gray" span={2}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={L({ fontSize: 11 }) as never}>Hidratação · média por dia registrado</Text>
                <MonoLabel>{`${hydration.n} de ${view.periodDays} dias`}</MonoLabel>
              </View>
              <View style={{ flexDirection: "row", alignItems: "flex-end", marginTop: SP.sm }}>
                <View style={{ width: 110 }}>
                  <BigNumber value={oneDecimal(hydration.avg)} unit="L" size={28} />
                  {cap(`Melhor dia ${oneDecimal(hydration.best.value)} L · ${fmtDayMonth(hydration.best.day) ?? ""}`)}
                </View>
                {hydSteps.length >= 2 ? <Steps values={hydSteps.map((w) => Math.round(w.avg * 10) / 10)} labels={hydSteps.map((w) => fmtDayMonth(w.week) ?? "")} width={210} height={56} color={brand.brand} /> : null}
              </View>
            </Panel>
          ) : null}
          {sleep ? (
            <Panel tone="gray">
              <Text style={L({ fontSize: 11 }) as never}>Sono · média por noite registrada</Text>
              <View style={{ marginTop: SP.sm }}>
                <BigNumber value={oneDecimal(sleep.avg)} unit="h" size={28} />
              </View>
              {cap(`${sleep.n} de ${view.periodDays} noites${sleep.quality != null ? ` · qualidade ${oneDecimal(sleep.quality)}/5` : ""}`)}
            </Panel>
          ) : null}
        </Mosaic>
      </View>
      <View style={{ marginTop: 3 }}>
        <Mosaic cols={3}>
          <Panel tone="black">
            <Text style={L({ fontSize: 11, color: TOKENS.white }) as never}>Cobertura geral</Text>
            <View style={{ marginTop: SP.sm }}>
              <BigNumber value={String(pct)} unit="%" size={28} onDark />
            </View>
            <Text style={L({ fontSize: 7.8, color: TOKENS.white, marginTop: 3 }) as never}>dos dias com algum hábito registrado. Abaixo de 50%, as médias são só indicativas.</Text>
          </Panel>
          {intakes || supplements.length > 0 ? (
            <Panel tone="gray" span={2}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={L({ fontSize: 11 }) as never}>Suplementação</Text>
                {/* Sem marcação não é 0% de adesão: mostra só a contagem. */}
                {intakes && intakes.possible > 0 && intakes.days > 0 ? <MonoLabel>{`${Math.min(100, Math.round((intakes.taken / intakes.possible) * 100))}% marcadas`}</MonoLabel> : null}
              </View>
              {intakes ? cap(intakes.possible > 0 ? `${intakes.taken} de ${intakes.possible} doses marcadas · ${intakes.days} de ${view.periodDays} dias` : `${intakes.taken} doses marcadas`) : null}
              {supplements.length > 0 ? (
                <View style={{ marginTop: SP.sm }}>
                  <Table
                    columns={[
                      { key: "name", label: "Nome", flex: 2 },
                      { key: "kind", label: "Tipo", flex: 1.3 },
                      { key: "dose", label: "Dose", flex: 1 },
                      { key: "frequency", label: "Momento", flex: 1.4 },
                    ]}
                    rows={supplements.map((x) => ({ name: x.name, kind: x.kind, dose: x.dose, frequency: x.frequency }))}
                  />
                </View>
              ) : null}
            </Panel>
          ) : null}
        </Mosaic>
      </View>
    </View>
  );
}

// ============================================================ treino e adesão
const MAX_EXEC = 10;
export function TrainingSection({ view, index, vri }: { view: PatientReportView; index: string; vri: { score: number | null; level: string | null; streak: number | null; weeklyRate: number | null } | null }) {
  const { executions, recovery, syncNote } = view;
  const hasVri = vri && vri.streak != null;
  const areas = view.areas ?? [];
  if (!hasVri && areas.length === 0 && executions.length === 0 && recovery.length === 0) return null;
  const dur = averageSessionMinutes(executions.map((e) => e.dur));
  const forgotten = executions.filter((e) => isForgottenSession(e.dur));
  const perWeek = view.periodDays > 0 && executions.length > 0 ? executions.length / (view.periodDays / 7) : null;
  const d = vriDisplay(vri?.score, vri?.level, view.adherence?.coverage);
  return (
    <View>
      <Section index={index} title="Treino e adesão" desc="Adesão ao plano por área, execuções do período, recuperação muscular e VRI." />
      <Mosaic cols={3}>
        {vri?.streak != null ? (
          <Panel tone="gray">
            <Text style={L({ fontSize: 11 }) as never}>Sequência ativa</Text>
            <View style={{ marginTop: SP.md }}>
              <BigNumber value={String(vri.streak)} unit={vri.streak === 1 ? "dia" : "dias"} size={28} />
            </View>
            {cap(vri.streak > 0 ? "dias seguidos com registro" : "sem sequência no momento")}
          </Panel>
        ) : null}
        {d.scoreText ? (
          <Panel tone="gray">
            <Text style={L({ fontSize: 11 }) as never}>VRI</Text>
            <View style={{ marginTop: SP.md }}>
              <BigNumber value={d.scoreText} size={28} />
            </View>
            {cap(["de 100", vriDateText(view.adherence?.calculatedAt), d.levelLabel ? `Nível ${d.levelLabel.toLowerCase()}` : null, d.tag, d.coverageText].filter(present).join(" · "))}
          </Panel>
        ) : null}
      </Mosaic>
      {areas.length > 0 ? (
        <View style={{ marginTop: 3 }}>
          <WhitePanel title="Adesão ao plano" right={<MonoLabel>{"Feito ÷ previsto"}</MonoLabel>}>
            <Table
              columns={[
                { key: "area", label: "Área", flex: 1.2 },
                { key: "value", label: "Adesão", flex: 1.2, align: "right", mono: true },
                { key: "detail", label: "Feito e cobertura", flex: 4 },
              ]}
              rows={areas.map((r) => ({ area: AREA_LABEL[r.area] ?? r.area, value: adherenceValue(r), detail: adherenceDetail(r) }))}
            />
          </WhitePanel>
        </View>
      ) : null}
      {executions.length > 0 ? (
        <View style={{ marginTop: 3 }}>
          <WhitePanel title="Execuções de treino" right={<MonoLabel>{[`${executions.length} ${executions.length === 1 ? "sessão" : "sessões"}`, dur != null ? `média ${dur} min` : null, perWeek != null ? `${fmtCompact(Math.round(perWeek * 10) / 10, 1)}/semana` : null].filter(present).join(" · ")}</MonoLabel>}>
            <Table
              columns={[
                { key: "date", label: "Data", flex: 1.2, mono: true },
                { key: "name", label: "Treino", flex: 2 },
                { key: "dur", label: "Duração", flex: 1, align: "right", mono: true },
                { key: "flag", label: "", flex: 1.6 },
              ]}
              rows={executions.slice(0, MAX_EXEC).map((e) => ({ date: fmtDateBR(e.date) ?? "", name: e.name, dur: e.dur != null ? `${Math.round(e.dur)} min` : "", flag: isForgottenSession(e.dur) ? <Tag label="esquecida aberta" tone="brand" /> : "" }))}
            />
          </WhitePanel>
        </View>
      ) : null}
      {recovery.length > 0 ? (
        <View style={{ marginTop: 3 }}>
          <WhitePanel title="Recuperação muscular" right={<MonoLabel>{`Estado em ${fmtDateBR(view.to) ?? ""}`}</MonoLabel>}>
            <Table
              columns={[
                { key: "group", label: "Grupo", flex: 2 },
                { key: "status", label: "Estado", flex: 1.6 },
                { key: "last", label: "Último treino", flex: 1.4, align: "right", mono: true },
              ]}
              rows={recovery.map((r) => ({ group: r.group, status: r.status, last: r.last ? (fmtDateBR(r.last) ?? "") : "" }))}
            />
          </WhitePanel>
        </View>
      ) : null}
      {syncNote || forgotten.length > 0 ? (
        <View style={{ marginTop: SP.md }}>
          <Note>
            <Text>
              {[syncNote, forgotten.length > 0 ? `${forgotten.length === 1 ? "1 sessão passa de 3 horas" : `${forgotten.length} sessões passam de 3 horas`}: provável sessão esquecida aberta no app. Ficam fora da duração média.` : null].filter(present).join(" ")}
            </Text>
          </Note>
        </View>
      ) : null}
    </View>
  );
}

// ============================================================ plano alimentar
export function NutritionSection({ view, index }: { view: PatientReportView; index: string }) {
  const plan = view.plan;
  if (!plan) return null;
  const meals = plan.meals.filter((m) => present(m.name));
  const issues = plan.issues;
  const energy = planEnergy(plan.meals.map((m) => ({ name: m.name, items: null, calories: m.calories })));
  const complete = energy.counted === energy.meals;
  return (
    <View>
      <Section index={index} title="Plano alimentar" desc={`${plan.title ? `${plan.title}. ` : ""}Calorias conforme o plano em uso.`} />
      {meals.length > 0 ? (
        <Mosaic cols={3}>
          <Panel tone="hero" title={complete ? "Energia diária" : "Energia parcial"}>
            <View style={{ marginTop: SP.sm }}>
              <BigNumber value={energy.total == null ? "—" : Math.round(energy.total).toLocaleString("pt-BR")} unit="kcal" size={30} onDark />
            </View>
            <Text style={L({ fontSize: 9.5, fontWeight: 500, color: TOKENS.white, marginTop: 4 }) as never}>
              {complete ? `${energy.meals} ${energy.meals === 1 ? "refeição" : "refeições"} do plano` : `${energy.counted} de ${energy.meals} refeições com calorias`}
            </Text>
          </Panel>
          <Panel tone="gray" span={2}>
            <MonoLabel>Rotina</MonoLabel>
            <View style={{ marginTop: SP.sm }}>
              <Table
                columns={[
                  { key: "time", label: "Hora", flex: 1, mono: true },
                  { key: "name", label: "Refeição", flex: 3 },
                  { key: "kcal", label: "Energia", flex: 1.2, align: "right", mono: true },
                ]}
                rows={meals.map((m) => ({ time: m.time, name: m.name, kcal: m.calories != null && m.calories > 0 ? `${Math.round(m.calories)} kcal` : "" }))}
              />
            </View>
          </Panel>
        </Mosaic>
      ) : null}
      {issues.message ? (
        <View style={{ marginTop: SP.md }}>
          <Note>{issues.message}</Note>
        </View>
      ) : null}
    </View>
  );
}

// ============================================================ linha do tempo e origem dos dados
const LANES: Array<{ kind: PatientReportView["events"][number]["kind"]; label: string }> = [
  { kind: "peso", label: "Peso" },
  { kind: "habitos", label: "Hábitos" },
  { kind: "docs", label: "Planos e docs" },
  { kind: "consulta", label: "Atendimento" },
];
const dayNum = (d: string): number => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 86400000;

export function TimelineSection({ view, index, code, emitted }: { view: PatientReportView; index: string; code: string; emitted: string }) {
  const brand = useBrand();
  const lanes = LANES.filter((l) => view.events.some((e) => e.kind === l.kind));
  if (lanes.length === 0 && view.sources.length === 0) return null;
  const w = CONTENT_W - 28;
  const x0 = 70;
  const span = Math.max(1, dayNum(view.to) - dayNum(view.from));
  const X = (d: string) => x0 + ((dayNum(d) - dayNum(view.from)) / span) * (w - x0 - 6);
  const rowH = 20;
  const H = lanes.length * rowH + 18;
  const months: string[] = [];
  for (let m = new Date(`${mondayOf(view.from)}T00:00:00Z`); m.toISOString().slice(0, 10) <= view.to; m = new Date(m.getTime() + 7 * 86400000)) {
    const iso = m.toISOString().slice(0, 10);
    if (iso.slice(8, 10) <= "07" && iso >= view.from) months.push(iso);
  }
  return (
    <View>
      <Section index={index} title="Linha do tempo" desc="Tudo que foi registrado no app no período." />
      {lanes.length > 0 ? (
        <WhitePanel>
          <Svg width={w} height={H} viewBox={`0 0 ${w} ${H}`}>
            {lanes.map((l, i) => (
              <SvgText key={`t${l.kind}`} x={0} y={i * rowH + 13} style={{ fontFamily: FONT.body, fontSize: 8 }} fill={TOKENS.inverse}>{l.label}</SvgText>
            ))}
            {lanes.map((l, i) => (
              <Line key={`l${l.kind}`} x1={x0} x2={w - 6} y1={i * rowH + 10} y2={i * rowH + 10} stroke={TOKENS.grid} strokeWidth={1} />
            ))}
            {lanes.flatMap((l, i) => view.events.filter((e) => e.kind === l.kind).map((e, k) => <Circle key={`${l.kind}${k}`} cx={X(e.date)} cy={i * rowH + 10} r={2.6} fill={l.kind === "peso" ? TOKENS.inverse : brand.brand} />))}
            {months.map((m) => (
              <SvgText key={m} x={X(m)} y={H - 3} style={{ fontFamily: FONT.mono, fontSize: 6.6 }} fill={TOKENS.muted}>{fmtDayMonth(m) ?? ""}</SvgText>
            ))}
          </Svg>
        </WhitePanel>
      ) : null}
      {view.sources.length > 0 ? (
        <View style={{ marginTop: 3 }}>
          <WhitePanel title="Origem dos dados deste relatório">
            <Table
              columns={[
                { key: "label", label: "Dado", flex: 1.5 },
                { key: "source", label: "Fonte", flex: 2.5 },
                { key: "count", label: "Registros", flex: 1.2, align: "right" },
              ]}
              rows={view.sources.map((s) => ({ label: s.label, source: s.source, count: s.count }))}
            />
            <Text style={L({ fontSize: 7.8, color: TOKENS.muted, marginTop: SP.sm }) as never}>{`Leitura do banco em ${emitted} · ${code}`}</Text>
          </WhitePanel>
        </View>
      ) : null}
    </View>
  );
}
