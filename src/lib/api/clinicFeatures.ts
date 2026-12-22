// Opções por clínica (tabela clinic_features): leitura pela própria clínica, escrita só pelo admin (RPC).
import { supabase } from "@/lib/supabase";

export async function listClinicFeatures(clinicId: string): Promise<Record<string, boolean>> {
  const { data, error } = await supabase.from("clinic_features").select("feature_key, enabled").eq("clinic_id", clinicId);
  if (error) throw error;
  return Object.fromEntries(((data ?? []) as Array<{ feature_key: string; enabled: boolean }>).map((r) => [r.feature_key, r.enabled]));
}

export async function setClinicFeature(clinicId: string, key: string, enabled: boolean): Promise<void> {
  const { error } = await supabase.rpc("clinic_feature_set", { p_clinic: clinicId, p_key: key, p_enabled: enabled });
  if (error) throw error;
}
