import { supabase } from "@/lib/supabase";
import { captureException } from "@/lib/observability/sentry";
import type { BodyAssessment, ProgressPhoto } from "@/types/db";
import type { Crop } from "@/lib/domain/photoFrame";
import { shrinkPhoto } from "@/lib/domain/photoShrink";
import { photoStorageKey, validatePhotoFile, type PhotoPose } from "@/lib/domain/photoPose";
import type { AssessmentPayload } from "@/lib/domain/anthropometry";

// Bucket PRIVADO de fotos desde WP-STORAGE P1 (public=false). Exibição = createSignedUrl.
const PROGRESS_PHOTOS_BUCKET = "progress-photos";
const PROGRESS_PHOTO_SIGNED_URL_TTL_SECONDS = 600; // 10 min — mesma janela dos documentos.

/** Foto de progresso já resolvida p/ exibição: `display_url` = signed URL, fallback legado ou null. */
export type ProgressPhotoWithUrl = ProgressPhoto & { display_url: string | null };

/** Avaliações corporais em ordem cronológica (asc) — pronto para o gráfico de evolução. */
export async function getBodyAssessments(patientId: string): Promise<BodyAssessment[]> {
  const { data, error } = await supabase
    .from("body_assessments")
    .select("*")
    .eq("patient_id", patientId)
    .order("assessed_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as BodyAssessment[];
}

export async function getProgressPhotos(patientId: string): Promise<ProgressPhoto[]> {
  const { data, error } = await supabase
    .from("progress_photos")
    .select("*")
    .eq("patient_id", patientId)
    .order("taken_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as ProgressPhoto[];
}

/**
 * Resolve a URL de exibição de UMA foto (bucket privado desde WP-STORAGE P1):
 *  - `storage_path` presente ⇒ createSignedUrl (TTL curto, NUNCA persistida);
 *  - `storage_path` null (linha legada) ⇒ fallback p/ `photo_url` (URL pública legada);
 *  - erro ao assinar ⇒ reporta ao Sentry (source:"storage", SEM PII — só o erro/tags) e
 *    retorna null (a tela mostra placeholder; NÃO quebra).
 */
export async function resolveProgressPhotoDisplayUrl(
  photo: Pick<ProgressPhoto, "storage_path" | "photo_url">,
): Promise<string | null> {
  if (photo.storage_path) {
    try {
      const { data, error } = await supabase.storage
        .from(PROGRESS_PHOTOS_BUCKET)
        .createSignedUrl(photo.storage_path, PROGRESS_PHOTO_SIGNED_URL_TTL_SECONDS);
      if (error) throw error;
      if (data?.signedUrl) return data.signedUrl;
      throw new Error("createSignedUrl não retornou signedUrl");
    } catch (err) {
      captureException(err, { source: "storage", scope: "sign-progress-photo" });
      return null;
    }
  }
  return photo.photo_url ?? null;
}

/** Fotos enviadas nesta sessão: a tela usa o arquivo que já está no aparelho, em vez de baixar de volta (e piscar) a cada atualização. */
const sentPhotos = new Map<string, string>();

/** Assina todas as fotos num pedido só (antes era um por foto). O que o lote não devolver tenta de novo uma a uma. */
async function withDisplayUrls(rows: ProgressPhoto[]): Promise<ProgressPhotoWithUrl[]> {
  const paths = [...new Set(rows.map((r) => r.storage_path).filter((p): p is string => Boolean(p)))].filter((p) => !sentPhotos.has(p));
  const signed = new Map<string, string>(sentPhotos);
  if (paths.length > 1) {
    const res = await supabase.storage.from(PROGRESS_PHOTOS_BUCKET).createSignedUrls(paths, PROGRESS_PHOTO_SIGNED_URL_TTL_SECONDS).catch(() => null);
    for (const d of res?.data ?? []) if (d.path && d.signedUrl && !d.error) signed.set(d.path, d.signedUrl);
  }
  return Promise.all(rows.map(async (p) => ({ ...p, display_url: (p.storage_path && signed.get(p.storage_path)) || (await resolveProgressPhotoDisplayUrl(p)) })));
}

/** Fotos de progresso com a `display_url` já resolvida (signed URL ou fallback legado). */
export async function getProgressPhotosWithUrls(patientId: string): Promise<ProgressPhotoWithUrl[]> {
  return withDisplayUrls(await getProgressPhotos(patientId));
}

/**
 * Documentos do paciente = avaliações corporais que têm um arquivo anexado
 * (laudos de DEXA/bioimpedância em PDF etc.), mais recentes primeiro. A web só LÊ.
 * ⚠️ document_url é URL crua na sprint; bucket privado + signed URL é dívida pós-MVP
 * (PENDENCIAS #12) — não embutir o arquivo, só linkar.
 */
export async function getPatientDocuments(patientId: string): Promise<BodyAssessment[]> {
  const { data, error } = await supabase
    .from("body_assessments")
    .select("*")
    .eq("patient_id", patientId)
    .not("document_url", "is", null)
    .order("assessed_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as BodyAssessment[];
}


/** Erro com mensagem amigável (sem PII) para o envio/classificação de fotos. */
export class ProgressPhotoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProgressPhotoError";
  }
}

const PHOTO_HINT_MESSAGES: Record<string, string> = {
  PHOTO_NOT_AUTHORIZED: "Você não tem permissão para alterar as fotos deste paciente.",
  CLINIC_NOT_OPERATIONAL: "A clínica está sem acesso ativo no momento.",
  PHOTO_INVALID_DATE: "Data inválida. A foto não pode ter data futura.",
  PHOTO_INVALID_POSE: "Posição inválida.",
  PHOTO_INVALID_PATH: "Arquivo inválido. Tente de novo.",
  PHOTO_FILE_MISSING: "O arquivo não chegou ao servidor. Tente de novo.",
  PHOTO_ALREADY_REGISTERED: "Esta foto já foi registrada.",
  PHOTO_NOT_FOUND: "Foto não encontrada.",
  PHOTO_INVALID_CROP: "Enquadramento inválido. Tente de novo.",
};
export function progressPhotoErrorMessage(err: unknown): string {
  if (err instanceof ProgressPhotoError) return err.message;
  const e = err as { hint?: string; details?: string; message?: string } | null;
  const hint = e?.hint ?? "";
  return PHOTO_HINT_MESSAGES[hint] ?? "Não foi possível concluir. Tente novamente.";
}

export interface UploadPatientPhotoInput {
  patientId: string;
  file: File;
  /** YYYY-MM-DD (dia em que a foto foi tirada; pode ser retroativo) */
  takenOn: string;
  pose: PhotoPose | null;
  /** Enquadramento escolhido ao inserir (nulo = foto inteira). */
  crop?: Crop | null;
  /** A foto entrou, mas o enquadramento não foi gravado. */
  onCropFailed?: () => void;
}

/**
 * Envio de foto pelo PROFISSIONAL (inclusive fotos antigas): sobe o binário para o bucket privado em
 * {patient_id}/{uuid}.ext (a RLS de storage confere o vínculo) e registra a linha pela RPC
 * add_progress_photo_for_patient (que revalida autorização, data, pose, path e existência do arquivo).
 * Se o registro falhar, tenta remover o arquivo órfão (melhor esforço).
 */
async function uploadPhotoObject(patientId: string, picked: File): Promise<string> {
  const invalid = validatePhotoFile(picked);
  if (invalid) throw new ProgressPhotoError(invalid);
  const file = await shrinkPhoto(picked);
  const path = photoStorageKey(patientId, crypto.randomUUID(), file.type);
  const { error } = await supabase.storage.from(PROGRESS_PHOTOS_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (error) {
    captureException(error, { source: "storage", scope: "upload-progress-photo-pro" });
    throw new ProgressPhotoError("Não foi possível enviar a foto. Verifique sua permissão e tente de novo.");
  }
  sentPhotos.set(path, URL.createObjectURL(file));
  return path;
}

export async function uploadProgressPhotoForPatient(input: UploadPatientPhotoInput): Promise<string> {
  const path = await uploadPhotoObject(input.patientId, input.file);
  const { data, error } = await supabase.rpc("add_progress_photo_for_patient", {
    p_patient_id: input.patientId,
    p_storage_path: path,
    p_taken_on: input.takenOn,
    p_pose: input.pose,
  });
  if (error) {
    await supabase.storage.from(PROGRESS_PHOTOS_BUCKET).remove([path]).catch(() => undefined);
    throw error;
  }
  if (input.crop) {
    // a foto já está registrada: falha aqui não pode virar "tente de novo" (duplicaria a foto)
    await setProgressPhotoCrop(data as string, input.crop).catch(() => input.onCropFailed?.());
  }
  return data as string;
}

async function photoRpc(name: string, args: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.rpc(name, args);
  if (error) throw error;
}

export const setProgressPhotoCrop = (photoId: string, crop: Crop | null) =>
  photoRpc("set_progress_photo_crop", { p_photo_id: photoId, p_x: crop?.x ?? null, p_y: crop?.y ?? null, p_zoom: crop?.zoom ?? null });
export const setProgressPhotoDate = (photoId: string, takenOn: string) => photoRpc("set_progress_photo_date", { p_photo_id: photoId, p_taken_on: takenOn });
export const deleteProgressPhoto = (photoId: string) => photoRpc("delete_progress_photo", { p_photo_id: photoId });
export const restoreProgressPhoto = (photoId: string) => photoRpc("restore_progress_photo", { p_photo_id: photoId });

/** Troca o arquivo mantendo data e posição; o caminho anterior fica guardado no banco. Devolve o que a tela já pode mostrar. */
export async function replaceProgressPhotoFile(patientId: string, photoId: string, file: File): Promise<{ storage_path: string; display_url: string | null }> {
  const path = await uploadPhotoObject(patientId, file);
  await photoRpc("replace_progress_photo_file", { p_photo_id: photoId, p_storage_path: path });
  return { storage_path: path, display_url: sentPhotos.get(path) ?? null };
}

/** Lixeira (fotos apagadas), da exclusão mais recente para a mais antiga. */
export async function getDeletedProgressPhotos(patientId: string): Promise<ProgressPhotoWithUrl[]> {
  const { data, error } = await supabase.from("progress_photos_trash").select("data").eq("patient_id", patientId).order("deleted_at", { ascending: false });
  if (error) throw error;
  return withDisplayUrls(((data ?? []) as Array<{ data: ProgressPhoto }>).map((r) => r.data));
}

/** Classifica / reclassifica a posição de uma foto (null = sem posição). */
export async function setProgressPhotoPose(photoId: string, pose: PhotoPose | null): Promise<void> {
  const { error } = await supabase.rpc("set_progress_photo_pose", { p_photo_id: photoId, p_pose: pose });
  if (error) throw error;
}

// ───────────────────────── Avaliações antropométricas (lançamento manual, inclusive antigas)
// A barreira real é a RLS de body_assessments (disciplinas autorizadas + vínculo com o paciente).
export interface SaveAssessmentInput extends AssessmentPayload {
  patientId: string;
  /** professionals.id do autor (na criação). */
  professionalId?: string | null;
}

export async function createBodyAssessment(input: SaveAssessmentInput): Promise<BodyAssessment> {
  const { patientId, professionalId, ...payload } = input;
  const { data, error } = await supabase
    .from("body_assessments")
    .insert({ ...payload, patient_id: patientId, professional_id: professionalId ?? null })
    .select("*")
    .single();
  if (error) throw error;
  return data as BodyAssessment;
}

export async function updateBodyAssessment(id: string, payload: AssessmentPayload): Promise<void> {
  const { data, error } = await supabase.from("body_assessments").update(payload).eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) throw new AssessmentError("Sem permissão para alterar esta avaliação.");
}

export async function deleteBodyAssessment(id: string): Promise<void> {
  const { data, error } = await supabase.from("body_assessments").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) throw new AssessmentError("Sem permissão para excluir esta avaliação.");
}

export class AssessmentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AssessmentError";
  }
}

export function assessmentErrorMessage(err: unknown): string {
  if (err instanceof AssessmentError) return err.message;
  const e = err as { code?: string } | null;
  if (e?.code === "42501") return "Você não tem permissão para lançar avaliações deste paciente. Confira se sua disciplina (nutrição, educação física, fisioterapia ou medicina) está definida em Configurações → Disciplinas da equipe.";
  return "Não foi possível salvar. Tente novamente.";
}
