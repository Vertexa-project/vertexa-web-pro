/**
 * PDF do plano de consulta e retorno (#3428 C15), no desenho do documento da clínica: capa e páginas com título que diz a
 * conclusão. Todo texto de dado vem das `sections` aprovadas na tela; o que foi reescrito à mão sai como está.
 * Blocos na cor da clínica: a capa e o peso, na página 2.
 */
import { Fragment, type ReactNode } from "react";
import { View } from "@react-pdf/renderer";

import { Block, Metrics, Small } from "./analysis/blocks";
import { MonoLabel } from "./blocks";
import { docCode } from "./dataRules";
import type { PlanPdfContext } from "./PlanPdfs";
import { Text } from "./pdfText";
import { Document, Mosaic, Note, PageShell, Panel, Section, useBrand, type ReportBrand } from "./primitives";
import { RADIUS, TOKENS } from "./theme";
import { NO_RECORD } from "@/lib/domain/analysis/delta";
import * as L from "@/lib/domain/carePlan/layout";
import type { ModuleKey, Moment, PrintedSection, RoutineKind } from "@/lib/domain/carePlan/types";
import { isoDateBRText } from "@/lib/domain/patientReminders";
import { milestoneRows, type ReportMilestone } from "@/lib/domain/returnReport";

const firstName = (full: string): string => full.trim().split(/\s+/)[0] ?? full;
const text = { fontSize: 9, lineHeight: 1.4 } as const;
const card = { backgroundColor: TOKENS.white, borderRadius: RADIUS.md, paddingVertical: 8, paddingHorizontal: 10 } as const;
const short = (iso: string) => isoDateBRText(iso).slice(0, 5);

/** Linhas como vieram (texto do profissional inclusive), num painel branco. Vazio = "não registrado". */
function Lines({ lines, title }: { lines: string[]; title?: string }) {
  return (
    <View style={{ ...card, paddingVertical: 4, marginBottom: 4 }}>
      {title ? <View style={{ paddingTop: 3 }}><MonoLabel>{title}</MonoLabel></View> : null}
      {(lines.length ? lines : [NO_RECORD]).map((l, i) => (
        <View key={i} wrap={false} style={{ paddingVertical: 3, borderTopWidth: i ? 1 : 0, borderTopColor: TOKENS.line }}>
          <Text style={text}>{l}</Text>
        </View>
      ))}
    </View>
  );
}

/** Número, título e o primeiro bloco ficam juntos: título nunca sobra no pé da página. */
function Head({ n, label, title, children }: { n: number; label: string; title: string; children: ReactNode }) {
  return (
    <View wrap={false}>
      <Section index={`${String(n).padStart(2, "0")} · ${label}`} title={title} />
      {children}
    </View>
  );
}

interface Part { id: string; label: string; render: (n: number) => ReactNode }

// ───────────────────────── 1 · onde você está e prioridades
function startPart(body?: PrintedSection, priorities?: PrintedSection, dx?: PrintedSection): Part {
  const auto = body && !body.edited ? L.highlights(body.lines).numbers : null;
  const weight = auto?.find((x) => x.key === "peso")?.value ?? null;
  const items = priorities?.lines ?? [];
  const top = body?.edited
    ? <Lines title="Composição corporal" lines={body.lines} />
    : auto
      ? <Metrics size={20} items={auto.map((x) => ({ key: x.key, label: x.label, value: x.value ?? NO_RECORD, change: x.detail, highlight: x.key === "peso" && x.value != null }))} />
      : null;
  return {
    id: "onde",
    label: "Onde você está e prioridades",
    render: (n) => (
      <Fragment>
        <Head n={n} label="Onde você está" title={body?.edited || priorities?.edited ? "Onde você está e o que vamos priorizar" : L.startTitle(weight, Math.min(4, items.length))}>
          {top}
        </Head>
        {priorities?.edited || !items.length ? (
          <Block title="Prioridades até o retorno"><Lines lines={items} /></Block>
        ) : (
          <View style={{ marginTop: 9 }}>
            <Text style={{ fontSize: 10.5, fontWeight: 600, lineHeight: 1.3, marginBottom: 4 }}>Prioridades até o retorno</Text>
            {items.map((p, i) => (
              // as 4 primeiras em destaque; as demais continuam na lista, nada registrado se perde
              <View key={i} wrap={false} style={{ ...card, flexDirection: "row", marginBottom: 3 }}>
                <Text style={{ fontSize: i < 4 ? 15 : 9, fontWeight: 300, lineHeight: 1.2, width: 22 }}>{String(i + 1)}</Text>
                <Text style={{ ...text, flex: 1, paddingTop: 2 }}>{p}</Text>
              </View>
            ))}
          </View>
        )}
        {dx ? <Block title="Diagnósticos e hipóteses"><Lines lines={dx.lines} /></Block> : null}
      </Fragment>
    ),
  };
}

