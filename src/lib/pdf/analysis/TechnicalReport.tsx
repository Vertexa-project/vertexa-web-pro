// Versão técnica (para a consulta): 5 páginas, os mesmos dados com mais número e a cobertura de cada um.
import { View } from "@react-pdf/renderer";

import { NO_RECORD } from "@/lib/domain/analysis/delta";
import { brDate } from "@/lib/domain/analysis/next";
import { Text } from "../pdfText";
import { TOKENS } from "../theme";
import { useBrand } from "../primitives";
import { AnalysisDocument, type Module, type VersionProps } from "./AnalysisReport";
import { VERSUS_PREVIOUS } from "@/lib/domain/analysis/delta";
import { Block, List, Metrics, MuscleMap, PeriodChips, Photos, Rows, Signature, Small, WeekBars } from "./blocks";
import { frontPhoto, goals, hasValue, mapSummary, numbers, rings, schedule, steps } from "./modules";

function Calendar({ calendar }: { calendar: VersionProps["model"]["routine"]["calendar"] }) {
  const brand = useBrand();
  const step = Math.ceil(calendar.weeks.length / 13);
  return (
    <View>
      {calendar.rows.map((r) => (
        <View key={r.label} style={{ flexDirection: "row", alignItems: "center", marginBottom: 2 }}>
          <Text style={{ width: 98, fontSize: 7.6, lineHeight: 1.3 }}>{r.label}</Text>
          {r.days.map((n, i) => (
            <View key={i} style={{ flex: 1, height: 12, marginRight: 1.5, backgroundColor: TOKENS.white }}>
              <View style={{ height: 12, backgroundColor: brand.brand, opacity: n / 7 }} />
              <Text style={{ position: "absolute", top: 2, width: "100%", textAlign: "center", fontSize: 6, lineHeight: 1.2 }}>{n ? String(n) : ""}</Text>
            </View>
          ))}
        </View>
      ))}
      <View style={{ flexDirection: "row" }}>
        <Text style={{ width: 98, fontSize: 6.4, color: TOKENS.muted }}>Semana de</Text>
        {calendar.weeks.map((w, i) => <Text key={w} style={{ flex: 1, marginRight: 1.5, fontSize: 5.6, textAlign: "center", color: TOKENS.muted }}>{i % step === 0 ? w : ""}</Text>)}
      </View>
      <Small>Número de dias com registro em cada semana.</Small>
    </View>
  );
}

