// Acesso ao guia educativo de IC (Quadro #3183): biblioteca da clínica, geração pela VertexAI, rascunho, aprovação, versões e exportação.
// Tudo passa pela RLS e pelas RPCs guide_* (acesso clínico ao paciente); a geração é a Edge Function vertexa-guia-documento.
import { supabase } from "@/lib/supabase";
import type { Biblioteca, GuiaDoc, GuiaFacts, GuiaModo } from "../../../supabase/functions/_shared/guiaIc/types";

export interface GuideModelInfo {
  id: string;
  model_key: string;
  name: string;
  version: string;
  condition_key: string;
}

/** Modelos que a clínica tem. A RLS só devolve para a equipe clínica da própria clínica: sem linha, o botão some. */
export async function listGuideModels(): Promise<GuideModelInfo[]> {
  const { data, error } = await supabase.from("guide_library_models").select("id, model_key, name, version, condition_key").eq("active", true).order("name");
  if (error) throw error;
  return (data ?? []) as unknown as GuideModelInfo[];
}

export async function getGuideLibrary(modelKey: string, version?: string): Promise<Biblioteca> {
  let q = supabase.from("guide_library_models").select("version, content").eq("model_key", modelKey);
  q = version ? q.eq("version", version) : q.eq("active", true);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(1);
  if (error) throw error;
  const row = (data ?? [])[0] as { version: string; content: Biblioteca } | undefined;
  if (!row) throw new Error("model_unavailable");
  return { ...row.content, versao: row.version };
}

export interface GuideDocRow {
  id: string;
  patient_id: string;
  model_key: string;
  version: number;
  status: "rascunho" | "aprovado" | "substituido";
  content: GuiaDoc;
  mode: GuiaModo;
  ai_model: string | null;
  prompt_version: string;
  library_version: string;
  generated_at: string;
  approved_at: string | null;
  exported_at: string | null;
  updated_at: string;
}

const DOC_COLS = "id, patient_id, model_key, version, status, content, mode, ai_model, prompt_version, library_version, generated_at, approved_at, exported_at, updated_at";

export async function getGuideDoc(id: string): Promise<GuideDocRow> {
  const { data, error } = await supabase.from("patient_guide_docs").select(DOC_COLS).eq("id", id).single();
  if (error) throw error;
  return data as unknown as GuideDocRow;
}

export interface GuideDocListItem {
  id: string;
  model_key: string;
  version: number;
  status: GuideDocRow["status"];
  mode: GuiaModo;
  ai_model: string | null;
  prompt_version: string;
  library_version: string;
  generated_at: string;
  generated_by_name: string | null;
  approved_at: string | null;
  approved_by_name: string | null;
  exported_at: string | null;
  export_channel: string | null;
  updated_at: string;
}

export async function listGuideDocs(patientId: string): Promise<GuideDocListItem[]> {
  const { data, error } = await supabase.rpc("guide_doc_list", { p_patient: patientId });
  if (error) throw error;
  return (data ?? []) as unknown as GuideDocListItem[];
}

/** Fatos do prontuário (medicamentos da prescrição, etc.). Os mesmos que a geração usa. */
export async function getGuideFacts(patientId: string): Promise<GuiaFacts> {
  const { data, error } = await supabase.rpc("guide_patient_facts", { p_patient: patientId });
  if (error) throw error;
  return data as unknown as GuiaFacts;
}

export async function saveGuideDoc(id: string, content: GuiaDoc): Promise<void> {
  const { error } = await supabase.rpc("guide_doc_save", { p_id: id, p_content: content });
  if (error) throw error;
}

export async function approveGuideDoc(id: string): Promise<void> {
  const { error } = await supabase.rpc("guide_doc_approve", { p_id: id });
  if (error) throw error;
}

export async function newGuideVersion(id: string): Promise<string> {
  const { data, error } = await supabase.rpc("guide_doc_new_version", { p_id: id });
  if (error) throw error;
  return String((data as { id: string }).id);
}

export type GuideExportChannel = "download" | "share" | "whatsapp";

export async function markGuideExported(id: string, channel: GuideExportChannel): Promise<void> {
  const { error } = await supabase.rpc("guide_doc_mark_exported", { p_id: id, p_channel: channel });
  if (error) throw error;
}

export interface GenerateGuideResult {
  mode: GuiaModo;
  doc_id: string;
  version: number;
  aviso: string | null;
}

export async function generateGuide(patientId: string, modelKey: string): Promise<GenerateGuideResult> {
  const { data, error } = await supabase.functions.invoke("vertexa-guia-documento", { body: { action: "generate", patient_id: patientId, model_key: modelKey } });
  if (error) {
    let code = "function_error";
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      try {
        const p = (await ctx.json()) as { error?: string };
        if (p?.error) code = String(p.error);
      } catch {
        // corpo não-JSON
      }
    } else if (ctx && typeof ctx.status === "number" && ctx.status === 404) code = "not_deployed";
    throw new Error(code);
  }
  return data as GenerateGuideResult;
}

/** Mensagem legível para o erro de geração ou de aprovação. */
export function guideErrorMessage(err: unknown): string {
  const m = ((err as { message?: string; hint?: string } | null) ?? {});
  const text = `${m.message ?? ""} ${m.hint ?? ""}`;
  if (/forbidden|GUIDE_FORBIDDEN/.test(text)) return "Você não tem acesso clínico a este paciente.";
  if (/model_unavailable/.test(text)) return "A sua clínica não tem este modelo.";
  if (/privacy_blocked/.test(text)) return "A geração foi bloqueada para proteger os dados do paciente. Nada foi enviado à IA.";
  if (/not_deployed/.test(text)) return "A geração com a VertexAI ainda não está publicada.";
  if (/GUIDE_MEDS_DIFFER|medications differ/.test(text)) return "Os medicamentos do documento não conferem com a prescrição cadastrada. Use \"Atualizar da prescrição\".";
  if (/GUIDE_UNCONFIRMED|not confirmed/.test(text)) return "Há campos preenchidos ainda sem conferência.";
  if (/GUIDE_LOCKED|not a draft/.test(text)) return "Este documento já foi aprovado. Crie uma nova versão para editar.";
  if (/GUIDE_NOT_APPROVED|not approved/.test(text)) return "Aprove o documento antes de enviar.";
  if (/GUIDE_LIBRARY/.test(text)) return "O documento tem seção ou ilustração fora da biblioteca aprovada.";
  return "Não foi possível concluir. Tente novamente.";
}
