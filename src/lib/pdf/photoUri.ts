// Foto do bucket privado já reduzida para o PDF, com o enquadramento guardado. Usada pelos relatórios e pela tela de marcação.
import { urlToDataUri } from "./images";
import type { Crop } from "@/lib/domain/photoFrame";
import { supabase } from "@/lib/supabase";

const BUCKET = "progress-photos";
const SIGNED_URL_TTL_SECONDS = 600;

/** Resolve a URL assinada de uma foto do bucket privado (fallback ao photo_url legado). */
async function resolveUncached(storagePath: string | null, photoUrl: string | null, crop: Crop | null): Promise<string | null> {
  if (storagePath) {
    try {
      const { data } = await supabase.storage.from(BUCKET).createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);
      const signed = data?.signedUrl ? await urlToDataUri(data.signedUrl, { crop }) : null;
      if (signed) return signed;
    } catch {
      /* cai para a URL legada */
    }
  }
  return urlToDataUri(photoUrl, { crop });
}

// Por caminho (D236: baixar e reduzir as fotos levava ~1 s depois do clique). O pré-carregamento da ficha e a geração usam o
// mesmo cache; falha (null) sai do cache para a próxima tentativa buscar de novo.
const cache = new Map<string, { at: number; p: Promise<string | null> }>();
const CACHE_MS = 10 * 60_000;

export function resolvePhotoUri(storagePath: string | null, photoUrl: string | null, crop: Crop | null = null): Promise<string | null> {
  const file = storagePath ?? photoUrl;
  if (!file) return Promise.resolve(null);
  const key = crop ? `${file}#${crop.x},${crop.y},${crop.zoom}` : file;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.p;
  const p = resolveUncached(storagePath, photoUrl, crop).then((uri) => {
    if (!uri) cache.delete(key);
    return uri;
  });
  cache.set(key, { at: Date.now(), p });
  return p;
}
