// Documento @react-pdf do Relatório do Paciente (WP-REPORT A). Consome o MODELO derivado do JSON
// da RPC (patientReportModel). Reusa a casca (ReportShell) e os primitivos. A4: exibe um AVISO
// legível quando o relatório foi truncado por limite de volume.
import { StyleSheet, View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import type { ReactNode } from "react";
import {
  DataTable,
  Document,
  EmptyState,
  KpiRow,
  Mosaic,
  Note,
  PhotoPair,
  ReportShell,
  SectionTitle,
  useBrand,
  type PhotoSlot,
  type ReportBrand,
} from "./primitives";
import { ReviewNote } from "./blocks";
import { buildWeightFacts, CompositionSection, CurvePanel, FatPanel, PhotosSection, QualityPanel, StepsPanel, VriPanel, WeightHero, WeightTableSection, type PhotoRowData } from "./weightBlocks";
import { HabitsSection, HydrationPanel, NutritionSection, TimelineSection, TrainingSection } from "./reportBlocks";
import { shortPeriod, isoFromBR } from "./EvolutionReport";
import { docCode, vriIncoherenceNote } from "./dataRules";
import type { PatientReportModel } from "./patientReportModel";
import { WeightChartPdf } from "./WeightChartPdf";
import { NEUTRAL, RADIUS, SP } from "./theme";

const s = StyleSheet.create({
  notice: {
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingVertical: SP.md,
    paddingHorizontal: SP.lg,
    marginBottom: SP.md,
  },
  noticeTitle: { fontSize: 9, fontWeight: 600, marginBottom: 2 },
  noticeText: { fontSize: 8.5, color: NEUTRAL.inkSoft },
  sectionBody: { marginTop: SP.xs },
  tableAfterKpis: { marginTop: SP.md },
  photoPoseLabel: { fontSize: 9, fontWeight: 600, color: NEUTRAL.inkSoft, marginBottom: SP.sm },
});

/** Um par antes/depois de UMA posição. `label` = "Frente" etc.; null quando não há distinção por posição. */
export interface PatientReportPhotoPair {
  label: string | null;
  before: PhotoSlot;
  after: PhotoSlot;
}
export type PatientReportPhotos = PatientReportPhotoPair[];

/** Aviso de relatório parcial, na cor da clínica. */
function TruncationNotice({ text }: { text: string }) {
  const brand = useBrand();
  return (
    <View style={[s.notice, { borderColor: brand.brand, backgroundColor: brand.brandSoft }]}>
      <Text style={[s.noticeTitle, { color: brand.brandInk }]}>Atenção: relatório parcial</Text>
      <Text style={s.noticeText}>{text}</Text>
    </View>
  );
}

/** Corpo do relatório de UM paciente (aviso de truncamento + seções + fotos). Reutilizado pelo
 *  relatório individual e por CADA paciente do relatório de LOTE (dentro do próprio ReportShell). */
export function PatientReportSections({
  model,
  photos,
}: {
  model: PatientReportModel;
  photos?: PatientReportPhotos | null;
}) {
  return (
    <>
      {/* A4 — aviso de truncamento (omissão de registros) — POR PACIENTE. */}
      {model.truncated && model.truncationNotice ? (
        <TruncationNotice text={model.truncationNotice} />
      ) : null}

      {model.sections.map((sec) => (
        <View key={sec.key} wrap={false}>
          <SectionTitle title={sec.title} />
          <View style={s.sectionBody}>
            {sec.kpis ? <KpiRow items={sec.kpis.map((k) => ({ label: k.label, value: k.value, sub: k.sub }))} /> : null}
            {sec.chart ? (
              <View style={{ marginTop: SP.md, marginBottom: SP.sm }}>
                <WeightChartPdf points={sec.chart} />
              </View>
            ) : null}
            {sec.table ? (
              <View style={sec.kpis ? s.tableAfterKpis : undefined}>
                <DataTable columns={sec.table.columns} rows={sec.table.rows} />
              </View>
            ) : null}
            {!sec.kpis && !sec.table ? <EmptyState text={sec.emptyText ?? "Sem dados."} /> : null}
          </View>
        </View>
      ))}

      {photos && photos.length > 0
        ? photos.map((pair, i) => (
            // Um título só ("Fotos comparativas"); cada par leva o rótulo da posição. Cada bloco não quebra
            // entre páginas, e o primeiro carrega o título (título nunca fica sozinho no fim da página).
            <View key={pair.label ?? `p${i}`} wrap={false} style={i > 0 ? { marginTop: SP.lg } : undefined}>
              {i === 0 ? <SectionTitle title="Fotos comparativas" /> : null}
              <View style={s.sectionBody}>
                {pair.label ? <Text style={s.photoPoseLabel}>{pair.label}</Text> : null}
                <PhotoPair before={pair.before} after={pair.after} />
              </View>
            </View>
          ))
        : null}
    </>
  );
}

export function PatientReportDoc({
  model,
  photos,
  brand = null,
}: {
  model: PatientReportModel;
  photos: PatientReportPhotos | null;
  brand?: ReportBrand | null;
}) {
  const view = model.view;
  const goal = model.identity.find((f) => f.label === "Objetivo")?.value ?? "";
  const facts = buildWeightFacts(view.weightSeries, view.goalKg, goal, view.currentKg);
  const fatCheck = fatMethodCheckOf(model);
  const hasWeight = facts.v.items.length > 0;
  const hasVri = view.adherence?.score != null;
  const code = docCode(["Relatório do paciente", model.patientName, model.clinicName, model.emittedAt].join("|"));
  const cells = [
    hasVri ? <VriPanel key="v" score={view.adherence?.score} level={view.adherence?.level} coverage={view.adherence?.coverage} calculatedAt={view.adherence?.calculatedAt} /> : null,
    view.lastFat ? <FatPanel key="f" pct={view.lastFat.pct} method={view.lastFat.method} date={view.lastFat.date} count={view.fatCount} delta={fatCheck.delta} /> : null,
    view.hydration ? <HydrationPanel key="h" v={view.hydration} periodDays={view.periodDays} /> : null,
  ].filter((c) => c !== null);
  const photoRows: PhotoRowData[] = (photos ?? []).map((p) => ({ label: p.label, beforeUri: p.before.uri, beforeCaption: p.before.caption, afterUri: p.after.uri, afterCaption: p.after.caption, beforeDate: isoFromBR(p.before.caption), afterDate: isoFromBR(p.after.caption) }));

  const order: Array<{ key: string; node: (index: string) => ReactNode | null; has: boolean }> = [
    { key: "peso", has: hasWeight, node: () => null },
    { key: "habitos", has: view.habits.rows.length > 0 || view.hydration != null || view.sleep != null || view.supplements.length > 0, node: (i) => <HabitsSection view={view} index={i} /> },
    { key: "treino", has: view.executions.length > 0 || view.recovery.length > 0 || (view.areas?.length ?? 0) > 0 || (view.adherence?.streak ?? null) != null, node: (i) => <TrainingSection view={view} index={i} vri={view.adherence} /> },
    { key: "alimentacao", has: view.plan != null, node: (i) => <NutritionSection view={view} index={i} /> },
    { key: "tempo", has: view.events.length > 0 || view.sources.length > 0, node: (i) => <TimelineSection view={view} index={i} code={code} emitted={model.emittedAt} /> },
    { key: "fotos", has: photoRows.length > 0 || (photos ?? []).length > 0, node: (i) => <PhotosSection rows={photoRows} index={i} /> },
  ];
  // Índices na ordem das seções que existem: 02 · PESO já é fixo (página 2); as demais seguem a contagem.
  let n = hasWeight ? 2 : 1;
  const extra = model.sections.filter((s) => ["documents", "appointments", "achievements", "timeline"].includes(s.key) && s.table);

  return (
    <Document title={`Relatório do paciente · ${model.patientName}`} author={model.clinicName} subject="Relatório do paciente" creator="VERTEXA">
      <ReportShell
        eyebrow="Relatório do paciente"
        patientName={model.patientName}
        identity={model.identity}
        clinicName={model.clinicName}
        emittedAt={model.emittedAt}
        footerLabel="Relatório do paciente"
        brand={brand}
        code={code}
        heroNode={
          <WeightHero
            facts={facts}
            label={`Relatório do paciente · ${shortPeriod(model.periodLabel)}${view.periodDays ? ` · ${view.periodDays} dias` : ""}`}
            title={model.patientName}
            subtitle={goal ? `${goal}: treino, alimentação, hábitos e evolução corporal.` : "Treino, alimentação, hábitos e evolução corporal."}
          />
        }
      >
        {model.truncated && model.truncationNotice ? (
          <View style={{ marginTop: SP.md }}>
            <Note>{`Atenção: relatório parcial. ${model.truncationNotice}`}</Note>
          </View>
        ) : null}
        <View style={{ marginTop: SP.lg }}>
          {cells.length > 0 ? <Mosaic cols={cells.length}>{cells}</Mosaic> : null}
          {facts.refs.length > 0 || facts.quality ? (
            <View style={{ marginTop: 3 }}>
              <Mosaic cols={3}>
                <StepsPanel span={2} facts={facts} width={318} />
                <QualityPanel facts={facts} />
              </Mosaic>
            </View>
          ) : null}
          {hasWeight ? (
            <View style={{ marginTop: 3 }}>
              <CurvePanel facts={facts} periodLabel={model.periodLabel} />
            </View>
          ) : null}
        </View>

        {hasWeight ? (
          <View break>
            <WeightTableSection facts={facts} />
            <CompositionSection comp={view.composition} weightLoss={facts.delta} />
            <View style={{ marginTop: SP.lg }}>
              <ReviewNote items={[facts.goalStatus.note, fatCheck.note, vriIncoherenceNote(view.adherence?.score, view.adherence?.weeklyRate, view.adherence?.coverage)]} />
            </View>
          </View>
        ) : null}

        {order.filter((o) => o.key !== "peso" && o.has).map((o) => {
          n += 1;
          return <View key={o.key} break>{o.node(`${String(n).padStart(2, "0")} · ${INDEX_LABEL[o.key] ?? ""}`)}</View>;
        })}

        {extra.length > 0 ? (
          <View break>
            {extra.map((sec) => (
              <View key={sec.key}>
                <SectionTitle title={sec.title} />
                <DataTable columns={sec.table!.columns} rows={sec.table!.rows} />
              </View>
            ))}
          </View>
        ) : null}
      </ReportShell>
    </Document>
  );
}

const INDEX_LABEL: Record<string, string> = { habitos: "Hábitos", treino: "Treino e adesão", alimentacao: "Alimentação", tempo: "Linha do tempo", fotos: "Fotos" };

/** Variação de % de gordura em p.p. só entre avaliações de mesmo método informado (regra do problemas.csv). */
function fatMethodCheckOf(model: PatientReportModel): { comparable: boolean; note: string | null; delta: { pp: number; since: string } | null } {
  const v = model.view;
  return { ...v.fatCheck, delta: v.fatCheck.comparable && v.fatFirst && v.lastFat ? { pp: v.lastFat.pct - v.fatFirst.pct, since: v.fatFirst.date } : null };
}