export function TechnicalReport(props: VersionProps) {
  const { model, photos, images, brand } = props;
  const { body, training, routine, next } = model;
  const views = photos.filter((p) => p.before || p.after);
  const bioDate = (d: string | null) => (d ? brDate(d) : "Antes");

  const overview: Module[] = [
    frontPhoto(props, 100),
    numbers(props),
    {
      key: "medidas", title: "Linha do tempo das medidas", has: body.measures.length > 0,
      node: () => (
        <Block title="Linha do tempo das medidas">
          <Rows max={4} columns={[{ key: "date", label: "Data" }, { key: "weight", label: "Peso" }, { key: "fat", label: "Gordura" }, { key: "muscle", label: "Massa muscular" }]} rows={body.measures.slice(-4).map((m) => ({ ...m, date: brDate(m.date) }))} />
        </Block>
      ),
    },
    mapSummary(props, 82),
    rings(props),
    steps(props),
  ];

  const composition: Module[] = [
    {
      key: "pares", title: "Fotos de frente, lado e costas", has: views.length > 0,
      node: () => <Block title="Fotos alinhadas pela altura do corpo"><Photos views={views} height={140} /><Small>Local e distância não são gravados com a foto: confira se são iguais antes de comparar.</Small></Block>,
    },
    {
      key: "bio", title: "Bioimpedância comparativa", has: body.bioRows.length > 0,
      node: () => (
        <Block title="Bioimpedância comparativa">
          <Rows max={13} columns={[{ key: "label", label: "Medida", flex: 2.4 }, { key: "before", label: bioDate(body.bioDates.before), align: "right" }, { key: "after", label: bioDate(body.bioDates.after), align: "right" }, { key: "change", label: "Contra o período anterior", flex: 2.8, align: "right" }]} rows={body.bioRows.map((r) => ({ ...r, change: (r.change ?? "").replace(VERSUS_PREVIOUS, "") }))} />
        </Block>
      ),
    },
  ];

  const work: Module[] = [
    { key: "indices", title: "Indicadores de treino", has: hasValue(training.groups, training.sessions, training.duration), node: () => <Block title="Treino no período"><Metrics items={[training.groups, training.sessions, training.duration]} /><Small>Sessão acima de 3 h fica fora da duração média.</Small></Block> },
    { key: "cardio", title: "Cardio e mobilidade", has: hasValue(training.cardio, training.mobility), node: () => <Block title="Cardio e mobilidade"><Metrics items={[training.cardio, training.mobility]} /></Block> },
    {
      key: "mapaGrande", title: "Mapa muscular e divisão da ficha", has: training.hasStrength || training.divisions.length > 0,
      node: () => (
        <Block title="Volume por músculo (séries por semana)">
          <View style={{ flexDirection: "row" }}>
            <View style={{ width: 215 }}>
              <MuscleMap muscles={training.muscles} images={images} height={160} />
              {training.divisions.length ? (
                <View style={{ marginTop: 6 }}>
                  <Small>Divisão da ficha no período</Small>
                  <List max={6} lines={training.divisions.map((d) => `${d.letter} · ${d.name}: ${d.never ? "nunca feito" : `${d.times} ${d.times === 1 ? "vez" : "vezes"}`}`)} />
                </View>
              ) : null}
            </View>
            <View style={{ flex: 1, paddingLeft: 10 }}>
              <Rows max={13} columns={[{ key: "label", label: "Músculo", flex: 1.6 }, { key: "week", label: "Por semana", align: "right" }, { key: "band", label: "Faixa", flex: 1.7 }]} rows={training.muscles.map((m) => ({ label: m.label, week: m.perWeek.toLocaleString("pt-BR"), band: m.bandLabel }))} />
            </View>
          </View>
          {training.balance ? <Small>{`Equilíbrio: membros superiores e costas ${training.balance.upper.toLocaleString("pt-BR")} séries; membros inferiores ${training.balance.lower.toLocaleString("pt-BR")} séries.`}</Small> : null}
        </Block>
      ),
    },
    { key: "semanas", title: "Previstos e feitos por semana", has: training.weeks.length > 0, node: () => <Block title="Treinos previstos e feitos por semana"><WeekBars weeks={training.weeks} planned={training.plannedPerWeek} since={training.planSince} /></Block> },
  ];

  const habits = [
    { ...routine.water, goal: routine.water.days || null },
    { ...routine.sleep, goal: routine.sleep.days || null },
    routine.weighing,
  ];
  const adherence: Module[] = [
    { key: "calendario", title: "Calendário semanal", has: routine.calendar.rows.some((r) => r.label !== "Pesagem"), node: () => <Block title="Calendário semanal por área"><Calendar calendar={routine.calendar} /></Block> },
    {
      key: "areas", title: "Adesão por área", has: routine.areas.length > 0,
      node: () => (
        <Block title="Adesão por área">
          <Rows columns={[{ key: "label", label: "Área" }, { key: "value", label: "Adesão", align: "right" }, { key: "detail", label: "Feito e cobertura", flex: 3 }, { key: "change", label: "Variação", flex: 2 }]}
            rows={routine.areas.map((a) => ({ label: a.label, value: a.value, detail: a.detail, change: a.change ?? "" }))} />
        </Block>
      ),
    },
    {
      key: "itens", title: "Adesão por remédio e suplemento", has: routine.supplements.length > 0,
      node: () => <Block title="Adesão por remédio e suplemento"><Rows max={8} columns={[{ key: "name", label: "Nome", flex: 3 }, { key: "kind", label: "Tipo" }, { key: "value", label: "Adesão", align: "right" }, { key: "detail", label: "Marcadas", align: "right" }]} rows={routine.supplements.map((s) => ({ ...s }))} /></Block>,
    },
    { key: "habitos", title: "Água, sono e pesagem", has: hasValue(routine.water, routine.sleep), node: () => <Block title="Água, sono e pesagem"><Metrics items={habits} size={15} /></Block> },
    {
      key: "plano", title: "Plano alimentar", has: routine.nutrition != null && routine.nutrition.sum !== NO_RECORD,
      node: () => {
        const n = routine.nutrition!;
        return (
          <Block title="Plano alimentar">
            <Text style={{ fontSize: 8.6, lineHeight: 1.45 }}>{`Soma das refeições: ${n.sum} (${n.withKcal} de ${n.meals} com calorias). Meta do plano: ${n.target}.${n.difference ? ` Diferença: ${n.difference}.` : ""}`}</Text>
          </Block>
        );
      },
    },
  ];

  const last: Module[] = [
    {
      key: "exames", title: "Exames", has: model.exams.length > 0,
      node: () => <Block title="Exames do período"><Rows max={8} columns={[{ key: "date", label: "Data" }, { key: "name", label: "Exame", flex: 4 }]} rows={model.exams.map((e) => ({ date: brDate(e.date), name: e.name }))} /><Small>O resultado de cada exame está no arquivo anexado na ficha.</Small></Block>,
    },
    { key: "pendencias", title: "Pendências", has: next.pending.length > 0, node: () => <Block title="Pendências"><List max={6} lines={next.pending} /></Block> },
    goals(props),
    schedule(props),
  ];
  const lastHas = last.some((m) => m.has);

  return (
    <AnalysisDocument
      model={model}
      brand={brand}
      kind="técnica"
      heading={
        <View>
          <Text style={{ fontSize: 18, fontWeight: 300, lineHeight: 1.2 }}>{model.patientName}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {model.identity.map((f) => <Text key={f.label} style={{ width: "50%", fontSize: 8.4, lineHeight: 1.4 }}>{`${f.label}: ${f.value}`}</Text>)}
          </View>
          <PeriodChips choice={model.period.choice} />
        </View>
      }
      pages={[
        { title: "Visão geral", modules: overview },
        { title: "Fotos e composição corporal", modules: composition },
        { title: "Treino, cardio e mobilidade", modules: work },
        { title: "Adesão e hábitos", modules: adherence },
        { title: "Exames e próximos passos", modules: lastHas ? [...last, { key: "assinatura", title: "Revisão", has: true, node: () => <Signature {...model.professional} /> }] : last },
      ]}
    />
  );
}
