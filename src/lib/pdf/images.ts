import { compressImageForPdf } from "./dataRules";

/**
 * Converte uma URL de imagem em data URI para embutir no PDF. Desde WP-STORAGE P2 recebe a
 * signed URL do bucket privado progress-photos (fallback: photo_url legado). @react-pdf embute
 * Image por URL, mas geração no client depende de CORS da origem — então pré-buscamos e
 * convertemos a bytes. Falha (CORS/404/expirada) → null → o relatório mostra placeholder, sem
 * quebrar. Já-data-URI passa direto (o seed às vezes usa data URI de placeholder).
 *
 * Fotos (padrão) são reduzidas antes de entrar no PDF: 1600 px no maior lado, JPEG 80 (guia do redesign,
 * regra de fotos), para um relatório de dezenas de MB virar menos de 1 MB e caber no WhatsApp.
 * Logos passam `{ compress: false }` para manter a transparência.
 */
export async function urlToDataUri(url: string | null | undefined, opts: { compress?: boolean } = {}): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith("data:")) return url;
  try {
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) return null;
    const original = await res.blob();
    const blob = opts.compress === false ? original : await compressImageForPdf(original);
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}
