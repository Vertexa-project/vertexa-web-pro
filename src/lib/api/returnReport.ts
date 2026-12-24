// Relatório de retorno (Quadro #2660 · E5): leitura do que já está registrado (para o rascunho por regras), rascunho no banco e emissão.
import { supabase } from "@/lib/supabase";
import { uploadPatientDocument } from "@/lib/api/documents";
import { examName } from "@/lib/domain/examLabel";
import { getNutritionPlan, getWorkoutPlan } from "@/lib/api/plans";
import { listPatientSupplements } from "@/lib/api/supplements";
import { getWeightSeries } from "@/lib/api/weight";
import { summarizeWeight } from "@/lib/domain/bodyMetrics";
import { normalizeSavedMilestones, type ReportMilestone, type ReturnReportSource } from "@/lib/domain/returnReport";
import type { PlanContent } from "@/lib/domain/carePlan/types";
import {
  retornoFacts, type DocInput, type EncounterInput, type OrderInput, type WeightInput,
} from "../../../supabase/functions/_shared/resumo/facts";
import { withoutHypotheses } from "../../../supabase/functions/_shared/clinical/hypothesis";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface ReturnReportDraftRow { id: string; encounterId: string | null; content: unknown; milestones: ReportMilestone[]; updatedAt: string }
export interface ReturnReportState {
  draft: ReturnReportDraftRow | null;
  lastIssuedOn: string | null;
  /** Conteúdo da última versão aprovada: o plano seguinte parte dele, sem perder o que foi escrito. */
  lastContent: unknown;
  lastMilestones: ReportMilestone[];
}

export async function getReturnReport(patientId: string): Promise<ReturnReportState> {
  const { data, error } = await supabase.rpc("return_report_get", { p_patient: patientId });
  if (error) throw error;
  const d = (data ?? {}) as { draft?: Row | null; last_issued_on?: string | null; last_content?: unknown; last_milestones?: unknown };
  return {
    lastIssuedOn: d.last_issued_on ?? null,
    lastContent: d.last_content ?? null,
    lastMilestones: normalizeSavedMilestones(d.last_milestones),
    draft: d.draft ? { id: String(d.draft.id), encounterId: d.draft.encounter_id ?? null, content: d.draft.content, milestones: normalizeSavedMilestones(d.draft.milestones), updatedAt: String(d.draft.updated_at) } : null,
  };
}

export async function saveReturnReport(patientId: string, encounterId: string | null, content: PlanContent, milestones: ReportMilestone[]): Promise<string> {
  const { data, error } = await supabase.rpc("return_report_save", { p_patient: patientId, p_encounter: encounterId, p_content: content, p_milestones: milestones });
  if (error) throw error;
  return data as string;
}

export async function discardReturnReport(id: string): Promise<void> {
  const { error } = await supabase.rpc("return_report_discard", { p_id: id });
  if (error) throw error;
}

export interface IssueInput { patientId: string; professionalId: string; reportId: string; blob: Blob; fileName: string; title: string; documentId?: string | null }
export interface IssueOutput { documentId: string; milestones: number; already: boolean }

/** PDF → bucket privado + Documentos → emissão no banco (entrega ao app, marcos e avisos, numa transação). Com `documentId` reaproveita o arquivo já salvo (nova tentativa). */
export async function uploadAndIssue(i: IssueInput): Promise<IssueOutput> {
  let documentId = i.documentId ?? null;
  if (!documentId) {
    const file = new File([i.blob], i.fileName, { type: "application/pdf" });
    documentId = (await uploadPatientDocument({ patientId: i.patientId, file, kind: "report", title: i.title, uploadedByRole: "professional", uploadedByProfessionalId: i.professionalId })).id;
  }
  const { data, error } = await supabase.rpc("return_report_issue", { p_id: i.reportId, p_document_id: documentId });
  if (error) throw Object.assign(error, { documentId });
  const r = (data ?? {}) as { milestones?: number; already?: boolean };
  return { documentId, milestones: Number(r.milestones ?? 0), already: Boolean(r.already) };
}

/**
 * Conferência do banco antes de subir o PDF (hipótese oculta, marco vencido): recusa sem deixar arquivo em Documentos.
 * `already` = este mesmo plano já foi aprovado hoje: não há o que enviar de novo.
 */
