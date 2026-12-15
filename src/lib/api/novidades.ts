// Novidades do app (Quadro #3017, Entrega 4): avisos da clínica. Leitura e escrita direto na tabela, protegidas por RLS
// (public.clinic_announcements): só admin, gestor e profissional clínico da PRÓPRIA clínica. Arquivar = archived_at (não há apagar).
import { supabase } from "@/lib/supabase";
import type { AnnouncementInput, AnnouncementRow } from "@/lib/domain/novidades";

const COLS = "id, clinic_id, title, body, pinned, published_at, archived_at, created_at, updated_at";
/** Teto de segurança da lista do painel; a clínica não passa disso na prática. */
export const LIST_LIMIT = 200;

export async function listAnnouncements(clinicId: string): Promise<AnnouncementRow[]> {
  const { data, error } = await supabase.from("clinic_announcements").select(COLS).eq("clinic_id", clinicId)
    .order("published_at", { ascending: false }).limit(LIST_LIMIT);
  if (error) throw error;
  return (data ?? []) as AnnouncementRow[];
}

export async function createAnnouncement(clinicId: string, v: AnnouncementInput): Promise<AnnouncementRow> {
  const { data, error } = await supabase.from("clinic_announcements")
    .insert({ clinic_id: clinicId, title: v.title.trim(), body: v.body.trim(), pinned: v.pinned }).select(COLS).single();
  if (error) throw error;
  return data as AnnouncementRow;
}

export async function updateAnnouncement(id: string, patch: Partial<AnnouncementInput> & { archived?: boolean }): Promise<void> {
  const row: Record<string, unknown> = {};
  if (patch.title !== undefined) row.title = patch.title.trim();
  if (patch.body !== undefined) row.body = patch.body.trim();
  if (patch.pinned !== undefined) row.pinned = patch.pinned;
  if (patch.archived !== undefined) row.archived_at = patch.archived ? new Date().toISOString() : null;
  const { data, error } = await supabase.from("clinic_announcements").update(row).eq("id", id).select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw Object.assign(new Error("not allowed"), { code: "42501" });
}
