// Casca comum das duas versões: páginas A4 com o que tem dado; módulo vazio vira uma linha.
import type { ReactNode } from "react";
import { View } from "@react-pdf/renderer";

import type { AnalysisModel } from "@/lib/domain/analysis/model";
import { planPages, type ModuleSpec } from "@/lib/domain/analysis/pages";
import { docCode } from "../dataRules";
import { Text } from "../pdfText";
import { Document, PageShell, type ReportBrand } from "../primitives";
import { Missing, type BodyImages, type PhotoView } from "./blocks";

export interface Module extends ModuleSpec { node: () => ReactNode }
export interface VersionProps { model: AnalysisModel; photos: PhotoView[]; images: BodyImages; brand?: ReportBrand | null }

export function AnalysisDocument({ model, brand, kind, pages, heading }: {
  model: AnalysisModel;
  brand?: ReportBrand | null;
  kind: string;
  pages: Array<{ title: string; modules: Module[] }>;
  heading: ReactNode;
}) {
  const title = `Relatório de análise ${kind} · ${model.patientName}`;
  const code = docCode([title, model.periodLabel, model.emittedAt].join("|"));
  return (
    <Document title={title} author={model.clinicName} creator="VERTEXA">
      {planPages(pages).map((p, i) => (
        <PageShell
          key={p.title}
          brand={brand}
          header={{ clinicName: model.clinicName, code, typeLabel: `Análise ${kind}`, dateLabel: model.emittedAt }}
          footer={{ professional: model.professional.name, registry: model.professional.registry, emittedAt: model.emittedAt, clinicName: model.clinicName }}
        >
          {i === 0 ? heading : <Text style={{ fontSize: 19, fontWeight: 300, lineHeight: 1.2 }}>{p.title}</Text>}
          {i === 0 && model.truncated ? <Text style={{ fontSize: 8.4, lineHeight: 1.4 }}>Relatório parcial: há registros demais no período e alguns ficaram de fora.</Text> : null}
          {p.modules.filter((m) => m.key !== "assinatura").map((m) => <View key={m.key}>{m.node()}</View>)}
          {p.missing.length ? <Missing titles={p.missing} /> : null}
          {p.modules.filter((m) => m.key === "assinatura").map((m) => <View key={m.key}>{m.node()}</View>)}
        </PageShell>
      ))}
    </Document>
  );
}
