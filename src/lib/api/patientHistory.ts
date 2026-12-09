// Histórico clínico do paciente · leitura. Sem migração: cada fonte já tem a sua leitura sob RLS; aqui elas rodam EM PARALELO
// (uma onda só, sem N+1) e o resultado é montado em lista única. Fonte que falha não derruba as outras.
import { supabase } from "@/lib/supabase";
import { getBodyAssessments } from "@/lib/api/assessments";
import { listEncounters } from "@/lib/api/clinical";
import { listDocuments } from "@/lib/api/clinicalDocs";
import { listPatientDocuments } from "@/lib/api/documents";
import { getPatientImportOrigin } from "@/lib/api/patientImportExport";
import { getPatientTimeline } from "@/lib/api/timeline";
import {
  activityItems,
  addendumItem,
  assessmentItem,
  clinicalDocItem,
  encounterItem,
  examOrderItem,
  fileItem,
  importOriginItem,
  recordText,
  sortHistory,
  weightItem,
  type AddendumRow,
  type ExamOrderRow,
  type HistoryItem,
} from "@/lib/domain/patientHistory";
import { buildPdfSections } from "@/lib/clinical/pdfModel";
import type { RecordFields } from "../../../supabase/functions/_shared/clinical/record";
import type { TemplateSnapshot } from "../../../supabase/functions/_shared/clinical/template";
import type { WeightLog } from "@/types/db";

export const SOURCE_LIMITS = { records: 100, activity: 300, documents: 200, weights: 200, orders: 100, addenda: 300 } as const;

export interface PatientHistoryResult {
  items: HistoryItem[];
  /** Fontes que não carregaram (nome em português). */
  failed: string[];
  /** Fontes que bateram no limite: pode haver registros mais antigos fora da lista. */
  truncated: string[];
}

const ADDENDA_SELECT =
  "id, encounter_id, text, created_at, author:professionals!author_professional_id ( profile:profiles!professionals_profile_id_fkey ( full_name ) )";
type RawAddendum = { id: string; encounter_id: string; text: string; created_at: string; author: { profile: { full_name: string | null } | null } | null };
const toAddendum = (r: RawAddendum): AddendumRow => ({
  id: r.id,
  encounter_id: r.encounter_id,
  text: r.text,
  created_at: r.created_at,
  author: r.author?.profile?.full_name ?? null,
});

async function listAddenda(patientId: string): Promise<AddendumRow[]> {
  const { data, error } = await supabase
    .from("clinical_addenda")
    .select(`${ADDENDA_SELECT}, encounter:clinical_encounters!inner ( patient_id )`)
    .eq("encounter.patient_id", patientId)
    .order("created_at", { ascending: false })
    .limit(SOURCE_LIMITS.addenda);
  if (error) throw error;
  return ((data ?? []) as unknown as RawAddendum[]).map(toAddendum);
}

interface RecordRow {
  encounter_id: string;
  fields: RecordFields;
  encounter: { template_snapshot: TemplateSnapshot } | null;
}
/** Prontuários preenchidos do paciente numa leitura só (texto do cartão e diagnósticos). */
async function listRecords(patientId: string): Promise<Map<string, { body: string; diagnoses: string[] }>> {
  const { data, error } = await supabase
    .from("clinical_records")
    .select("encounter_id, fields, encounter:clinical_encounters!inner ( patient_id, template_snapshot )")
    .eq("encounter.patient_id", patientId)
    .limit(SOURCE_LIMITS.records);
  if (error) throw error;
  const out = new Map<string, { body: string; diagnoses: string[] }>();
  for (const r of (data ?? []) as unknown as RecordRow[]) {
    const sections = r.encounter?.template_snapshot?.sections ?? [];
    out.set(r.encounter_id, recordText(buildPdfSections(sections, r.fields ?? {})));
  }
  return out;
}

async function listWeights(patientId: string): Promise<WeightLog[]> {
  const { data, error } = await supabase
    .from("weight_logs")
    .select("*")
    .eq("patient_id", patientId)
    .order("measured_at", { ascending: false })
    .limit(SOURCE_LIMITS.weights);
  if (error) throw error;
  return (data ?? []) as WeightLog[];
}

async function listOrders(patientId: string): Promise<ExamOrderRow[]> {
  const { data, error } = await supabase
    .from("exam_orders")
    .select("id, title, created_at, document_id, items:exam_order_items ( name, status, position )")
    .eq("patient_id", patientId)
    .order("created_at", { ascending: false })
    .limit(SOURCE_LIMITS.orders);
  if (error) throw error;
  type Raw = Omit<ExamOrderRow, "items"> & { items: Array<{ name: string; status: ExamOrderRow["items"][number]["status"]; position: number }> | null };
  return ((data ?? []) as unknown as Raw[]).map((o) => ({
    ...o,
    items: [...(o.items ?? [])].sort((a, b) => a.position - b.position).map(({ name, status }) => ({ name, status })),
  }));
}

