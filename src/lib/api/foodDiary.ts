import { supabase } from "@/lib/supabase";
import type { FoodDiary } from "@/lib/domain/foodDiary";

const BUCKET = "food-photos";
const SIGNED_URL_TTL_SECONDS = 300; // 5 min: link temporário gerado no clique, nunca guardado

/** Diário alimentar do paciente (uma chamada, conta no servidor). Só equipe clínica da clínica dele; Recepção e Financeiro recebem erro de permissão. */
export async function getPatientFoodDiary(patientId: string, from: string, to: string): Promise<FoodDiary> {
  const { data, error } = await supabase.rpc("patient_food_diary", { p_patient: patientId, p_from: from, p_to: to });
  if (error) throw error;
  return data as FoodDiary;
}

/** Link temporário da foto do prato (bucket privado; a equipe clínica lê pela RLS do Storage). */
export async function getFoodPhotoUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
  if (error || !data?.signedUrl) throw error ?? new Error("Não foi possível abrir a foto.");
  return data.signedUrl;
}
