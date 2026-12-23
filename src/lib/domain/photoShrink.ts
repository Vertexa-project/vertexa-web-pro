/** Maior lado da foto guardada: sobra para tela cheia, comparação e PDF (que usa 1600 px). */
export const PHOTO_MAX_EDGE = 2048;
const SKIP_BELOW_BYTES = 600 * 1024;
const QUALITY = 0.88;

export function fitWithin(width: number, height: number, max = PHOTO_MAX_EDGE): { width: number; height: number } {
  const k = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * k), height: Math.round(height * k) };
}

/** Reduz a foto da câmera antes do envio. Se o navegador não conseguir, ou se não ficar menor, segue o arquivo original. */
export async function shrinkPhoto(file: File): Promise<File> {
  if (file.size <= SKIP_BELOW_BYTES || typeof createImageBitmap !== "function") return file;
  try {
    const bmp = await createImageBitmap(file);
    const size = fitWithin(bmp.width, bmp.height);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#fff"; // PNG transparente não vira fundo preto no JPEG
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.drawImage(bmp, 0, 0, size.width, size.height);
    bmp.close?.();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
    if (!blob || blob.size === 0 || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}
