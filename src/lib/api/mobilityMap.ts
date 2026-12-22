import { supabase } from "@/lib/supabase";
import type { MobilityData } from "@/lib/domain/mobilitySuggest";

export const EMPTY_MOBILITY: MobilityData = { rows: [], reviews: [] };

/** Tabela fixa + revisões da clínica (RLS). Sem a migração no banco, volta vazio: a tela só não sugere. */
export async function loadMobilityData(): Promise<MobilityData> {
  const [map, reviews] = await Promise.all([
    supabase.from("muscle_mobility_map").select("muscle, library_id, position"),
    supabase.from("muscle_mobility_reviews").select("muscle, library_ids, reviewed_by_name, reviewed_at"),
  ]);
  if (map.error) return EMPTY_MOBILITY;
  return { rows: (map.data ?? []) as MobilityData["rows"], reviews: (reviews.error ? [] : reviews.data ?? []) as MobilityData["reviews"] };
}

/** Só médico(a) da clínica (o banco confere). */
export async function approveMobility(muscles: string[]): Promise<void> {
  const { error } = await supabase.rpc("mobility_map_review", { p_muscles: muscles });
  if (error) throw error;
}
