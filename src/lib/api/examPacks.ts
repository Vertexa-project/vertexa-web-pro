// Blocos de exames salvos (#3428 C09): camada de dados, só por RPC.
import type { ExamTemplateScope } from "@/lib/api/examTemplates";
import type { PackItem } from "@/lib/domain/examPack";
import { supabase } from "@/lib/supabase";

export interface ExamPackRow { id: string; scope: ExamTemplateScope; title: string; items: PackItem[]; can_edit: boolean }

export async function listExamPacks(): Promise<ExamPackRow[]> {
  const { data, error } = await supabase.rpc("exam_pack_list");
  if (error) throw error;
  return (data ?? []) as ExamPackRow[];
}
export async function saveExamPack(v: { title: string; items: PackItem[] }): Promise<string> {
  const { data, error } = await supabase.rpc("exam_pack_save", { p_id: null, p_scope: "personal", p_title: v.title, p_items: v.items });
  if (error) throw error;
  return data as string;
}
export async function archiveExamPack(v: { id: string; archived: boolean }): Promise<void> {
  const { error } = await supabase.rpc("exam_pack_archive", { p_id: v.id, p_archived: v.archived });
  if (error) throw error;
}
