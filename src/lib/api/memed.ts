// Quadro #2569 — Memed: chamadas do painel. Chaves da Memed NUNCA passam por aqui: a edge function memed-prescriber devolve só o token do prescritor.
import { supabase } from "@/lib/supabase";
import { MemedApiError } from "@/lib/domain/memed";

export interface MemedSession {
  token: string; env: "homologacao" | "producao"; script_url: string;
  patient: { idExterno: string; nome: string; email?: string; data_nascimento?: string; sexo?: string };
  workplace: { local_name: string; cnes?: string };
}

async function invoke<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("memed-prescriber", { body });
  if (error) {
    let code = "memed_indisponivel"; let missing: string[] = []; let detail = "";
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      try { const p = (await ctx.json()) as { error?: string; missing?: string[]; detail?: string }; if (p?.error) code = p.error; missing = p?.missing ?? []; detail = p?.detail ?? ""; } catch { /* corpo não-JSON */ }
    }
    throw new MemedApiError(code, missing, detail);
  }
  return data as T;
}

export const getMemedSession = (patientId: string) => invoke<MemedSession>({ action: "token", patient_id: patientId });
export const registerMemedPrescription = (patientId: string, prescription: unknown) =>
  invoke<{ document_id: string; duplicate: boolean; doc_type: string; pdf: boolean }>({ action: "register", patient_id: patientId, prescription });
export const deleteMemedPrescription = (prescriptionId: string | number) => invoke<{ found: boolean; already?: boolean }>({ action: "delete", prescription_id: prescriptionId });
export const getMemedPdfUrl = (documentId: string) => invoke<{ url: string }>({ action: "pdf", document_id: documentId });

export interface MemedProfile { professional_id: string; registry_number: string | null; cpf: string | null; birth_date: string | null; council_uf: string | null }
export async function getMemedProfile(): Promise<MemedProfile> {
  const { data, error } = await supabase.rpc("memed_profile_get");
  if (error) throw error;
  return data as MemedProfile;
}
export async function saveMemedProfile(i: { cpf: string; birthDate: string; uf: string }): Promise<MemedProfile> {
  const { data, error } = await supabase.rpc("memed_profile_save", { p_cpf: i.cpf, p_birth_date: i.birthDate || null, p_uf: i.uf });
  if (error) throw error;
  return data as MemedProfile;
}
