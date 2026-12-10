// Documentos ao paciente (#2570 E7): camada de dados. Tudo por RPC (security definer pdoc_*); as telas não chamam o Supabase direto.
import { supabase } from "@/lib/supabase";
import type { PdocContext } from "@/lib/domain/patientDocs";

export type PdocOrigin = "plataforma" | "clinica" | "pessoal";
export type PdocScope = "institutional" | "personal";
export interface PdocTemplateRow {
  id: string; origin: PdocOrigin; scope: PdocScope; title: string; body: string; version: number; archived_at: string | null; owner_name: string | null;
  can_edit: boolean; used_count: number; updated_at: string;
}
export interface SavePdocTemplateInput { id: string | null; scope: PdocScope; title: string; body: string }
export interface PdocProfile { professional_id: string; name: string | null; registry_number: string | null; specialty: string | null; address: string | null; phone: string | null }
export interface PdocHeader { professional_address: string | null; professional_phone: string | null; place: string | null; event_start: string | null; event_end: string | null; template_title: string | null }
export interface IssuePdocInput {
  patientId: string; templateId: string | null; title: string; content: string; eventStart: string | null; eventEnd: string | null; place: string;
  agendaAppointmentId: string | null; encounterId: string | null; cpf: string; address: string; requestId: string;
}

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const listPdocTemplates = (includeArchived: boolean) => rpc<PdocTemplateRow[]>("pdoc_template_list", { p_include_archived: includeArchived });
export const savePdocTemplate = (i: SavePdocTemplateInput) => rpc<string>("pdoc_template_save", { p_id: i.id, p_scope: i.scope, p_title: i.title, p_body: i.body });
export const duplicatePdocTemplate = (id: string, scope: PdocScope) => rpc<string>("pdoc_template_duplicate", { p_id: id, p_scope: scope });
export const archivePdocTemplate = (id: string, archived: boolean) => rpc<void>("pdoc_template_archive", { p_id: id, p_archived: archived });

export const getPdocContext = (patientId: string, agendaAppointmentId?: string | null, encounterId?: string | null) =>
  rpc<PdocContext>("pdoc_context", { p_patient: patientId, p_agenda_appointment: agendaAppointmentId ?? null, p_encounter: encounterId ?? null });
export const issuePdoc = (i: IssuePdocInput) =>
  rpc<{ document_id: string; already: boolean }>("pdoc_issue", {
    p_patient: i.patientId, p_template: i.templateId, p_title: i.title, p_content: i.content, p_event_start: i.eventStart, p_event_end: i.eventEnd, p_place: i.place || null,
    p_agenda_appointment: i.agendaAppointmentId, p_encounter: i.encounterId,
    p_patient_extra: { cpf: i.cpf.replace(/\D/g, "") || null, address: i.address.trim() || null }, p_request_id: i.requestId,
  });
export const getPdocHeader = (docId: string) => rpc<PdocHeader | null>("pdoc_header", { p_doc: docId });

export const getPdocProfile = () => rpc<PdocProfile>("pdoc_profile_get", { p_professional: null });
export const savePdocProfile = (i: { registry: string; address: string; phone: string }) =>
  rpc<PdocProfile>("pdoc_profile_save", { p_professional: null, p_registry: i.registry, p_address: i.address, p_phone: i.phone });
