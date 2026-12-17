// Documento @react-pdf do Relatório do Paciente (WP-REPORT A). Consome o MODELO derivado do JSON
// da RPC (patientReportModel). Reusa a casca (ReportShell) e os primitivos. A4: exibe um AVISO
// legível quando o relatório foi truncado por limite de volume.
import { StyleSheet, View } from "@react-pdf/renderer";
import { Text } from "./pdfText";

import {
  DataTable,
  Document,
  EmptyState,
  KpiRow,
  PhotoPair,
  ReportShell,
  SectionTitle,
  useBrand,
  type PhotoSlot,
  type ReportBrand,
} from "./primitives";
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
  return (
    <Document>
      <ReportShell
        eyebrow="Relatório do paciente"
        patientName={model.patientName}
        subtitle={`Período: ${model.periodLabel}`}
        identity={model.identity}
        clinicName={model.clinicName}
        emittedAt={model.emittedAt}
        footerLabel="Relatório do paciente"
        brand={brand}
      >
        <PatientReportSections model={model} photos={photos} />
      </ReportShell>
    </Document>
  );
}
