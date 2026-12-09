// Exames laboratoriais favoritos do profissional (#2684): camada de dados. Tudo por RPC (security definer); a tela não chama o Supabase direto.
import { supabase } from "@/lib/supabase";

/** Nomes favoritos de quem está logado, na ordem em que favoritou. Uma consulta só. */
export async function listLabFavorites(): Promise<string[]> {
  const { data, error } = await supabase.rpc("exam_lab_favorites_list");
  if (error) throw error;
  return ((Array.isArray(data) ? data : []) as Array<{ exam_name: string }>).map((r) => r.exam_name);
}

/** Favorita ou tira dos favoritos. Devolve true se o exame ficou favorito. */
export async function toggleLabFavorite(exam: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("exam_lab_favorite_toggle", { p_exam: exam });
  if (error) throw error;
  return data === true;
}
