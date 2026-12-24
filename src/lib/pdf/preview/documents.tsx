/**
 * Lista de TODOS os PDFs do painel, montados com os dados sintéticos de fixtures.ts.
 * Cada entrada vira DIR/<name>.pdf no harness (npm run pdf:preview). `guide` aponta o modelo do
 * guia do cliente (Vertexa_Redesign_PDFs_65, templates 01 a 13) que o documento atende.
 * Ao mudar as props de um documento, ajuste só a entrada correspondente aqui.
 */
import { readFileSync } from "node:fs";
import type { ReactElement } from "react";

import { buildBatchReportModel } from "../batchReportModel";
import { buildPatientReportModel } from "../patientReportModel";
import { AgendaReportPdf } from "../AgendaReportPdf";
import { BatchReportDoc } from "../BatchReport";
import { ClinicalDocumentPdf } from "../ClinicalDocumentPdf";
import { ClosingPdf, StatementPdf } from "../ClosingPdf";
import { EncounterReportDoc } from "../EncounterReport";
import { EvolutionReportDoc } from "../EvolutionReport";
import { ExamRequestPdf } from "../ExamRequestPdf";
import { HistoryPrintDoc } from "../HistoryPrint";
import { PatientDocumentPdf } from "../PatientDocumentPdf";
import { PatientReportDoc } from "../PatientReport";
import { NutritionPlanPdf, WorkoutPlanPdf } from "../PlanPdfs";
import { PointsReportDoc } from "../PointsReport";
import { CarePlanPdf } from "../CarePlanPdf";
import { editedSections, emptySections, fullSections, previewSections } from "./carePlan";
import { StockReportPdf } from "../StockReportPdf";
import { TechnicalReport } from "../analysis/TechnicalReport";
import { VisualReport } from "../analysis/VisualReport";
import { analysisInput, analysisModel, analysisPhotos, emptyAnalysisInput } from "./analysisFixtures";
import { GuiaIcPdf } from "../guiaIc/GuiaIcPdf";
import { diskIllustration, guiaDocFicticio, LIB as GUIA_LIB } from "../guiaIc/preview";
import { LibraryDocPdf } from "../LibraryDocPdf";
import { DEFAULT_MILESTONES } from "@/lib/domain/returnReport";
import * as F from "./fixtures";

const LIB_PROFILE = { professional: "Dra. Teste Hefesto", registry: "CRM-AM 0000 · RQE 0000", specialties: "Clínica médica", contact: "(92) 3000-0000 · Rua de Teste, 10", site: "www.clinicateste.com.br", instagram: "@clinicateste", qr_link: "https://app.vertexa.app.br/agendar/clinica-teste", qr_caption: "Agende sua consulta" };
// Avatar do mapa muscular lido do disco (no app ele vem do pacote do Vite).
const body = (side: "front" | "back") => `data:image/png;base64,${readFileSync(`src/assets/body/Body_${side}.png`).toString("base64")}`;
const analysis = () => ({ images: { front: body("front"), back: body("back") }, brand: brand() });

export interface PreviewDoc {
  /** Nome do arquivo (sem extensão). */
  name: string;
  /** Modelo do guia (01 a 13) ou null para os documentos fora dos 13 modelos. */
  guide: string | null;
  element: () => ReactElement;
}

const brand = () => ({ logoUri: null, color: F.BRAND_COLOR });
const photo = F.syntheticPhoto;

