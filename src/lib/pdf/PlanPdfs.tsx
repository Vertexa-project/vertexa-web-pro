/** PDFs de plano enviados ao app do paciente (redesign P6): treino e plano alimentar com a marca da clínica (logo, nome e cor). */
import { View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import { Chip, Document, EmptyState, Mosaic, Note, Panel, ReportShell, Section, Table, useBrand, type ReportBrand } from "./primitives";
import { Hero, MonoLabel, ReviewNote, WhitePanel } from "./blocks";
import { mealEnergyRange, optionCodes, present, weeklySetsByGroup, workoutReviewIssues } from "./dataRules";
import { FONT, RADIUS, SP, TOKENS } from "./theme";
import { formatReps } from "@/lib/domain/workoutDisplay";
import { planEnergy, planStructureIssues } from "@/lib/domain/planEnergy";
import { formatNumber } from "@/lib/domain/format";
import { isoDateBRText } from "@/lib/domain/patientReminders";

const L = (x: object): never => ({ lineHeight: 1.3, ...x }) as never;

export interface PlanPdfContext {
  brand: ReportBrand;
  clinicName: string;
  patientName: string;
  professionalName: string | null;
  /** AAAA-MM-DD (Brasília) */
  emittedIso: string;
}

export interface WorkoutPdfExercise {
  name: string;
  sets: number | null;
  reps: number | string | null;
  load_kg: number | null;
  rest_seconds: number | null;
  notes: string | null;
  /** Grupos musculares do exercício (rótulos em português), quando o plano os tem. */
  groups?: string[] | null;
}
export interface WorkoutPdfDay {
  letter: string | null;
  name: string;
  minutes: number | null;
  exercises: WorkoutPdfExercise[];
}

const restText = (s: number | null) => (s == null || s <= 0 ? "" : s >= 60 && s % 60 === 0 ? `${s / 60} min` : `${s} s`);
const setsOf = (e: WorkoutPdfExercise): number => (e.sets != null && e.sets > 0 ? e.sets : 0);
const letterOf = (d: WorkoutPdfDay, i: number): string => d.letter ?? String(i + 1);
const nameList = (names: string[]): string => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`);

/** Quadradinho preto com a letra do treino. */
function LetterChip({ letter, brand = false }: { letter: string; brand?: boolean }) {
  const b = useBrand();
  return (
    <View style={{ alignSelf: "flex-start", backgroundColor: brand ? b.brandBg : TOKENS.inverse, borderRadius: RADIUS.sm, paddingVertical: 2, paddingHorizontal: 6, minWidth: 18, alignItems: "center" }}>
      <Text style={L({ fontFamily: FONT.mono, fontWeight: 500, fontSize: 8, color: TOKENS.white })}>{letter}</Text>
    </View>
  );
}

function GroupBars({ groups }: { groups: Array<{ group: string; sets: number }> }) {
  const brand = useBrand();
  const top = Math.max(20, ...groups.map((g) => g.sets));
  const half = Math.ceil(groups.length / 2);
  const col = (list: typeof groups) => (
    <View style={{ flex: 1 }}>
      {list.map((g) => (
        <View key={g.group} style={{ flexDirection: "row", alignItems: "center", marginTop: 3 }}>
          <Text style={L({ width: 62, fontSize: 7.8 })}>{g.group}</Text>
          <View style={{ flex: 1, height: 5, backgroundColor: TOKENS.track, borderRadius: 2.5, overflow: "hidden" }}>
            <View style={{ width: `${Math.min(100, (g.sets / top) * 100)}%`, height: 5, backgroundColor: brand.brand }} />
          </View>
          <Text style={L({ width: 18, fontSize: 7.8, fontFamily: FONT.mono, textAlign: "right" })}>{String(g.sets)}</Text>
        </View>
      ))}
    </View>
  );
  return (
    <Panel tone="gray">
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <MonoLabel>Séries semanais por grupo muscular</MonoLabel>
        <MonoLabel>Faixa de referência 10 a 20 séries</MonoLabel>
      </View>
      <View style={{ flexDirection: "row", marginTop: 3 }}>
        {col(groups.slice(0, half))}
        <View style={{ width: 16 }} />
        {col(groups.slice(half))}
      </View>
    </Panel>
  );
}

function SessionPanel({ d, i }: { d: WorkoutPdfDay; i: number }) {
  const sets = d.exercises.reduce((a, e) => a + setsOf(e), 0);
  return (
    <View style={{ marginTop: i === 0 ? 0 : 3 }}>
      <WhitePanel>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: SP.sm }} wrap={false}>
          <View style={{ flexDirection: "row", alignItems: "center", flex: 1 }}>
            <LetterChip letter={letterOf(d, i)} brand />
            <View style={{ marginLeft: SP.md, flex: 1 }}>
              <Text style={L({ fontSize: 11 })}>{d.name}</Text>
              <MonoLabel>{[`Dia ${i + 1}`, sets > 0 ? `${sets} séries` : null, d.minutes ? `${d.minutes} min` : null].filter(present).join(" · ")}</MonoLabel>
            </View>
          </View>
          <Chip label="Animações no app" tone="black" />
        </View>
        <Table
          columns={[
            { key: "n", label: "", flex: 0.35, mono: true },
            { key: "ex", label: "Exercício", flex: 3.4 },
            { key: "sr", label: "Séries × reps", flex: 1.2, align: "right", mono: true },
            { key: "ld", label: "Carga", flex: 1, align: "right", mono: true },
            { key: "rt", label: "Pausa", flex: 0.9, align: "right", mono: true },
          ]}
          rows={d.exercises.map((e, k) => ({
            n: String(k + 1).padStart(2, "0"),
            ex: (
              <View>
                <Text style={L({ fontSize: 8.8, fontWeight: 500 })}>{e.name}</Text>
                {(e.groups ?? []).length > 0 ? <Text style={L({ fontSize: 7, color: TOKENS.muted })}>{(e.groups ?? []).join(" · ")}</Text> : null}
                {e.notes?.trim() ? <Text style={L({ fontSize: 7.6, color: TOKENS.muted })}>{e.notes.trim()}</Text> : null}
              </View>
            ),
            sr: [e.sets != null && e.sets > 0 ? formatNumber(e.sets, 0) : "", formatReps(e.reps) ?? ""].filter(Boolean).join(" × "),
            // carga em branco (linha) para o paciente anotar; com carga cadastrada, o valor
            ld: e.load_kg != null && e.load_kg > 0 ? `${formatNumber(e.load_kg, 1)} kg` : e.sets != null && e.sets > 0 ? "_____" : "",
            rt: restText(e.rest_seconds),
          }))}
        />
      </WhitePanel>
    </View>
  );
}

export function WorkoutPlanPdf({ ctx, title, goal, days }: { ctx: PlanPdfContext; title: string; goal: string | null; days: WorkoutPdfDay[] }) {
  const n = days.length;
  const exercises = days.reduce((a, d) => a + d.exercises.length, 0);
  const sets = days.reduce((a, d) => a + d.exercises.reduce((s, e) => s + setsOf(e), 0), 0);
  const groups = weeklySetsByGroup(days);
  const issues = workoutReviewIssues(days);
  const letters = days.map(letterOf);
  const emitted = isoDateBRText(ctx.emittedIso);
  const pairs: Array<Array<{ d: WorkoutPdfDay; i: number }>> = [];
  days.forEach((d, i) => {
    if (i % 2 === 0) pairs.push([]);
    pairs[pairs.length - 1]!.push({ d, i });
  });
  return (
    <Document title={`Treino · ${ctx.patientName}`} author={ctx.clinicName} subject="Plano de treino" creator="VERTEXA">
      <ReportShell
        brand={ctx.brand}
        eyebrow="Plano de treino"
        patientName={ctx.patientName}
        identity={[
          { label: "Profissional", value: ctx.professionalName ?? "" },
          { label: "Clínica", value: ctx.clinicName },
          { label: "Dias de treino", value: n > 0 ? `${n} por semana` : "" },
          { label: "Emitido em", value: emitted },
        ]}
        clinicName={ctx.clinicName}
        emittedAt={emitted}
        professional={ctx.professionalName}
        footerLabel="Plano de treino"
        heroNode={
          <Hero
            variant="plain"
            chip={`Plano de treino · ${n} ${n === 1 ? "sessão" : "sessões"}`}
            title={ctx.patientName}
            subtitle={`${[title, goal].filter(present).join(" · ")}. ${n > 0 ? `Divisão em ${n} ${n === 1 ? "sessão" : "sessões"} (${letters.join(" ")}). ` : ""}Animação de cada exercício disponível no app.`}
            side={
              n > 0 ? (
                <View style={{ backgroundColor: TOKENS.white, borderRadius: RADIUS.md, borderWidth: 1, borderColor: TOKENS.line, padding: 11, width: 170 }}>
                  <MonoLabel>Semana de treino</MonoLabel>
                  <View style={{ flexDirection: "row", marginTop: SP.sm }}>
                    {letters.slice(0, 7).map((l, i) => (
                      <View key={i} style={{ marginRight: 4 }}>
                        <LetterChip letter={l} />
                      </View>
                    ))}
                  </View>
                  <Text style={L({ fontSize: 7.4, color: TOKENS.muted, marginTop: SP.sm })}>Qualquer dia da semana pode ser usado.</Text>
                </View>
              ) : null
            }
          />
        }
      >
        {n === 0 ? <EmptyState text="Plano sem treinos." /> : null}
        {n > 0 ? (
          <View style={{ marginTop: SP.lg }}>
            <Mosaic cols={4}>
              <Panel tone="hero" title="Sessões / semana">
                <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: 26, color: TOKENS.white, marginTop: 4 })}>{String(n)}</Text>
              </Panel>
              <Panel tone="gray" label="Exercícios">
                <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: 26, marginTop: 4 })}>{String(exercises)}</Text>
              </Panel>
              {sets > 0 ? (
                <Panel tone="gray" label="Séries / semana">
                  <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: 26, marginTop: 4 })}>{String(sets)}</Text>
                </Panel>
              ) : null}
              {groups.length > 0 ? (
                <Panel tone="gray" label="Grupos musculares">
                  <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: 26, marginTop: 4 })}>{String(groups.length)}</Text>
                </Panel>
              ) : null}
            </Mosaic>
            <Section index="01 · Estrutura" title="Divisão semanal" desc="Cada letra é uma sessão. A ordem importa mais que o dia exato." />
            <Mosaic cols={2}>
              {days.map((d, i) => {
                const s = d.exercises.reduce((a, e) => a + setsOf(e), 0);
                return (
                  <Panel key={i} tone="gray">
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                      <LetterChip letter={letterOf(d, i)} />
                      <MonoLabel>{`Dia ${i + 1}`}</MonoLabel>
                    </View>
                    <Text style={L({ fontSize: 9.4, fontWeight: 500, marginTop: 6 })}>{d.name}</Text>
                    <Text style={L({ fontSize: 7.8, color: TOKENS.muted })}>{[`${d.exercises.length} ${d.exercises.length === 1 ? "exercício" : "exercícios"}`, s > 0 ? `${s} séries` : null].filter(present).join(" · ")}</Text>
                  </Panel>
                );
              })}
            </Mosaic>
            {groups.length > 0 ? (
              <View style={{ marginTop: 3 }}>
                <GroupBars groups={groups} />
              </View>
            ) : null}
          </View>
        ) : null}
        {pairs.map((pair, pi) => (
          <View key={pi} break>
            <Section index={`${String(pi + 2).padStart(2, "0")} · Sessões`} title={`Treinos ${nameList(pair.map(({ d, i }) => letterOf(d, i)))}`} desc="Carga: anote no app a cada sessão. Aumente quando completar todas as repetições com boa técnica." />
            {pair.map(({ d, i }) => (
              <SessionPanel key={i} d={d} i={i} />
            ))}
            {pi === pairs.length - 1 && issues.length > 0 ? (
              <View style={{ marginTop: SP.lg }}>
                <ReviewNote items={issues} />
              </View>
            ) : null}
          </View>
        ))}
      </ReportShell>
    </Document>
  );
}

export interface NutritionPdfMeal {
  time: string | null;
  name: string | null;
  items: string[];
  calories: number | null;
  options: Array<{ items: string[]; calories: number | null }>;
}

const kcalRange = (r: { min: number; max: number } | null): string => (r ? (Math.round(r.min) === Math.round(r.max) ? `${formatNumber(r.min, 0)} kcal` : `${formatNumber(r.min, 0)} a ${formatNumber(r.max, 0)} kcal`) : "");

export function NutritionPlanPdf({ ctx, title, meals }: { ctx: PlanPdfContext; title: string; meals: NutritionPdfMeal[] }) {
  const energy = planEnergy(meals);
  const range = mealEnergyRange(meals);
  const codes = optionCodes(meals.map((m) => m.name));
  const optionCount = meals.reduce((a, m) => a + 1 + m.options.length, 0);
  const hasOptions = meals.some((m) => m.options.length > 0);
  const structure = planStructureIssues(meals);
  const emitted = isoDateBRText(ctx.emittedIso);
  const complete = energy.total != null && energy.counted === energy.meals;
  const groups: NutritionPdfMeal[][] = [];
  meals.forEach((m, i) => {
    if (i % 2 === 0) groups.push([]);
    groups[groups.length - 1]!.push(m);
  });
  return (
    <Document title={`Plano alimentar · ${ctx.patientName}`} author={ctx.clinicName} subject="Plano alimentar" creator="VERTEXA">
      <ReportShell
        brand={ctx.brand}
        eyebrow="Plano alimentar"
        patientName={ctx.patientName}
        identity={[
          { label: "Profissional", value: ctx.professionalName ?? "" },
          { label: "Clínica", value: ctx.clinicName },
          { label: "Refeições", value: meals.length > 0 ? `${meals.length} por dia` : "" },
          { label: "Emitido em", value: emitted },
        ]}
        clinicName={ctx.clinicName}
        emittedAt={emitted}
        professional={ctx.professionalName}
        footerLabel="Plano alimentar"
        heroNode={
          <Hero
            variant="plain"
            chip={`Plano alimentar · ${meals.length} ${meals.length === 1 ? "refeição" : "refeições"}`}
            title={ctx.patientName}
            subtitle={hasOptions ? `${title}. Escolha uma opção por refeição. As opções de cada refeição são equivalentes, então dá para variar sem sair do plano.` : `${title}. Siga as refeições do plano nos horários indicados.`}
            side={
              energy.total != null ? (
                <View style={{ backgroundColor: TOKENS.white, borderRadius: RADIUS.md, borderWidth: 1, borderColor: TOKENS.line, padding: 11, width: 170 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                    <MonoLabel>{complete ? "Energia diária" : "Energia parcial"}</MonoLabel>
                    <Chip label="Estimada" tone="black" />
                  </View>
                  <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: 28, marginTop: 4 })}>
                    {formatNumber(energy.total, 0)}
                    <Text style={{ fontSize: 10, color: TOKENS.muted }}> kcal</Text>
                  </Text>
                  {!complete ? <Text style={L({ fontSize: 7.4, color: TOKENS.muted })}>{`${energy.counted} de ${energy.meals} refeições com calorias`}</Text> : null}
                </View>
              ) : null
            }
          />
        }
      >
        {meals.length === 0 ? <EmptyState text="Plano sem refeições." /> : null}
        {meals.length > 0 ? (
          <View style={{ marginTop: SP.lg }}>
            <Mosaic cols={3}>
              {range.dayMin != null && range.dayMax != null ? (
                <Panel tone="hero" title="Faixa diária">
                  <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: 22, color: TOKENS.white, marginTop: 4 })}>{range.dayMin === range.dayMax ? formatNumber(range.dayMin, 0) : `${formatNumber(range.dayMin, 0)} a ${formatNumber(range.dayMax, 0)}`}</Text>
                  <Text style={L({ fontSize: 9.5, fontWeight: 500, color: TOKENS.white })}>{hasOptions ? "kcal conforme as escolhas" : "kcal por dia"}</Text>
                </Panel>
              ) : null}
              <Panel tone="gray" label="Refeições">
                <Text style={L({ fontFamily: FONT.body, fontWeight: 300, fontSize: 26, marginTop: 4 })}>{String(meals.length)}</Text>
                {hasOptions ? <Text style={L({ fontSize: 7.8, color: TOKENS.muted })}>{`${optionCount} opções no total`}</Text> : null}
              </Panel>
            </Mosaic>
            <Section index="01 · Rotina" title="Seu dia alimentar" desc="Horários de referência. Ajuste à sua rotina mantendo intervalos de 3 a 4 horas." />
            <WhitePanel>
              <Table
                columns={[
                  { key: "hr", label: "Hora", flex: 0.8, mono: true },
                  { key: "rf", label: "Refeição", flex: 3.2 },
                  { key: "kc", label: "Energia", flex: 1.6, align: "right", mono: true },
                ]}
                rows={meals.map((m, i) => ({
                  hr: m.time ?? "",
                  rf: (
                    <View>
                      <Text style={L({ fontSize: 9, fontWeight: 500 })}>{m.name ?? "Refeição"}</Text>
                      {m.options.length > 0 ? <Text style={L({ fontSize: 7.6, color: TOKENS.muted })}>{`Opções ${Array.from({ length: m.options.length + 1 }, (_, k) => `${codes[i]}${k + 1}`).join(", ")}`}</Text> : null}
                    </View>
                  ),
                  kc: kcalRange(range.perMeal[i] ?? null),
                }))}
              />
            </WhitePanel>
            {hasOptions ? (
              <View style={{ marginTop: 3 }}>
                <Mosaic cols={1}>
                  <Panel tone="gray" label="Regra 1">
                    <Text style={L({ fontSize: 9, fontWeight: 500, marginTop: 3 })}>Uma opção por refeição</Text>
                    <Text style={L({ fontSize: 7.8, color: TOKENS.muted })}>Não some duas opções da mesma refeição.</Text>
                  </Panel>
                </Mosaic>
              </View>
            ) : null}
            {structure.length > 0 ? (
              <View style={{ marginTop: SP.md }}>
                <ReviewNote items={structure} />
              </View>
            ) : null}
          </View>
        ) : null}
        {groups.map((g, gi) => (
          <View key={gi} break>
            <Section index={`${String(gi + 2).padStart(2, "0")} · ${nameList(g.map((m) => m.name ?? "Refeição"))}`} title="Opções por refeição" desc="Valores aproximados de energia (kcal) por opção." />
            {g.map((m, mi) => {
              const idx = gi * 2 + mi;
              const opts = [{ items: m.items, calories: m.calories }, ...m.options];
              return (
                <View key={mi} style={{ marginTop: mi === 0 ? 0 : 3 }}>
                  <WhitePanel>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: SP.sm }} wrap={false}>
                      <View style={{ flexDirection: "row", alignItems: "center" }}>
                        {present(m.time) ? <Chip label={m.time ?? ""} tone="brand" /> : null}
                        <Text style={L({ fontSize: 11, marginLeft: SP.sm })}>{m.name ?? "Refeição"}</Text>
                      </View>
                      <MonoLabel>{kcalRange(range.perMeal[idx] ?? null)}</MonoLabel>
                    </View>
                    {opts.map((o, oi) => (
                      <View key={oi} style={{ flexDirection: "row", paddingVertical: 5, borderTopWidth: 1, borderTopColor: TOKENS.line }} wrap={false}>
                        <View style={{ width: 26 }}>
                          <View style={{ alignSelf: "flex-start", backgroundColor: TOKENS.inverse, borderRadius: RADIUS.sm, paddingVertical: 2, paddingHorizontal: 5 }}>
                            <Text style={L({ fontFamily: FONT.mono, fontSize: 6.8, color: TOKENS.white })}>{`${codes[idx]}${oi + 1}`}</Text>
                          </View>
                        </View>
                        <Text style={L({ flex: 1, fontSize: 8.4 })}>{o.items.join(" · ")}</Text>
                        {o.calories != null && o.calories > 0 ? <Text style={L({ width: 60, textAlign: "right", fontFamily: FONT.mono, fontSize: 8 })}>{`${formatNumber(o.calories, 0)} kcal`}</Text> : null}
                      </View>
                    ))}
                  </WhitePanel>
                </View>
              );
            })}
            {gi === groups.length - 1 && !complete && energy.total != null ? (
              <View style={{ marginTop: SP.md }}>
                <Note>{`Total parcial: ${formatNumber(energy.total, 0)} kcal (${energy.counted} de ${energy.meals} refeições com calorias).`}</Note>
              </View>
            ) : null}
          </View>
        ))}
      </ReportShell>
    </Document>
  );
}
