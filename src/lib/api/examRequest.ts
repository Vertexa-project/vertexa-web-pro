// Pedido de exames (#2660 E3): justificativa por IA (Edge Function) e emissão (RPC). A função só lê; quem grava é exam_request_issue, depois da revisão.
import { invokeFn } from "@/lib/api/clinical";
import { supabase } from "@/lib/supabase";
import type { ExamBlock, ExamCid, IssuedExamBlock } from "@/lib/domain/examRequest";

export interface JustificationItem { template_id: string; justification: string; mode: "demo" | "openai"; notes: string[] }
export interface CidSuggestion { code: string; label: string; source: string }
export interface JustificationResult { mode: "demo" | "openai"; encounter_date: string | null; facts: Array<{ label: string; text: string }>; items: JustificationItem[]; missing?: string[]; cid?: { suggestions: CidSuggestion[]; note: string | null } }

/** Exame sem modelo salvo (avulso ou o conjunto de laboratoriais): `key` volta em `template_id` da resposta. */
export interface ExtraExam { key: string; title: string; requests: string; base: string }

/** Escreve a justificativa de cada modelo a partir do atendimento (o indicado ou o mais recente). Sem chave da IA, monta pelas regras (demonstração).
 *  `dataText` = «Dados usados» ajustados pela médica; sem ele, vale o prontuário. */
export const generateJustifications = (patientId: string, templateIds: string[], encounterId?: string | null, extras: ExtraExam[] = [], dataText?: string) =>
  invokeFn<JustificationResult>("vertexa-exame-justificativa", { patient_id: patientId, template_ids: templateIds, ...(extras.length ? { extras } : {}), ...(dataText !== undefined ? { data_text: dataText } : {}), ...(encounterId ? { encounter_id: encounterId } : {}) });

/** Só os dados do prontuário (e o CID sugerido), para ver e ajustar antes de escrever. */
export const loadExamFacts = (patientId: string, encounterId?: string | null) =>
  invokeFn<JustificationResult>("vertexa-exame-justificativa", { action: "facts", patient_id: patientId, template_ids: [], ...(encounterId ? { encounter_id: encounterId } : {}) });

export interface IssueResult { document_id: string; order_id: string | null; already: boolean }

/** Emite: cria o documento (tipo exames) e o pedido da fila da Secretária numa transação só. `requestId` repete o mesmo clique sem duplicar. */
export async function issueExamRequest(args: { patientId: string; encounterId: string | null; blocks: ExamBlock[]; dueOn: string | null; requestId: string }): Promise<IssueResult> {
  const { data, error } = await supabase.rpc("exam_request_issue", {
    p_patient: args.patientId, p_encounter: args.encounterId, p_due_on: args.dueOn, p_request_id: args.requestId,
    p_blocks: args.blocks.map((b) => ({ template_id: b.templateId, title: b.title.trim(), requests: b.requests.trim(), justification: b.justification.trim(), cids: b.cids, orientations: b.orientations })),
  });
  if (error) throw error;
  return data as IssueResult;
}

/** Exames do documento emitido (para o PDF). */
export async function getExamBlocks(docId: string): Promise<IssuedExamBlock[]> {
  const { data, error } = await supabase.rpc("doc_exam_blocks", { p_doc: docId });
  if (error) throw error;
  return ((Array.isArray(data) ? data : []) as Array<Omit<IssuedExamBlock, "cids"> & { cids: ExamCid[] | null }>).map((b) => ({ ...b, cids: b.cids ?? [], orientations: b.orientations ?? [] }));
}

/** Dos códigos informados, quais existem na tabela oficial CID-10. */
export async function knownCids(codes: string[]): Promise<string[]> {
  const { data, error } = await supabase.from("cid10_codes").select("code").in("code", codes);
  if (error) throw error;
  return (data ?? []).map((r) => String(r.code));
}

export type ExamPdfLayout = "separate" | "together";
/** Forma do PDF escolhida para o pedido (uma folha por exame ou tudo junto). Nunca escolhida = null. */
export async function getExamLayout(docId: string): Promise<ExamPdfLayout | null> {
  const { data, error } = await supabase.from("clinical_document_exam_layouts").select("layout").eq("document_id", docId).maybeSingle();
  if (error) throw error;
  return (data?.layout as ExamPdfLayout | undefined) ?? null;
}
export async function saveExamLayout(docId: string, layout: ExamPdfLayout): Promise<void> {
  const { error } = await supabase.rpc("doc_exam_layout_set", { p_doc: docId, p_layout: layout });
  if (error) throw error;
}
