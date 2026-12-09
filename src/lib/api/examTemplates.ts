// Modelos de pedido de exame (#2660 E3): camada de dados. Tudo por RPC (security definer); as telas não chamam o Supabase direto.
import { supabase } from "@/lib/supabase";
import type { ExamCid } from "@/lib/domain/examRequest";

/** plataforma = modelo Vertexa (só leitura), clinica = da clínica, pessoal = do profissional. */
export type ExamTemplateOrigin = "plataforma" | "clinica" | "pessoal";
export type ExamTemplateScope = "institutional" | "personal";

export interface ExamTemplateRow {
  id: string; origin: ExamTemplateOrigin; scope: ExamTemplateScope; title: string; requests: string; evaluates: string | null;
  base_justification: string; cids: ExamCid[]; orientations: string[]; version: number; archived_at: string | null; owner_name: string | null;
  can_edit: boolean; used_count: number; updated_at: string;
}

export interface SaveExamTemplateInput {
  id: string | null; scope: ExamTemplateScope; title: string; requests: string; evaluates: string; base: string; cids: ExamCid[]; orientations: string[];
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const listExamTemplates = (includeArchived: boolean) => rpc<ExamTemplateRow[]>("exam_template_list", { p_include_archived: includeArchived });
export const saveExamTemplate = (i: SaveExamTemplateInput) =>
  rpc<string>("exam_template_save", { p_id: i.id, p_scope: i.scope, p_title: i.title, p_requests: i.requests, p_evaluates: i.evaluates, p_base: i.base, p_cids: i.cids, p_orientations: i.orientations });
export const duplicateExamTemplate = (id: string, scope: ExamTemplateScope) => rpc<string>("exam_template_duplicate", { p_id: id, p_scope: scope });
export const archiveExamTemplate = (id: string, archived: boolean) => rpc<void>("exam_template_archive", { p_id: id, p_archived: archived });
