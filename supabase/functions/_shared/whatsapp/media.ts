// Mídia recebida → bucket privado `wa-media`. Link temporário só para quem atende (assinado pela função, nunca público).
import { downloadMedia, extForMime, type FetchLike } from "./graph.ts";

export const MEDIA_BUCKET = "wa-media";
export const SIGNED_URL_SECONDS = 300;

export interface MediaDeps {
  fetchImpl: FetchLike;
  token(clinicId: string): Promise<string | null>;
  upload(path: string, bytes: Uint8Array, mime: string): Promise<void>;
  markStored(messageId: string, path: string | null, ok: boolean): Promise<void>;
}

export const mediaPath = (clinicId: string, leadId: string, messageId: string, mime: string) => `${clinicId}/${leadId}/${messageId}.${extForMime(mime)}`;

export async function storeInboundMedia(m: { messageId: string; clinicId: string; leadId: string; mediaId: string }, d: MediaDeps): Promise<{ ok: boolean; path: string | null }> {
  try {
    const token = await d.token(m.clinicId);
    if (!token) throw new Error("sem token");
    const { bytes, mime } = await downloadMedia(d.fetchImpl, m.mediaId, token);
    const path = mediaPath(m.clinicId, m.leadId, m.messageId, mime);
    await d.upload(path, bytes, mime.split(";")[0].trim());
    await d.markStored(m.messageId, path, true);
    return { ok: true, path };
  } catch {
    await d.markStored(m.messageId, null, false).catch(() => undefined);
    return { ok: false, path: null };
  }
}
