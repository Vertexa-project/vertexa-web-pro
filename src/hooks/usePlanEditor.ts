// Estado da tela de revisão do plano (#3428 C15): monta o rascunho uma vez, salva, e aprova sem repetir.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";

import { useApprovePlan, usePlanSource, useReturnReportState, useSaveReturnReport } from "@/hooks/useReturnReport";
import { preloadPdfRenderer } from "@/components/patient/docimport/pdfRenderer";
import { getPdocProfile } from "@/lib/api/patientDocs";
import { useCurrentProfessional, useCurrentProfessionalName } from "@/hooks/useCurrentProfessional";
import { buildBlocks, emptyContent, normalizePlan, printedSections, reviewPlan } from "@/lib/domain/carePlan/model";
import type { PlanContent } from "@/lib/domain/carePlan/types";
import {
  applyClosingReturn, DEFAULT_MILESTONES, milestoneErrors, normalizeMilestones, returnReportErrorMessage, returnReportFileName, returnReportTitle,
  type ReportMilestone,
} from "@/lib/domain/returnReport";
import { todayIsoBR } from "@/lib/domain/stockMoves";
import { captureException } from "@/lib/observability/sentry";

export const loadPlanPdf = () => import("@/lib/pdf/generateCarePlanPdf");

/** Baixa o gerador, as fontes, a marca e o leitor de PDF enquanto a ficha carrega, para a prévia não esperar por eles. */
export function usePlanPdfPreload(): void {
  useEffect(() => {
    if (import.meta.env.MODE === "test") return;
    void Promise.all([loadPlanPdf(), import("@/lib/pdf/warmup").then((m) => m.warmPdfAssets()), import("@/lib/pdf/generatePlanPdf").then((m) => m.warmPlanPdfContext()), preloadPdfRenderer()]).catch(() => undefined);
  }, []);
}

/** O que o paciente receberia: igual ao já aprovado = não há nova versão a criar. */
const signature = (content: Pick<PlanContent, "printed">, ms: ReportMilestone[]) =>
  JSON.stringify([content.printed ?? [], normalizeMilestones(ms).map((m) => [m.kind, m.weeks, m.on ?? null])]);

