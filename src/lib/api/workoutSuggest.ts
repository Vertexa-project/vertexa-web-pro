import { supabase } from "@/lib/supabase";
import { keywordsFromRows, type Keyword } from "@/lib/domain/workoutSuggest";

// Sugestão pelo nome do treino (Quadro #2695): palavras-chave, histórico do profissional (90 dias) e eventos de uso. Só leitura e um insert leve.
export async function listMuscleKeywords(): Promise<Keyword[]> {
  const { data, error } = await supabase.from("muscle_keywords").select("keyword, groups");
  if (error) throw error;
  return keywordsFromRows(data as { keyword: string; groups: string[] }[] | null);
}

/** Exercícios que o profissional mais usou nos últimos 90 dias (library_id → vezes). 42501 = sem a disciplina de treino: devolve vazio. */
export async function getSuggestHistory(groups: string[]): Promise<Record<string, number>> {
  const { data, error } = await supabase.rpc("workout_suggest_history", { p_groups: groups });
  if (error) {
    if ((error as { code?: string }).code === "42501") return {};
    throw error;
  }
  const out: Record<string, number> = {};
  for (const r of (data ?? []) as { library_id: string; uses: number | string }[]) out[r.library_id] = Number(r.uses);
  return out;
}

export type SuggestionEventKind = "added" | "added_all" | "swapped" | "shown" | "saved";
export interface SuggestionEvent { kind: SuggestionEventKind; libraryId?: string | null; fromLibraryId?: string | null; ms?: number | null; n?: number | null }

/** Registra o uso da sugestão. Nunca atrapalha a tela: falha de medição é engolida. */
export async function recordSuggestionEvent(patientId: string, e: SuggestionEvent): Promise<void> {
  try {
    await supabase.rpc("workout_suggestion_event", { p_patient_id: patientId, p_kind: e.kind, p_library_id: e.libraryId ?? null, p_from_library_id: e.fromLibraryId ?? null, p_ms: e.ms ?? null, p_n: e.n ?? null });
  } catch {
    /* medição não pode quebrar o editor */
  }
}
