// Ler PDF/foto — cliente da Edge Function `vertexa-doc-read` (a função só lê e deixa o rastro; quem grava é a Conferência).
import { supabase } from "@/lib/supabase";
import type { DocKind, DocReadResult } from "@/lib/domain/docImport";
import type { SuppReadResult } from "@/lib/domain/supplementImport";

export interface DocReadAnswer {
  mode: "demo" | "openai";
  read_id: string;
  result: DocReadResult;
  /** DOCX: texto extraído para mostrar ao lado dos campos (não é gravado). */
  doc_text?: string;
}

async function invokeFn<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("vertexa-doc-read", { body });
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
    }
    if (ctx && typeof ctx.status === "number" && ctx.status === 404 && code === "function_error") code = "not_deployed";
    throw new Error(code);
  }
  return data as T;
}

/** Acorda a função antes da leitura (chamado ao abrir o seletor de arquivo); falha aqui não importa. */
export const warmDocReader = () => { void invokeFn({ action: "ping" }).catch(() => undefined); };

export const readDocument = (patientId: string, kind: DocKind, filePath: string) =>
  invokeFn<DocReadAnswer>({ action: "read", patient_id: patientId, kind, file_path: filePath });

/** Plano alimentar em texto livre (Quadro #3428, C07): mesma Conferência da leitura de documento, sem arquivo. */
export const readDietText = (patientId: string, text: string) =>
  invokeFn<DocReadAnswer>({ action: "read_text", patient_id: patientId, kind: "dieta", text });

/** Treino ditado ou escrito (Quadro #3428): volta o mesmo rascunho da Conferência. */
export const readWorkoutText = (patientId: string, text: string) =>
  invokeFn<DocReadAnswer>({ action: "workout_text", patient_id: patientId, text });

export interface SupplementReadAnswer {
  mode: "demo" | "openai";
  read_id: string;
  result: SuppReadResult;
  /** DOCX: texto extraído para mostrar ao lado dos campos (não é gravado). */
  doc_text?: string;
}

/** Suplementos e manipulados: de um PDF/foto já enviado ao bucket, ou do texto colado pelo profissional (sem arquivo). */
export const readSupplementsFile = (patientId: string, filePath: string) =>
  invokeFn<SupplementReadAnswer>({ action: "read", patient_id: patientId, kind: "suplementos", file_path: filePath });
export const readSupplementsText = (patientId: string, text: string) =>
  invokeFn<SupplementReadAnswer>({ action: "read_text", patient_id: patientId, text });

/** Rastro da decisão (quem confirmou/descartou e quantos campos foram corrigidos — sem valores). */
/** Conferência por bloco (Quadro #2680): o que a tela manda para o rastro. O autor do bloco é o profissional logado (a função grava pelo JWT). */
export interface BlockLogEntry { block: string; at: string; checked: number; total: number }

export const resolveDocRead = (readId: string, decision: "confirmado" | "descartado", extra: { fieldsCorrected?: number; documentId?: string | null; blocks?: BlockLogEntry[] } = {}) =>
  invokeFn<{ ok: boolean }>({ action: "resolve", read_id: readId, decision, fields_corrected: extra.fieldsCorrected ?? 0, document_id: extra.documentId ?? null, ...(extra.blocks?.length ? { blocks: extra.blocks } : {}) });

const MESSAGES: Record<string, string> = {
  not_deployed: "A leitura de documentos ainda não está ativa neste ambiente. Nada foi salvo.",
  unauthenticated: "Sua sessão expirou. Entre de novo para importar.",
  forbidden: "Seu perfil não tem acesso a esta clínica.",
  sem_acesso: "Seu perfil não pode abrir os dados clínicos deste paciente.",
  sem_disciplina: "Você não tem a disciplina necessária para importar este tipo de documento.",
  file_not_found: "Não encontrei o arquivo enviado. Tente de novo.",
  file_too_large: "Arquivo muito grande. O limite é 15 MB.",
  unsupported_type: "Formato não suportado. Envie PDF, DOCX, JPG ou PNG.",
  unreadable_file: "Não consegui abrir este arquivo. Tente outro.",
  empty_text: "Cole o texto da suplementação antes de ler.",
  text_too_long: "Texto muito grande. Diminua e tente de novo.",
  library_unavailable: "A Biblioteca de exercícios não está disponível agora. Tente de novo em instantes.",
  already_resolved: "Esta leitura já foi decidida.",
};
export const friendlyDocReadError = (code: string) => MESSAGES[code] ?? "Não consegui ler o arquivo agora. Nada foi salvo. Tente de novo.";