export async function getPatientHistory(patientId: string, clinicId: string | null): Promise<PatientHistoryResult> {
  const sources = {
    "atendimentos": listEncounters(patientId),
    "notas e adendos": listAddenda(patientId),
    "texto dos prontuários": listRecords(patientId),
    "documentos clínicos": clinicId ? listDocuments(clinicId, { patientId }) : Promise.resolve([]),
    "pedidos de exame": listOrders(patientId),
    "arquivos enviados": listPatientDocuments(patientId),
    "pesos": listWeights(patientId),
    "avaliações corporais": getBodyAssessments(patientId),
    "atividade do app": getPatientTimeline(patientId, SOURCE_LIMITS.activity),
    "origem do cadastro": getPatientImportOrigin(patientId),
  };
  const names = Object.keys(sources) as Array<keyof typeof sources>;
  const settled = await Promise.allSettled(Object.values(sources));
  const ok = <K extends keyof typeof sources>(k: K): Awaited<(typeof sources)[K]> | null => {
    const r = settled[names.indexOf(k)];
    return r.status === "fulfilled" ? (r.value as Awaited<(typeof sources)[K]>) : null;
  };
  const failed = names.filter((_, i) => settled[i].status === "rejected");

  const items: HistoryItem[] = [];
  const encounters = ok("atendimentos") ?? [];
  const startedById = new Map(encounters.map((e) => [e.id, e.started_at]));
  const records = ok("texto dos prontuários");
  items.push(...encounters.map((e) => {
    const item = encounterItem(e);
    const rec = records?.get(e.id);
    return rec ? { ...item, body: rec.body, diagnoses: rec.diagnoses } : item;
  }));
  items.push(...(ok("notas e adendos") ?? []).map((a) => addendumItem(a, startedById.get(a.encounter_id) ?? null)));
  items.push(...(ok("documentos clínicos") ?? []).map(clinicalDocItem));
  items.push(...(ok("pedidos de exame") ?? []).map(examOrderItem).filter((i): i is HistoryItem => i !== null));
  items.push(...(ok("arquivos enviados") ?? []).map(fileItem));
  items.push(...(ok("pesos") ?? []).map(weightItem).filter((i): i is HistoryItem => i !== null));
  items.push(...(ok("avaliações corporais") ?? []).map(assessmentItem));
  items.push(...activityItems(ok("atividade do app") ?? []));
  const origin = ok("origem do cadastro");
  if (origin) items.push(importOriginItem(origin));

  const truncated: string[] = [];
  const hit = (label: string, n: number | undefined, limit: number) => {
    if (n !== undefined && n >= limit) truncated.push(label);
  };
  hit("atividade do app", ok("atividade do app")?.length, SOURCE_LIMITS.activity);
  hit("documentos clínicos", ok("documentos clínicos")?.length, SOURCE_LIMITS.documents);
  hit("pesos", ok("pesos")?.length, SOURCE_LIMITS.weights);
  hit("pedidos de exame", ok("pedidos de exame")?.length, SOURCE_LIMITS.orders);
  hit("notas e adendos", ok("notas e adendos")?.length, SOURCE_LIMITS.addenda);

  return { items: sortHistory(items), failed, truncated };
}

// ---------------------------------------------------------------- Imprimir atendimentos
export interface PrintableEncounter {
  id: string;
  started_at: string;
  finalized_at: string | null;
  is_demo: boolean;
  template_snapshot: TemplateSnapshot;
  fields: RecordFields;
  addenda: AddendumRow[];
}
export const MAX_PRINT_ENCOUNTERS = 60;

/** Prontuário preenchido dos atendimentos pedidos: 3 leituras em paralelo (atendimentos, registros, adendos), seja qual for a quantidade. */
export async function getEncountersForPrint(ids: string[]): Promise<PrintableEncounter[]> {
  if (ids.length === 0) return [];
  const [enc, rec, add] = await Promise.all([
    supabase.from("clinical_encounters").select("id, started_at, finalized_at, is_demo, template_snapshot").in("id", ids),
    supabase.from("clinical_records").select("encounter_id, fields").in("encounter_id", ids),
    supabase.from("clinical_addenda").select(ADDENDA_SELECT).in("encounter_id", ids).order("created_at", { ascending: true }),
  ]);
  if (enc.error) throw enc.error;
  if (rec.error) throw rec.error;
  if (add.error) throw add.error;
  const fieldsBy = new Map(((rec.data ?? []) as Array<{ encounter_id: string; fields: RecordFields }>).map((r) => [r.encounter_id, r.fields]));
  const addendaBy = new Map<string, AddendumRow[]>();
  for (const r of ((add.data ?? []) as unknown as RawAddendum[]).map(toAddendum)) addendaBy.set(r.encounter_id, [...(addendaBy.get(r.encounter_id) ?? []), r]);
  return ((enc.data ?? []) as Array<Omit<PrintableEncounter, "fields" | "addenda">>).map((e) => ({
    ...e,
    fields: fieldsBy.get(e.id) ?? {},
    addenda: addendaBy.get(e.id) ?? [],
  }));
}
