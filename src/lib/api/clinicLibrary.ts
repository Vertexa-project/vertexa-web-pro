// Biblioteca da clínica (#3428 C25): dados que saem nos documentos, PDFs próprios (bucket privado clinic-library) e texto personalizado da cartilha.
import { supabase } from "@/lib/supabase";
import type { Biblioteca } from "../../../supabase/functions/_shared/guiaIc/types";

export const BOOKLET_FIELDS = ["professional", "registry", "specialties", "contact", "site", "instagram", "qr_link", "qr_caption"] as const;
export type BookletField = (typeof BOOKLET_FIELDS)[number];
export type BookletProfile = Record<BookletField, string | null>;

export const LIBRARY_CATEGORY = { orientacao: "Orientação", protocolo: "Protocolo", termo: "Termo", cartilha: "Cartilha", outro: "Outro" } as const;
export type LibraryCategory = keyof typeof LIBRARY_CATEGORY;
export interface LibraryDoc { id: string; title: string; category: LibraryCategory; file_path: string; file_size_bytes: number; pages: number; created_at: string; archived_at: string | null }
export interface GuideModelRow { id: string; model_key: string; name: string; version: string; content: Biblioteca & { personalizado?: { em: string; por: string | null; base: string } } }

const BUCKET = "clinic-library";
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export async function getBookletProfile(clinicId: string): Promise<BookletProfile | null> {
  const { data, error } = await supabase.from("clinic_booklet_profile").select(BOOKLET_FIELDS.join(", ")).eq("clinic_id", clinicId).maybeSingle();
  if (error) throw error;
  return data as unknown as BookletProfile | null;
}
export const saveBookletProfile = (clinicId: string, p: BookletProfile) => rpc<void>("booklet_profile_save", { p_clinic: clinicId, p_data: p });

export async function listLibraryDocs(clinicId: string, archived = false): Promise<LibraryDoc[]> {
  let q = supabase.from("clinic_library_docs").select("id, title, category, file_path, file_size_bytes, pages, created_at, archived_at").eq("clinic_id", clinicId);
  if (!archived) q = q.is("archived_at", null);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(300);
  if (error) throw error;
  return (data ?? []) as unknown as LibraryDoc[];
}
export async function addLibraryDoc(clinicId: string, i: { file: File; title: string; category: LibraryCategory; pages: number }): Promise<string> {
  const path = `${clinicId}/${crypto.randomUUID()}.pdf`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, i.file, { contentType: "application/pdf", upsert: false });
  if (error) throw error;
  return rpc<string>("clinic_library_doc_add", { p_clinic: clinicId, p_title: i.title, p_category: i.category, p_path: path, p_pages: i.pages });
}
export const archiveLibraryDoc = (id: string, archived: boolean) => rpc<void>("clinic_library_doc_archive", { p_id: id, p_archived: archived });
export async function downloadLibraryDoc(path: string): Promise<Blob> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error) throw error;
  return data;
}

export async function listGuideLibrary(clinicId: string): Promise<GuideModelRow[]> {
  const { data, error } = await supabase.from("guide_library_models").select("id, model_key, name, version, content").eq("clinic_id", clinicId).eq("active", true).order("name");
  if (error) throw error;
  return (data ?? []) as unknown as GuideModelRow[];
}
export const customizeGuide = (clinicId: string, modelKey: string, sections: Biblioteca["secoes"]) => rpc<string>("guide_library_customize", { p_clinic: clinicId, p_model_key: modelKey, p_sections: sections });
export const restoreGuide = (clinicId: string, modelKey: string) => rpc<void>("guide_library_restore", { p_clinic: clinicId, p_model_key: modelKey });
