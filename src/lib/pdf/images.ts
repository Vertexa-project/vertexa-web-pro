import { compressImageForPdf, shrinkLogoForPdf } from "./dataRules";
import { sourceRect, type Crop } from "@/lib/domain/photoFrame";

/**
 * Converte uma URL de imagem em data URI para embutir no PDF. Desde WP-STORAGE P2 recebe a
 * signed URL do bucket privado progress-photos (fallback: photo_url legado). @react-pdf embute
 * Image por URL, mas geração no client depende de CORS da origem — então pré-buscamos e
 * convertemos a bytes. Falha (CORS/404/expirada) → null → o relatório mostra placeholder, sem
 * quebrar. Já-data-URI passa direto (o seed às vezes usa data URI de placeholder).
 *
 * Fotos (padrão) são reduzidas antes de entrar no PDF: 1600 px no maior lado, JPEG 80 (guia do redesign,
 * regra de fotos), para um relatório de dezenas de MB virar menos de 1 MB e caber no WhatsApp.
 * Logos passam `{ compress: false }` para manter a transparência (só diminuem para 256 px).
 */
/** Formato real pelos primeiros bytes (a URL assinada pode devolver application/octet-stream, sem tipo ou com o tipo errado). */
function sniffMime(head: Uint8Array): "image/jpeg" | "image/png" | null {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return "image/png";
  return null;
}

/** Blob -> data URI com o tipo certo (o react-pdf só lê JPEG e PNG; um "data:application/octet-stream" vira "Imagem indisponível"). */
async function blobToDataUri(blob: Blob): Promise<string | null> {
  const buf: ArrayBuffer =
    typeof blob.arrayBuffer === "function"
      ? await blob.arrayBuffer()
      : await new Promise<ArrayBuffer>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result as ArrayBuffer);
          r.onerror = () => reject(r.error);
          r.readAsArrayBuffer(blob);
        });
  const bytes = new Uint8Array(buf);
  const mime = sniffMime(bytes.subarray(0, 4)) ?? (blob.type && blob.type !== "application/octet-stream" ? blob.type : "image/jpeg");
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}

/** Busca a imagem; uma segunda tentativa cobre a falha de rede passageira. */
async function fetchBlob(url: string): Promise<Blob | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { mode: "cors", credentials: "omit" });
      if (res.ok) return await res.blob();
      if (res.status >= 400 && res.status < 500) return null; // expirada ou sem permissão: repetir não adianta
    } catch {
      /* tenta de novo */
    }
  }
  return null;
}

/** Recorta a foto no enquadramento guardado (só a cópia do PDF; o arquivo não muda). Sem canvas, vai a foto inteira. */
export async function cropImage(blob: Blob, crop: Crop): Promise<Blob> {
  try {
    if (typeof document === "undefined" || typeof createImageBitmap !== "function") return blob;
    const bmp = await createImageBitmap(blob);
    const r = sourceRect(crop, bmp.width, bmp.height);
    const canvas = document.createElement("canvas");
    canvas.width = r.sw;
    canvas.height = r.sh;
    const ctx = canvas.getContext("2d");
    if (!ctx) return blob;
    ctx.drawImage(bmp, r.sx, r.sy, r.sw, r.sh, 0, 0, r.sw, r.sh);
    bmp.close?.();
    return (await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85))) ?? blob;
  } catch {
    return blob;
  }
}

export async function urlToDataUri(url: string | null | undefined, opts: { compress?: boolean; crop?: Crop | null } = {}): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith("data:")) return url;
  try {
    const original = await fetchBlob(url);
    if (!original) return null;
    // Compressão (canvas) quebrada no navegador (HEIC, memória, canvas bloqueado...) nunca derruba a foto: cai para a imagem original.
    let blob = original;
    if (opts.compress !== false) {
      try {
        blob = await compressImageForPdf(original);
      } catch {
        blob = original;
      }
    } else blob = await shrinkLogoForPdf(original);
    if (opts.crop) blob = await cropImage(blob, opts.crop);
    return await blobToDataUri(blob);
  } catch {
    return null;
  }
}