export const PREVIEW_DOCS: PreviewDoc[] = [
  {
    name: "01-relatorio-do-paciente", guide: "01-relatorio-do-paciente",
    element: () => (
      <PatientReportDoc
        model={buildPatientReportModel(F.patientRpc(), new Date("2026-12-16T12:00:00Z"))}
        brand={brand()}
        photos={[{ label: "Frente", before: { uri: photo(205), caption: "21/09/2026" }, after: { uri: photo(190), caption: "07/12/2026" } }]}
      />
    ),
  },
  { name: "02-relatorio-de-evolucao", guide: "02-relatorio-de-evolucao", element: () => <EvolutionReportDoc data={F.evolutionData()} /> },
  { name: "03-card-de-pontos", guide: "03-relatorio-de-pontos", element: () => <PointsReportDoc data={{ ...F.pointsData(), brand: brand() }} /> },
  { name: "04-plano-de-treino", guide: "04-plano-de-treino", element: () => <WorkoutPlanPdf ctx={F.planCtx()} title="Ficha ABC de teste" goal="Reduzir gordura" days={F.WORKOUT_DAYS} /> },
  { name: "05-plano-alimentar", guide: "05-plano-alimentar", element: () => <NutritionPlanPdf ctx={F.planCtx()} title="Plano de 1.800 kcal" meals={F.MEALS} /> },
  { name: "06-receita", guide: "06-receita", element: () => <ClinicalDocumentPdf doc={F.DOC_RECEITA} brand={brand()} /> },
  { name: "07-atestado", guide: "07-atestado", element: () => <ClinicalDocumentPdf doc={F.DOC_ATESTADO} brand={brand()} /> },
  { name: "08-relatorio-clinico", guide: "08-relatorio-clinico", element: () => <ClinicalDocumentPdf doc={F.DOC_RELATORIO} brand={brand()} /> },
  { name: "09-pedido-de-exames", guide: "09-pedido-de-exames", element: () => <ExamRequestPdf doc={F.DOC_EXAMES} blocks={F.EXAM_BLOCKS} brand={brand()} /> },
  { name: "10-declaracao-de-comparecimento", guide: "10-declaracao-de-comparecimento", element: () => <PatientDocumentPdf doc={F.DOC_DECLARACAO} header={F.PDOC_HEADER} brand={brand()} /> },
  {
    name: "11-relatorio-em-lote", guide: "11-relatorio-em-lote",
    element: () => {
      const now = new Date("2026-12-16T12:00:00Z");
      const model = buildBatchReportModel(
        [
          { patientId: "a", ok: true, value: F.patientRpc("Mariana Teste") },
          { patientId: "b", ok: true, value: F.patientRpc("Paciente Teste Dois") },
          { patientId: "c", ok: false, error: { code: "42501" } },
        ],
        now,
        { c: "Paciente Teste Três" },
      );
      return <BatchReportDoc model={model} brand={brand()} />;
    },
  },
  { name: "12-prontuario", guide: "12-prontuario", element: () => <EncounterReportDoc data={F.encounterData()} brand={brand()} /> },
  {
    name: "13-plano-de-consulta-e-retorno", guide: "13-relatorio-de-retorno",
    element: () => <CarePlanPdf ctx={F.planCtx()} sections={previewSections()} milestones={DEFAULT_MILESTONES} professionalRegistry={F.REGISTRY} />,
  },
  ...([["13b-plano-cheio", fullSections], ["13c-plano-quase-vazio", emptySections], ["13d-plano-editado", editedSections]] as const).map(([name, sections]) => ({
    name, guide: null,
    element: () => <CarePlanPdf ctx={F.planCtx()} sections={sections()} milestones={DEFAULT_MILESTONES} professionalRegistry={F.REGISTRY} />,
  })),
  { name: "14-historico-de-atendimentos", guide: null, element: () => <HistoryPrintDoc data={F.historyData()} brand={brand()} /> },
  {
    name: "15-agenda",
    guide: null,
    element: () => <AgendaReportPdf ctx={{ ...F.planCtx(), patientName: "Relatório da agenda" }} summary={F.AGENDA_SUMMARY} unitName="Todos os locais" professionalName="Todos os profissionais" list={F.AGENDA_LIST} />,
  },
  { name: "16-estoque", guide: null, element: () => <StockReportPdf title="Posição de estoque" subtitle="Dezembro de 2026" columns={F.STOCK_COLUMNS} rows={F.STOCK_ROWS} totals={["3 itens"]} brand={brand()} /> },
  { name: "17-fechamento", guide: null, element: () => <ClosingPdf period="2026-11" rows={F.CLOSING_ROWS} totals={F.CLOSING_TOTALS} brand={brand()} /> },
  {
    name: "19-guia-insuficiencia-cardiaca", guide: null,
    element: () => <GuiaIcPdf doc={guiaDocFicticio()} lib={GUIA_LIB} clinicName={F.planCtx().clinicName} profile={LIB_PROFILE} logoUri={null} color={F.BRAND_COLOR} illustrationSrc={diskIllustration} emittedAt="16/12/2026" codeSeed="guia-ic|preview|1" />,
  },
  { name: "18-extrato", guide: null, element: () => <StatementPdf v={F.STATEMENT_VIEW} items={F.STATEMENT_ITEMS} brand={brand()} /> },
  { name: "24-documento-da-clinica", guide: null, element: () => <LibraryDocPdf title="Orientações para o preparo do exame" typeLabel="Orientação" clinicName={F.planCtx().clinicName} brand={{ logoUri: null, color: F.BRAND_COLOR }} profile={LIB_PROFILE} code="VTX-TESTE" emittedAt="24/12/2026" pages={[{ src: body("front"), w: 1240, h: 1754 }, { src: body("back"), w: 1754, h: 1240 }]} /> },
  { name: "20-analise-visual", guide: null, element: () => <VisualReport model={analysisModel(analysisInput())} photos={analysisPhotos()} {...analysis()} /> },
  { name: "21-analise-tecnica", guide: null, element: () => <TechnicalReport model={analysisModel(analysisInput())} photos={analysisPhotos()} {...analysis()} /> },
  { name: "22-analise-quase-sem-dados", guide: null, element: () => <VisualReport model={analysisModel(emptyAnalysisInput())} photos={[]} {...analysis()} /> },
  { name: "23-analise-tecnica-quase-sem-dados", guide: null, element: () => <TechnicalReport model={analysisModel(emptyAnalysisInput())} photos={[]} {...analysis()} /> },
];
