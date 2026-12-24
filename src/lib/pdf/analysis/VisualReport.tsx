// Versão visual (para o paciente): 4 páginas, linguagem simples, mais imagem e menos tabela.
import { View } from "@react-pdf/renderer";

import { NO_RECORD } from "@/lib/domain/analysis/delta";
import { brDate } from "@/lib/domain/analysis/next";
import { Text } from "../pdfText";
import { useBrand } from "../primitives";
import { RADIUS, TOKENS } from "../theme";
import { AnalysisDocument, type Module, type VersionProps } from "./AnalysisReport";
import { Block, List, Metrics, PeriodChips, Photos, Signature, Small, WeekBars } from "./blocks";
import { frontPhoto, goals, hasValue, mapSummary, numbers, steps } from "./modules";

function Squares({ items }: { items: VersionProps["model"]["routine"]["squares"] }) {
  const brand = useBrand();
  return (
    <View>
      {items.map((s) => (
        <View key={s.key} style={{ flexDirection: "row", alignItems: "center", marginBottom: 3 }}>
          <Text style={{ width: 56, fontSize: 8.6, lineHeight: 1.3 }}>{s.label}</Text>
          {s.filled == null ? null : Array.from({ length: 10 }, (_, i) => (
            <View key={i} style={{ width: 11, height: 11, marginRight: 2, borderRadius: RADIUS.sm, backgroundColor: i < s.filled! ? brand.brand : TOKENS.track }} />
          ))}
          <Text style={{ fontSize: 8, color: TOKENS.muted, lineHeight: 1.3, marginLeft: s.filled == null ? 0 : 6 }}>{s.text}</Text>
        </View>
      ))}
    </View>
  );
}

export function VisualReport(props: VersionProps) {
  const { model, photos, brand } = props;
  const { body, training, routine, next } = model;
  const views = photos.filter((p) => p.before || p.after);
  const squares: Module = {
    key: "rotina", title: "Rotina no app", has: routine.squares.some((s) => s.filled != null),
    node: () => <Block title="Sua rotina no app (cada quadrado vale 10%)"><Squares items={routine.squares} /></Block>,
  };

  // Os números ficam ao lado da foto; sem um dos dois, cada módulo segue sozinho.
  const front = frontPhoto(props, 180);
  const main = numbers(props);
  const opening: Module[] = front.has && main.has
    ? [{
        key: "abertura", title: "Antes e agora", has: true,
        node: () => (
          <Block title="Antes e agora">
            <Photos views={views.filter((v) => v.label === "Frente")} height={180} aside={<Metrics column items={[body.weight, body.fat, body.muscle]} size={20} />} />
          </Block>
        ),
      }]
    : [front, main];

  // Com número ímpar de vistas sobra espaço ao lado da última: a bioimpedância vai ali.
  const bioAside = views.length % 2 === 1 && body.extras.length > 0;
  const bodyPage: Module[] = [
    {
      key: "segmentos", title: "Massa magra por braço, tronco e perna", has: body.segments.length > 0,
      node: () => <Block title="Massa magra por parte do corpo"><Metrics items={body.segments.map((s) => ({ ...s, label: s.label.replace("Massa magra: ", "") }))} size={14} /></Block>,
    },
    {
      key: "pares", title: "Fotos de frente, lado e costas", has: views.length > 0,
      node: () => <Block title="Suas fotos, alinhadas pela altura"><Photos views={views} height={155} aside={bioAside ? <Metrics column items={body.extras} /> : null} /><Small>Compare sempre com o mesmo local, distância, luz e postura.</Small></Block>,
    },
    ...(bioAside ? [] : [{ key: "bio", title: "Água, gordura visceral e gasto em repouso", has: body.extras.length > 0, node: () => <Block title="Da bioimpedância"><Metrics items={body.extras} /></Block> }]),
  ];

  const trainingPage: Module[] = [
    mapSummary(props, 250, "Onde você treinou"),
    {
      key: "divisao", title: "Divisão da ficha", has: training.divisions.length > 0,
      node: () => (
        <Block title="Sua ficha">
          <List max={6} lines={training.divisions.map((d) => `${d.letter} · ${d.name}: ${d.never ? "nunca feito" : d.times === 0 ? "não feito no período" : `${d.times} ${d.times === 1 ? "vez" : "vezes"}`}`)} />
        </Block>
      ),
    },
    {
      key: "semanas", title: "Treinos por semana", has: training.weeks.length > 0,
      node: () => <Block title="Treinos por semana"><Metrics items={[training.sessions]} /><WeekBars weeks={training.weeks} planned={training.plannedPerWeek} since={training.planSince} /></Block>,
    },
    { key: "cardio", title: "Cardio e mobilidade", has: hasValue(training.cardio, training.mobility), node: () => <Block title="Cardio e mobilidade"><Metrics items={[training.cardio, training.mobility]} /></Block> },
  ];

  const habits = [
    { ...routine.water, goal: routine.water.days || null },
    { ...routine.sleep, goal: routine.sleep.days || null },
    routine.doses, routine.weighing, routine.meals,
  ];
  const routinePage: Module[] = [
    { key: "habitos", title: "Água, sono, doses, pesagem e refeições", has: hasValue(routine.water, routine.sleep, routine.doses, routine.meals), node: () => <Block title="Sua rotina"><Metrics items={habits} size={13} /></Block> },
    {
      key: "plano", title: "Plano alimentar", has: routine.nutrition != null && routine.nutrition.sum !== NO_RECORD,
      node: () => {
        const n = routine.nutrition!;
        return (
          <Block title="Plano alimentar">
            <Text style={{ fontSize: 8.8, lineHeight: 1.45 }}>{`Soma das refeições: ${n.sum}${n.withKcal < n.meals ? ` (${n.withKcal} de ${n.meals} refeições com calorias)` : ""}. Estimativa para o objetivo: ${n.target}.`}</Text>
          </Block>
        );
      },
    },
    steps(props),
    goals(props),
    { key: "retorno", title: "Data do retorno", has: next.returnOn != null, node: () => <Block title="Seu retorno"><Text style={{ fontSize: 16, fontWeight: 300, lineHeight: 1.3 }}>{brDate(next.returnOn!)}</Text></Block> },
    { key: "assinatura", title: "Revisão", has: true, node: () => <Signature {...model.professional} /> },
  ];
  // A assinatura fecha o relatório, mas sozinha não justifica uma página.
  const routineHas = routinePage.some((m) => m.key !== "assinatura" && m.has);

  return (
    <AnalysisDocument
      model={model}
      brand={brand}
      kind="visual"
      heading={
        <View>
          <Text style={{ fontSize: 20, fontWeight: 300, lineHeight: 1.2 }}>{model.headline}</Text>
          <Text style={{ fontSize: 9, lineHeight: 1.45, marginTop: 3 }}>{model.summary}</Text>
          <Small>{model.periodLabel}</Small>
          <PeriodChips choice={model.period.choice} />
        </View>
      }
      pages={[
        { title: "Resumo", modules: [...opening, mapSummary(props, 135), squares, steps(props)] },
        { title: "Seu corpo", modules: bodyPage },
        { title: "Seu treino", modules: trainingPage },
        { title: "Sua rotina e a próxima etapa", modules: routineHas ? routinePage : routinePage.filter((m) => m.key !== "assinatura") },
      ]}
    />
  );
}
