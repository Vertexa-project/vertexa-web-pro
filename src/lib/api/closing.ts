// Fechamento estruturado (Quadro #3428): leitura sob RLS do prontuário; escrita só pela RPC.
import { supabase } from "@/lib/supabase";
import { closingPayload, type ClosingData, type ReturnDays } from "@/lib/domain/closing";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function getClosing(encounterId: string): Promise<ClosingData> {
  const [enc, items] = await Promise.all([
    supabase.from("clinical_encounters").select("return_in_days, return_on, no_exams").eq("id", encounterId).maybeSingle(),
    supabase.from("clinical_encounter_items").select("kind, position, text, cid, patient_visible").eq("encounter_id", encounterId).order("position", { ascending: true }),
  ]);
  if (enc.error) throw enc.error;
  if (items.error) throw items.error;
  const e = (enc.data ?? {}) as Row;
  const of = (kind: string) => ((items.data ?? []) as Row[]).filter((i) => i.kind === kind);
  return {
    diagnoses: of("diagnostico").map((i) => ({ text: String(i.text), cid: String(i.cid ?? "") })),
    hypotheses: of("hipotese").map((i) => ({ text: String(i.text), visible: i.patient_visible === true })),
    conducts: of("conduta").map((i) => ({ text: String(i.text) })),
    noExams: e.no_exams === true,
    returnDays: (e.return_in_days ?? null) as ReturnDays | null,
    returnOn: (e.return_on ?? null) as string | null,
  };
}

export async function saveClosing(encounterId: string, data: ClosingData): Promise<void> {
  const { error } = await supabase.rpc("clinical_closing_save", { p_encounter: encounterId, p_data: closingPayload(data) });
  if (error) throw error;
}

export interface EncounterExam { id: string; title: string; items: string[] }
/** Pedidos de exame emitidos neste atendimento (documentos não anulados) e os exames de cada um. */
export async function listEncounterExams(encounterId: string): Promise<EncounterExam[]> {
  const { data, error } = await supabase.from("clinical_documents").select("id, title").eq("encounter_id", encounterId).eq("doc_type", "exames");
  if (error) throw error;
  const docs = (data ?? []) as Row[];
  if (docs.length === 0) return [];
  const ids = docs.map((d) => String(d.id));
  const [marks, orders] = await Promise.all([
    supabase.from("clinical_document_marks").select("document_id").in("document_id", ids).eq("kind", "invalidated"),
    supabase.from("exam_orders").select("document_id, items:exam_order_items ( name )").in("document_id", ids),
  ]);
  if (marks.error) throw marks.error;
  if (orders.error) throw orders.error;
  const invalid = new Set(((marks.data ?? []) as Row[]).map((m) => String(m.document_id)));
  const items = new Map(((orders.data ?? []) as Row[]).map((o) => [String(o.document_id), ((o.items ?? []) as Row[]).map((i) => String(i.name))]));
  return docs.filter((d) => !invalid.has(String(d.id))).map((d) => ({ id: String(d.id), title: String(d.title ?? "Pedido de exames"), items: items.get(String(d.id)) ?? [] }));
}