export function usePlanEditor(patientId: string, patientName: string, encounterId: string | null) {
  const stateQ = useReturnReportState(patientId);
  const today = todayIsoBR();
  const state = stateQ.data;
  const draft = state?.draft ?? null;
  // o período é escolhido quando a tela abre e não muda ao aprovar
  const [periodFrom, setPeriodFrom] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!state || periodFrom !== undefined) return;
    const saved = (state.draft?.content ?? (state.lastIssuedOn === today ? state.lastContent : null)) as { periodFrom?: string | null } | null;
    setPeriodFrom(saved && "periodFrom" in saved ? saved.periodFrom ?? null : state.lastIssuedOn);
  }, [state, periodFrom, today]);
  const sourceQ = usePlanSource({ patientId, patientName, encounterId: encounterId ?? draft?.encounterId ?? null, periodFrom: periodFrom ?? null, enabled: periodFrom !== undefined });
  const source = sourceQ.data;

  const [content, setContent] = useState<PlanContent | null>(null);
  const [rawMilestones, setMilestones] = useState<ReportMilestone[]>(DEFAULT_MILESTONES);
  const [approved, setApproved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const reportId = useRef<string | null>(null);
  const savedDoc = useRef<string | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    if (content || !state || !source) return;
    const saved = state.draft?.content ?? state.lastContent;
    setContent(saved ? { ...normalizePlan(saved, source), periodFrom: source.periodFrom } : emptyContent(source.periodFrom));
    if (state.draft?.milestones.length) setMilestones(state.draft.milestones);
    else if (state.lastIssuedOn === today && state.lastMilestones.length) setMilestones(state.lastMilestones);
    reportId.current = state.draft?.id ?? null;
    const last = state.lastContent as Pick<PlanContent, "printed"> | null;
    if (state.lastIssuedOn === today && last?.printed) setApproved(signature(last, state.lastMilestones));
  }, [content, state, source, today]);

  const closingDue = source?.closingReturn?.dueOn;
  const milestones = useMemo(() => applyClosingReturn(rawMilestones, closingDue, today), [rawMilestones, closingDue, today]);
  const blocks = useMemo(() => (source && content ? buildBlocks(source, content) : []), [source, content]);
  const review = useMemo(() => {
    if (!source || !content) return { blockers: [], pendencies: [] };
    const r = reviewPlan(source, content, blocks);
    return { ...r, blockers: [...r.blockers, ...milestoneErrors(milestones, today)] };
  }, [source, content, blocks, milestones, today]);
  const sections = useMemo(() => printedSections(blocks), [blocks]);
  const unchanged = approved !== null && approved === signature({ printed: sections }, milestones);

  const save = useSaveReturnReport(patientId);
  const approve = useApprovePlan(patientId);
  const professional = useCurrentProfessional().data;
  const professionalName = useCurrentProfessionalName().data;
  // CRM do profissional para a assinatura; sem ele o plano sai só com o nome
  const registry = useQuery({ queryKey: ["pdoc-profile"], queryFn: getPdocProfile, retry: false }).data?.registry_number ?? null;

  const fail = (e: unknown, scope: string) => {
    captureException(e, { source: "care-plan", scope });
    setError(returnReportErrorMessage(e));
  };

  async function persist(): Promise<string | null> {
    if (!content) return null;
    const id = await save.mutateAsync({
      encounterId: encounterId ?? source?.closingReturn?.encounterId ?? null,
      content: { ...content, printed: sections },
      milestones: normalizeMilestones(milestones),
    });
    reportId.current = id;
    return id;
  }

  async function saveDraft(): Promise<boolean> {
    setError(null); setNotice(null);
    try {
      await persist();
      setNotice("Rascunho salvo.");
      return true;
    } catch (e) {
      fail(e, "save");
      return false;
    }
  }

  async function approveAndSend() {
    if (inFlight.current || review.blockers.length || unchanged || !professional?.id) return;
    inFlight.current = true;
    setError(null); setNotice(null);
    try {
      const id = await persist();
      if (!id) return;
      const sent = signature({ printed: sections }, milestones);
      const r = await approve.mutateAsync({
        patientId, professionalId: professional.id, reportId: id, documentId: savedDoc.current,
        fileName: returnReportFileName(patientName, today), title: returnReportTitle(today),
        build: async () => (await loadPlanPdf()).buildCarePlanPdf({
          patientName, professionalName: professionalName ?? null, professionalRegistry: registry,
          sections, milestones: normalizeMilestones(milestones),
        }),
      });
      setApproved(sent);
      reportId.current = null; savedDoc.current = null;
      const n = r.milestones;
      setNotice(r.already
        ? "Este plano já estava aprovado. Nada foi enviado de novo."
        : `Plano aprovado. Ele já está no app do paciente${n ? ` e ${n} ${n === 1 ? "lembrete foi criado" : "lembretes foram criados"}` : ""}.`);
    } catch (e) {
      const doc = (e as { documentId?: string }).documentId;
      if (doc) savedDoc.current = doc; // o PDF já está em Documentos: a nova tentativa não sobe outro arquivo
      fail(e, "approve");
    } finally {
      inFlight.current = false;
    }
  }

  return {
    content, setContent, milestones, setMilestones, blocks, review, sections, source, today,
    professionalName: professionalName ?? null, registry, canApprove: Boolean(professional?.id),
    loadFailed: stateQ.isError || sourceQ.isError, saveDraft, approveAndSend, unchanged,
    saving: save.isPending, approving: approve.isPending, error, notice,
  };
}

export type PlanEditor = ReturnType<typeof usePlanEditor>;
