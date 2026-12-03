// Painel de Expedições (Quadro #2280, Entrega 5): RPCs SECURITY DEFINER da equipe da PRÓPRIA clínica.
// O servidor decide quem pode (ligar = admin; criar/editar/arquivar/acompanhar = admin, clínico ou gestor; Recepção/Financeiro/Estoque recusados),
// calcula duração e meta (dias × 100 m) e só devolve AGREGADOS (nenhum nome de paciente).
import { supabase } from "@/lib/supabase";

export type ExpeditionMode = "solo" | "cordada" | "ambos";
export type ExpeditionStatus = "aberta" | "em_breve" | "encerrada" | "arquivada";

export interface PanelExpedition {
  id: string; slug: string; title: string; kind: "temporada" | "sempre" | "clinica" | "coletiva"; mode: ExpeditionMode;
  description: string | null; cover_url: string | null; window_start: string | null; window_end: string | null;
  duration_days: number; goal_meters: number; season_label: string | null; is_active: boolean; status: ExpeditionStatus;
  enrolled: number; active: number;
  /** com inscritos, só nome, texto e capa mudam (datas e modo ficam travados) */
  locked: boolean;
}
export interface ExpeditionsOverview {
  enabled: boolean; enabled_at: string | null; is_admin: boolean; day_rule: string; day_meters: number; min_days: number; max_days: number;
  clinic: PanelExpedition[]; catalog: PanelExpedition[];
}
export interface ExpeditionInput { title: string; description: string; coverUrl: string; start: string; end: string; mode: ExpeditionMode }

export interface StatsItem {
  expedition_id: string; title: string; kind: string; from_clinic: boolean; is_active: boolean; window_start: string | null; window_end: string | null; mode: ExpeditionMode;
  enrolled: number; active: number; completed: number; cordadas: number; cordadas_active: number; days_7: number; days_30: number;
}
export interface CollectiveGoal { goal: number; meters: number; contributors: number; reached: boolean; remaining: number; month_start: string; month_end: string }
export interface ExpeditionsStats {
  today: string;
  totals: { patients: number; active_patients: number; days_7: number; days_30: number; cordadas_active: number };
  items: StatsItem[]; collective: CollectiveGoal;
}

export const COVER_BUCKET = "expedition-covers";
export const COVER_MAX_BYTES = 2 * 1024 * 1024;
export const COVER_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export async function getExpeditionsOverview(clinicId: string): Promise<ExpeditionsOverview> {
  const { data, error } = await supabase.rpc("clinic_expeditions_overview", { p_clinic: clinicId });
  if (error) throw error;
  return data as ExpeditionsOverview;
}

export async function setClinicExpeditions(clinicId: string, enabled: boolean): Promise<{ enabled: boolean; enabled_at: string | null }> {
  const { data, error } = await supabase.rpc("set_clinic_expeditions", { p_clinic: clinicId, p_enabled: enabled });
  if (error) throw error;
  return data as { enabled: boolean; enabled_at: string | null };
}

const args = (i: ExpeditionInput) => ({
  p_title: i.title, p_description: i.description.trim() === "" ? null : i.description, p_cover_url: i.coverUrl.trim() === "" ? null : i.coverUrl.trim(),
  p_start: i.start, p_end: i.end, p_mode: i.mode,
});

export async function createClinicExpedition(clinicId: string, input: ExpeditionInput): Promise<{ id: string; duration_days: number; goal_meters: number }> {
  const { data, error } = await supabase.rpc("create_clinic_expedition", { p_clinic: clinicId, ...args(input) });
  if (error) throw error;
  return data as { id: string; duration_days: number; goal_meters: number };
}

export async function updateClinicExpedition(clinicId: string, expeditionId: string, input: ExpeditionInput): Promise<{ id: string; duration_days: number; goal_meters: number }> {
  const { data, error } = await supabase.rpc("update_clinic_expedition", { p_clinic: clinicId, p_expedition: expeditionId, ...args(input) });
  if (error) throw error;
  return data as { id: string; duration_days: number; goal_meters: number };
}

export async function archiveClinicExpedition(clinicId: string, expeditionId: string, archived: boolean): Promise<{ id: string; archived: boolean }> {
  const { data, error } = await supabase.rpc("archive_clinic_expedition", { p_clinic: clinicId, p_expedition: expeditionId, p_archived: archived });
  if (error) throw error;
  return data as { id: string; archived: boolean };
}

export async function getExpeditionsStats(clinicId: string): Promise<ExpeditionsStats> {
  const { data, error } = await supabase.rpc("clinic_expedition_stats", { p_clinic: clinicId });
  if (error) throw error;
  return data as ExpeditionsStats;
}

/** Envia a capa para a pasta da clínica no bucket público (a policy só deixa a equipe da própria clínica gravar) e devolve a URL pública. */
export async function uploadExpeditionCover(clinicId: string, file: File): Promise<string> {
  const ext = COVER_TYPES[file.type];
  if (!ext) throw Object.assign(new Error("tipo"), { hint: "COVER_TYPE" });
  if (file.size > COVER_MAX_BYTES) throw Object.assign(new Error("tamanho"), { hint: "COVER_SIZE" });
  const path = `${clinicId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(COVER_BUCKET).upload(path, file, { contentType: file.type, upsert: false, cacheControl: "31536000" });
  if (error) throw error;
  return supabase.storage.from(COVER_BUCKET).getPublicUrl(path).data.publicUrl;
}