export async function checkReturnReport(id: string): Promise<{ already: boolean }> {
  const { data, error } = await supabase.rpc("return_report_check", { p_id: id });
  if (error) throw error;
  return { already: Boolean((data as { already?: boolean } | null)?.already) };
}

export interface PlanVersion { id: string; version: number; approvedAt: string; approvedBy: string | null; filePath: string | null }

/** Versões aprovadas, da mais nova para a mais antiga. */
export async function listPlanVersions(patientId: string): Promise<PlanVersion[]> {
  const { data, error } = await supabase.from("return_reports")
    .select("id, version, issued_at, approved_by_name, doc:patient_documents ( file_path )")
    .eq("patient_id", patientId).eq("status", "issued").order("issued_at", { ascending: false }).limit(30);
  if (error) throw error;
  return ((data ?? []) as Row[]).map((r) => ({ id: String(r.id), version: Number(r.version ?? 1), approvedAt: String(r.issued_at), approvedBy: r.approved_by_name ?? null, filePath: r.doc?.file_path ?? null }));
}

const asDate = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** Junta, em paralelo, o que a ficha já tem: atendimento(s), exames, peso, treino, alimentação e suplementos. Só leitura. */
export async function fetchReturnReportSource(args: { patientId: string; patientName: string; encounterId: string | null; periodFrom: string | null }): Promise<ReturnReportSource> {
  const { patientId, encounterId, periodFrom } = args;
  let encQ = supabase.from("clinical_encounters").select("id, finalized_at, template_snapshot, final_fields, return_on, is_demo").eq("patient_id", patientId).eq("status", "finalizado").not("finalized_at", "is", null);
  // Pedido a partir de um atendimento: vale ele, mesmo de demonstração (só o fechamento, que a pessoa preencheu; a anotação simulada fica fora).
  encQ = encounterId ? encQ.eq("id", encounterId) : encQ.eq("is_demo", false).order("finalized_at", { ascending: false }).limit(1);
  const [pat, enc, orders, docs, weights, workout, nutrition, supps] = await Promise.all([
    supabase.from("patients").select("id, goal, start_weight, current_weight, target_weight, height_cm").eq("id", patientId).maybeSingle(),
    encQ,
    supabase.from("exam_orders").select("id, title, created_at, items:exam_order_items ( name, status )").eq("patient_id", patientId).order("created_at", { ascending: false }).limit(5),
    supabase.from("patient_documents").select("id, exam_name, exam_date, kind, uploaded_at").eq("patient_id", patientId).eq("kind", "exam").order("uploaded_at", { ascending: false }).limit(20),
    getWeightSeries(patientId),
    getWorkoutPlan(patientId),
    getNutritionPlan(patientId),
    listPatientSupplements(patientId),
  ]);
  if (pat.error) throw pat.error;
  if (enc.error) throw enc.error;
  if (orders.error) throw orders.error;
  if (docs.error) throw docs.error;
  const p = (pat.data ?? {}) as Row;
  const from = periodFrom ?? "";

  const encounters: EncounterInput[] = ((enc.data ?? []) as Row[]).filter((e) => e.is_demo !== true).map((e) => ({
    id: String(e.id), finalizedAt: String(e.finalized_at), sections: Array.isArray(e.template_snapshot?.sections) ? e.template_snapshot.sections : [], fields: (e.final_fields ?? {}) as Row,
  }));
  const encIds = ((enc.data ?? []) as Row[]).map((e) => String(e.id));
  const docRows = encIds.length
    ? ((await supabase.from("clinical_documents").select("id, encounter_id, doc_type, title, signed_at, items").eq("patient_id", patientId).in("encounter_id", encIds).limit(40)).data ?? []) as Row[]
    : [];
  const docIds = docRows.map((d) => String(d.id));
  const marks = docIds.length ? ((await supabase.from("clinical_document_marks").select("document_id").in("document_id", docIds).eq("kind", "invalidated")).data ?? []) as Row[] : [];
  const invalid = new Set(marks.map((m) => String(m.document_id)));
  const docInputs: DocInput[] = docRows.filter((d) => !invalid.has(String(d.id))).map((d) => ({
    id: String(d.id), encounterId: d.encounter_id ?? null, docType: String(d.doc_type), title: String(d.title ?? ""), signedAt: d.signed_at ?? null,
    items: Array.isArray(d.items) ? (d.items as Row[]).map((i) => (typeof i === "string" ? i : String(i?.name ?? i?.title ?? i?.text ?? ""))).filter(Boolean) : [],
  }));
  const orderRows = (orders.data ?? []) as Row[];
  const orderInputs: OrderInput[] = orderRows.map((o) => ({ id: String(o.id), title: o.title ?? null, createdAt: String(o.created_at), items: ((o.items ?? []) as Row[]).map((i) => ({ name: String(i.name), status: String(i.status) })) }));
  // Peso atual = pesagem mais recente da série inteira (app + avaliações), mesmo antes do período do relatório; o peso do cadastro só sem série (D236).
  const latestKg = summarizeWeight(weights, p).current; // a mesma conta do painel
  const inPeriod = weights.filter((w) => !from || w.date.slice(0, 10) >= from).map((w) => ({ kg: Number(w.weight), at: w.date }));
  const wInputs: WeightInput[] = inPeriod.map((w) => ({ kg: w.kg, at: w.at }));
  const basics = { goal: p.goal ?? null, currentWeight: p.current_weight ?? null, targetWeight: p.target_weight ?? null, heightCm: p.height_cm ?? null };
  // Hipótese não entra no plano do paciente (Quadro #3428): os campos saem antes de montar os fatos.
  const set = retornoFacts(basics, encounters.map((e) => ({ ...e, sections: withoutHypotheses(e.sections) })), docInputs, orderInputs, wInputs);
  // Antes da migração a tabela não existe: o erro vira "nenhuma visível".
  const hyp = encIds.length
    ? await supabase.from("clinical_encounter_items").select("kind, text, position, patient_visible").in("encounter_id", encIds).in("kind", ["hipotese", "conduta"]).order("position", { ascending: true })
    : null;
  // Do fechamento vão as condutas e só a hipótese marcada como visível; diagnóstico não sai.
  const items = (hyp?.data ?? []) as Row[];
  const visibleHypotheses = items.filter((h) => h.kind === "hipotese" && h.patient_visible === true).map((h) => String(h.text));
  const closingConducts = items.filter((h) => h.kind === "conduta").map((h) => String(h.text));
  const closed = ((enc.data ?? []) as Row[])[0];
  const closingReturn = closed?.return_on ? { encounterId: String(closed.id), dueOn: String(closed.return_on) } : null;
  const facts: ReturnReportSource["facts"] = {};
  for (const f of set.facts) {
    const t = f.topic as keyof ReturnReportSource["facts"];
    if (["Achados", "Plano e condutas", "Medicações", "Exames pedidos"].includes(t)) (facts[t] ??= []).push(f.text);
  }

  const exams = orderRows.flatMap((o) => ((o.items ?? []) as Row[]).map((i) => ({ name: String(i.name), status: String(i.status), orderDate: asDate(o.created_at) })))
    .filter((e) => e.status === "pending" || (e.status === "received" && (!from || (e.orderDate ?? "").slice(0, 10) >= from)));
  const examDocs = ((docs.data ?? []) as Row[]).filter((d) => !from || String(d.uploaded_at).slice(0, 10) >= from).map((d) => ({ id: String(d.id), title: examName(d), date: asDate(d.exam_date ?? d.uploaded_at) }));

  return {
    patientName: args.patientName, goal: p.goal ?? null, weightKg: latestKg,
    targetKg: p.target_weight != null ? Number(p.target_weight) : null, heightCm: p.height_cm != null ? Number(p.height_cm) : null,
    weights: inPeriod, exams, examDocs, facts, periodFrom, visibleHypotheses, closingConducts, closingReturn, demoEncounter: closed?.is_demo === true,
    workout: workout ? { title: workout.title, days: workout.workouts.map((w) => ({ id: w.id, letter: w.letter, name: w.name, exercises: (w.workout_exercises ?? []).filter((e) => !e.kind || e.kind === "forca").length })), weekBlocks: workout.week_blocks ?? [] } : null,
    nutrition: nutrition ? { title: nutrition.title, meals: nutrition.meals.map((m) => ({ name: m.name, time: m.time, items: m.items ?? [], calories: m.calories, partial_calories: m.partial_calories })) } : null,
    supplements: supps.map((s) => ({ name: s.name, dose: s.dose, timeLabel: s.time_label, kind: s.kind ?? null, startsOn: s.starts_on ?? null, endsOn: s.ends_on ?? null, notes: s.notes ?? null })),
  };
}