// ───────────────────────── 2 · treino
function WorkoutCards({ cards, focus }: { cards: L.WorkoutCard[]; focus: number[] }) {
  const brand = useBrand();
  const rows: L.WorkoutCard[][] = [];
  for (let i = 0; i < cards.length; i += 3) rows.push(cards.slice(i, i + 3));
  return (
    <View>
      {rows.map((row, r) => (
        <View key={r} wrap={false} style={{ flexDirection: "row", marginHorizontal: -1.5, marginBottom: 3 }}>
          {[0, 1, 2].map((i) => {
            const c = row[i];
            if (!c) return <View key={i} style={{ flex: 1, marginHorizontal: 1.5 }} />;
            const missing = focus.includes(c.line);
            return (
              <View key={i} style={{ ...card, flex: 1, marginHorizontal: 1.5, borderWidth: 1.5, borderColor: missing ? brand.brand : TOKENS.white }}>
                <Text style={{ fontSize: 18, fontWeight: 300, lineHeight: 1.2 }}>{c.letter || "Treino"}</Text>
                <Text style={text}>{c.group}</Text>
                <Small>{c.count ?? "exercícios não registrados"}</Small>
                {missing ? <Text style={{ fontSize: 7.6, fontWeight: 600, lineHeight: 1.35, color: brand.brandInk }}>Foco: sem registro</Text> : null}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function workoutPart(training?: PrintedSection, cardio?: PrintedSection): Part {
  const auto = training && !training.edited ? L.workoutCards(training.lines) : null;
  const title = training?.edited ? "Seu treino até o retorno" : L.workoutTitle(auto?.cards ?? [], training?.focus, training?.since);
  const week = [...(auto?.others ?? []), ...(cardio?.edited ? [] : cardio?.lines ?? [])];
  return {
    id: "treino",
    label: "Seu treino",
    render: (n) => (
      <Fragment>
        <Head n={n} label="Seu treino" title={title}>
          {auto?.plan ? <Text style={{ ...text, marginBottom: 4 }}>{auto.plan}</Text> : null}
          {auto?.cards.length ? <WorkoutCards cards={auto.cards.slice(0, 3)} focus={training?.focus ?? []} /> : null}
        </Head>
        {auto && auto.cards.length > 3 ? <WorkoutCards cards={auto.cards.slice(3)} focus={training?.focus ?? []} /> : null}
        {training?.edited ? <Lines lines={training.lines} /> : null}
        {training && !training.edited && !training.lines.length ? <Lines lines={[]} /> : null}
        {cardio?.edited ? <Block title="Cardio e mobilidade"><Lines lines={cardio.lines} /></Block> : null}
        {week.length || (cardio && !cardio.edited) ? <Block title="Cardio e mobilidade: meta da semana"><Lines lines={week} /></Block> : null}
      </Fragment>
    ),
  };
}

// ───────────────────────── 3 · alimentação
function MealRow({ meal }: { meal: L.Meal }) {
  return (
    <View wrap={false} style={{ ...card, flexDirection: "row", marginBottom: 3 }}>
      <View style={{ width: 92, paddingRight: 6 }}>
        <Text style={{ ...text, fontWeight: 600 }}>{meal.name}</Text>
        <Small>{meal.time ?? "horário não registrado"}</Small>
      </View>
      <Text style={{ ...text, flex: 1, paddingRight: 8 }}>{meal.content || `Conteúdo ${NO_RECORD}`}</Text>
      <Text style={{ ...text, width: 70, textAlign: "right" }}>{meal.kcal ?? "kcal não registrada"}</Text>
    </View>
  );
}

function foodPart(food: PrintedSection, body?: PrintedSection): Part {
  const auto = food.edited ? null : L.meals(food.lines);
  const rest = body && !body.edited ? body.lines.find((l) => l.startsWith("Gasto em repouso: ")) : undefined;
  return {
    id: "alimentacao",
    label: "Sua alimentação",
    render: (n) => (
      <Fragment>
        <Head n={n} label="Sua alimentação" title={auto ? L.foodTitle(auto.meals, auto.total) : "Sua alimentação até o retorno"}>
          {auto?.meals.length ? (
            <View style={{ marginBottom: 5 }}>
              <Metrics size={15} items={[
                { key: "plano", label: "Energia do plano (soma das refeições)", value: auto.total ?? NO_RECORD, change: auto.plan },
                ...(rest ? [{ key: "tmb", label: "Estimativa da bio: gasto em repouso (TMB)", value: rest.replace(/^Gasto em repouso: /, "").replace(/ \(.*$/, ""), change: /\((.+)\)$/.exec(rest)?.[1]?.replace(/^avaliação de/, "bio de") ?? null }] : []),
              ]} />
            </View>
          ) : null}
          {auto?.meals[0] ? <MealRow meal={auto.meals[0]} /> : null}
        </Head>
        {auto ? auto.meals.slice(1).map((m, i) => <MealRow key={i} meal={m} />) : <Lines lines={food.lines} />}
        {auto && !auto.meals.length ? <Lines lines={food.lines} /> : null}
      </Fragment>
    ),
  };
}

// ───────────────────────── 4 · suplementos e medicamentos
const COLUMNS: Array<[Moment, string]> = [["manha", "Manhã"], ["pretreino", "Antes do treino"], ["refeicoes", "Refeições"], ["noite", "Noite"]];

function Item({ line }: { line: string }) {
  const at = line.indexOf(": ");
  return (
    <View wrap={false} style={{ marginTop: 5 }}>
      <Text style={{ ...text, fontWeight: 600 }}>{at < 0 ? line : line.slice(0, at)}</Text>
      {at < 0 ? <Small>dose não registrada</Small> : <Text style={{ fontSize: 8.4, lineHeight: 1.35 }}>{line.slice(at + 2)}</Text>}
    </View>
  );
}

function prescriptionPart(sections: PrintedSection[]): Part {
  const auto = sections.filter((s) => !s.edited);
  const items = auto.flatMap((s) => s.lines.map((line, i) => ({ line, moments: s.moments?.[i] ?? [] })));
  const undated = items.filter((x) => !x.moments.length);
  const other = items.filter((x) => x.moments.includes("outro"));
  const typed = sections.filter((s) => s.edited);
  const empty = auto.filter((s) => !s.lines.length);
  const columns = items.some((x) => x.moments.some((m) => m !== "outro"));
  return {
    id: "suplementos",
    label: "Suplementos e medicamentos",
    render: (n) => (
      <Fragment>
        <Head n={n} label="Suplementos e medicamentos" title={typed.length ? "Como usar até o retorno" : L.prescriptionTitle(items.length, undated.length)}>
          {columns ? (
            <View style={{ flexDirection: "row", marginHorizontal: -1.5 }}>
              {COLUMNS.map(([key, label]) => {
                const mine = items.filter((x) => x.moments.includes(key));
                return (
                  <View key={key} style={{ ...card, flex: 1, marginHorizontal: 1.5, paddingHorizontal: 8 }}>
                    <MonoLabel>{label}</MonoLabel>
                    {mine.length ? mine.map((x, i) => <Item key={i} line={x.line} />) : <View style={{ marginTop: 5 }}><Small>{typed.length ? "ver o texto abaixo" : "nada registrado"}</Small></View>}
                  </View>
                );
              })}
            </View>
          ) : null}
        </Head>
        {other.length ? <Block title="Outro momento"><Lines lines={other.map((x) => x.line)} /></Block> : null}
        {undated.length ? <Block title="Sem horário definido"><Lines lines={undated.map((x) => x.line)} /></Block> : null}
        {typed.map((s) => <Block key={s.key} title={s.title}><Lines lines={s.lines} /></Block>)}
        {empty.map((s) => <View key={s.key} style={{ marginTop: 5 }}><Small>{`${s.title}: ${NO_RECORD}`}</Small></View>)}
        <View wrap={false} style={{ marginTop: 6 }}>
          <Note>Siga a receita quando ela indicar outra dose ou outro horário. Este plano não substitui pedidos e receitas emitidos à parte.</Note>
        </View>
      </Fragment>
    ),
  };
}

// ───────────────────────── módulos opcionais
function optionalPart(s: PrintedSection, lines: string[]): Part {
  const title = s.key === "exames" && !s.edited ? L.examsTitle(lines) : s.title;
  return {
    id: s.key,
    label: s.title,
    render: (n) => (
      <Fragment>
        <Head n={n} label={s.title} title={title}>
          <Lines lines={lines.slice(0, 4)} />
        </Head>
        {lines.length > 4 ? <Lines lines={lines.slice(4)} /> : null}
      </Fragment>
    ),
  };
}

// ───────────────────────── 5 · semana a semana
function Slot({ slot }: { slot: L.WeekSlot }) {
  const fg = slot.isReturn ? { color: TOKENS.white } : {};
  return (
    <View wrap={false} style={{ ...card, flexDirection: "row", marginBottom: 3, backgroundColor: slot.isReturn ? TOKENS.inverse : TOKENS.white }}>
      <View style={{ width: 112, paddingRight: 6 }}>
        <Text style={{ fontSize: 11, lineHeight: 1.3, ...fg }}>{slot.label}</Text>
        <Text style={{ fontSize: 7.6, lineHeight: 1.35, color: slot.isReturn ? TOKENS.white : TOKENS.muted }}>{slot.from === slot.to ? short(slot.from) : `${short(slot.from)} a ${short(slot.to)}`}</Text>
      </View>
      <View style={{ flex: 1 }}>
        {slot.tasks.length
          ? slot.tasks.map((t, i) => <Text key={i} style={{ ...text, ...fg }}>{`${short(t.iso)} · ${t.text}`}</Text>)
          : <Text style={{ ...text, color: slot.isReturn ? TOKENS.white : TOKENS.muted }}>Sem tarefa com data registrada.</Text>}
      </View>
    </View>
  );
}

const TEAM = "Fale com a equipe se tiver dúvida sobre o plano, sentir mal-estar ou um efeito que não esperava, não conseguir seguir alguma parte ou precisar remarcar. Em uma urgência, procure atendimento sem esperar o retorno.";

function weeksPart(s: PrintedSection | undefined, milestones: ReportMilestone[], today: string): Part {
  const rows = milestoneRows(milestones, today);
  const back = rows.find((r) => r.what === "Consulta de retorno");
  const { dated, undated } = L.splitTasks(s && !s.edited ? s.lines : []);
  const marks = rows.map((r) => ({ iso: r.dueIso, text: r.what }));
  const { slots, later } = L.planWeeks(today, back?.dueIso ?? null, [...dated, ...marks]);
  return {
    id: "semanas",
    label: "Semana a semana até o retorno",
    render: (n) => (
      <Fragment>
        <Head n={n} label="Semana a semana" title={L.returnTitle(back?.date ?? null, back?.when ?? null)}>
          {slots[0] ? <Slot slot={slots[0]} /> : null}
        </Head>
        {slots.slice(1).map((x) => <Slot key={x.label} slot={x} />)}
        {later.length ? <Block title="Depois do retorno"><Lines lines={later.map((t) => `${isoDateBRText(t.iso)} · ${t.text}`)} /></Block> : null}
        {s?.edited ? <Block title="Cronograma e pendências"><Lines lines={s.lines} /></Block> : undated.length ? <Block title="Pendências"><Lines lines={undated} /></Block> : null}
        <View wrap={false} style={{ marginTop: 9 }}>
          <Panel tone="gray" title="Quando falar com a equipe">
            <Text style={{ ...text, marginTop: 3 }}>{TEAM}</Text>
          </Panel>
        </View>
      </Fragment>
    ),
  };
}

// ───────────────────────── 6 · seu dia
const KIND_LABEL: Record<RoutineKind, string> = { treino: "Treino", medicamento: "Medicamento e suplemento", habito: "Comida e hábito" };

function Dot({ kind }: { kind: RoutineKind }) {
  const brand = useBrand();
  const color = kind === "treino" ? brand.brand : kind === "medicamento" ? TOKENS.inverse : TOKENS.faint;
  return <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color, marginRight: 7, marginTop: 3 }} />;
}

function DayRow({ line, kind, plain }: { line: string; kind: RoutineKind; plain: boolean }) {
  const at = plain ? -1 : line.indexOf(" · ");
  return (
    <View wrap={false} style={{ ...card, paddingVertical: 4, flexDirection: "row", marginBottom: 2 }}>
      {plain ? null : <Text style={{ ...text, width: 88, paddingRight: 6, fontWeight: 600 }}>{at < 0 ? "" : line.slice(0, at)}</Text>}
      {plain ? null : <Dot kind={kind} />}
      <Text style={{ ...text, flex: 1 }}>{at < 0 ? line : line.slice(at + 3)}</Text>
    </View>
  );
}

function dayPart(s: PrintedSection, closing: ReactNode): Part {
  const rows = s.lines.map((line, i) => <DayRow key={i} line={line} kind={s.kinds?.[i] ?? "habito"} plain={s.edited === true} />);
  const timed = s.lines.filter((l) => /^\d{1,2}[:h]\d{2} · /.test(l)).length;
  const legend = s.edited || !s.lines.length ? null : (
    <View style={{ flexDirection: "row", marginBottom: 5 }}>
      {(Object.keys(KIND_LABEL) as RoutineKind[]).map((k) => (
        <View key={k} style={{ flexDirection: "row", marginRight: 12 }}><Dot kind={k} /><Small>{KIND_LABEL[k]}</Small></View>
      ))}
    </View>
  );
  const head = (n: number) => (
    <View>
      <Section index={`${String(n).padStart(2, "0")} · Seu dia em uma página`} title={s.edited ? "Seu dia em uma página" : L.dayTitle(timed)} />
      {legend}
    </View>
  );
  return {
    id: "rotina",
    label: "Seu dia em uma página",
    // cabe numa página: vai inteira; maior que isso, corre e a assinatura segue com as últimas linhas
    render: (n) => s.lines.length <= 24 ? (
      <View wrap={false}>
        {head(n)}
        {s.lines.length ? rows : <Lines lines={[]} />}
        {closing}
      </View>
    ) : (
      <Fragment>
        <View wrap={false}>{head(n)}{rows.slice(0, 3)}</View>
        {rows.slice(3, -3)}
        <View wrap={false}>{rows.slice(-3)}{closing}</View>
      </Fragment>
    ),
  };
}

// ───────────────────────── capa
function Cover({ name, summary, back, goal, team }: { name: string; summary: string[]; back: { date: string; when: string } | null; goal: string[]; team: string[] }) {
  const brand = useBrand();
  const spoken = summary.map((x) => x.toLowerCase());
  const phrase = spoken.length
    ? `Neste documento: ${spoken.length < 2 ? spoken[0] : `${spoken.slice(0, -1).join(", ")} e ${spoken[spoken.length - 1]}`}.`
    : "O que vamos fazer até a próxima revisão.";
  // objetivo comprido ganha a largura toda; a capa encolhe o bloco para caber numa página
  const long = goal.join(" ").length > 110;
  const objective = (
    <Panel label="Objetivo">
      {(goal.length ? goal : [NO_RECORD]).map((l, i) => <Text key={i} style={{ fontSize: long ? 9 : 10, lineHeight: 1.4, marginTop: 4 }}>{l}</Text>)}
    </Panel>
  );
  return (
    <View>
      <View style={{ backgroundColor: brand.brandBg, borderRadius: RADIUS.xl, minHeight: long ? 130 : 220, justifyContent: "flex-end", paddingHorizontal: 24, paddingVertical: 22 }}>
        <Text style={{ fontSize: 38, fontWeight: 300, lineHeight: 1.1, color: TOKENS.white }}>{`${name}, seu plano até o retorno.`}</Text>
        <Text style={{ fontSize: 10.5, fontWeight: 500, lineHeight: 1.45, color: TOKENS.white, marginTop: 10, maxWidth: 420 }}>{phrase}</Text>
      </View>
      <View style={{ ...card, marginTop: 8, paddingHorizontal: 16 }}>
        <MonoLabel>Sumário</MonoLabel>
        {summary.map((x, i) => (
          <View key={x} wrap={false} style={{ flexDirection: "row", paddingVertical: long ? 3 : 7, borderTopWidth: i ? 1 : 0, borderTopColor: TOKENS.line }}>
            <Text style={{ fontSize: 12, fontWeight: 300, lineHeight: 1.3, width: 30 }}>{String(i + 1).padStart(2, "0")}</Text>
            <Text style={{ fontSize: 12, lineHeight: 1.3, flex: 1 }}>{x}</Text>
          </View>
        ))}
      </View>
      <View style={{ marginTop: 8 }}>
        <Mosaic cols={long ? 2 : 3}>
          <Panel label="Retorno">
            <Text style={{ fontSize: back ? 20 : 10, fontWeight: back ? 300 : 400, lineHeight: 1.3, marginTop: 4 }}>{back?.date ?? NO_RECORD}</Text>
            {back ? <Small>{back.when.toLowerCase()}</Small> : null}
          </Panel>
          {long ? null : objective}
          <Panel label="Equipe">
            {team.map((l, i) => <Text key={i} style={{ fontSize: i ? 8.4 : 10, lineHeight: 1.4, marginTop: i ? 2 : 4 }}>{l}</Text>)}
          </Panel>
        </Mosaic>
        {long ? <View style={{ marginTop: 3 }}>{objective}</View> : null}
      </View>
    </View>
  );
}

export interface CarePlanPdfProps {
  ctx: PlanPdfContext;
  sections: PrintedSection[];
  milestones: ReportMilestone[];
  professionalRegistry?: string | null;
}

export function CarePlanPdf({ ctx, sections, milestones, professionalRegistry }: CarePlanPdfProps) {
  const emitted = isoDateBRText(ctx.emittedIso);
  const of = (key: ModuleKey) => sections.find((s) => s.key === key);
  const rows = milestoneRows(milestones, ctx.emittedIso);
  const back = rows.find((r) => r.what === "Consulta de retorno") ?? null;
  const capa = of("capa");
  const goal = (capa?.lines ?? []).map((l) => (capa?.edited ? l : l.replace(/^Objetivo: /, "")));

  const body = of("composicao");
  const food = of("alimentacao");
  const training = of("treino");
  const cardio = of("cardio");
  const meds = [of("suplementos"), of("medicamentos")].filter((s): s is PrintedSection => s != null);
  const routine = of("rotina");

  const closing = (
    <View wrap={false} style={{ marginTop: 12, borderTopWidth: 0.8, borderTopColor: TOKENS.inverse, paddingTop: 5 }}>
      <Text style={text}>{`Revisado por ${[ctx.professionalName ?? "profissional responsável", professionalRegistry || "registro profissional não registrado", emitted].join(" · ")}`}</Text>
      <Small>Textos gerados pela VertexAI e revisados pela profissional.</Small>
    </View>
  );

  const parts: Part[] = [];
  if (body || of("prioridades") || of("diagnosticos")) parts.push(startPart(body, of("prioridades"), of("diagnosticos")));
  if (training || cardio) parts.push(workoutPart(training, cardio));
  if (food) parts.push(foodPart(food, body));
  if (meds.length) parts.push(prescriptionPart(meds));
  const exams = of("exames");
  if (exams) parts.push(optionalPart(exams, exams.lines));
  // o que não virou número na primeira página segue em seção própria (editado já saiu inteiro lá)
  const rest = body && !body.edited ? L.highlights(body.lines).rest : [];
  if (body && rest.length) parts.push(optionalPart(body, rest));
  for (const key of ["manipulados", "pele"] as const) {
    const s = of(key);
    if (s) parts.push(optionalPart(s, s.lines));
  }
  parts.push(weeksPart(of("cronograma"), milestones, ctx.emittedIso));
  if (routine) parts.push(dayPart(routine, closing));

  const shell = {
    brand: ctx.brand as ReportBrand,
    header: { clinicName: ctx.clinicName, code: docCode(["plano", ctx.patientName, ctx.clinicName, emitted].join("|")), typeLabel: "Plano de consulta e retorno", dateLabel: emitted },
    footer: { professional: ctx.professionalName, registry: professionalRegistry, emittedAt: emitted, clinicName: ctx.clinicName },
  };

  return (
    <Document title={`Plano de consulta e retorno · ${ctx.patientName}`} author={ctx.clinicName} subject="Plano de consulta e retorno" creator="VERTEXA">
      <PageShell {...shell}>
        <Cover
          name={firstName(ctx.patientName)}
          summary={parts.map((p) => p.label)}
          back={back}
          goal={goal}
          team={[ctx.professionalName ?? NO_RECORD, ...(professionalRegistry ? [professionalRegistry] : []), ctx.clinicName]}
        />
      </PageShell>
      <PageShell {...shell}>
        {parts.map((p, i) => <Fragment key={p.id}>{p.render(i + 1)}</Fragment>)}
        {routine ? null : closing}
      </PageShell>
    </Document>
  );
}
