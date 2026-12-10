// Texto livre do WhatsApp: no máximo 4096 caracteres por mensagem. Acima disso divide em peças, preferindo parágrafo, linha e espaço.
export const WA_MAX_TEXT = 4096;
export const WA_MAX_PARTS = 10;

export function splitText(input: string, max = WA_MAX_TEXT): string[] {
  const text = String(input ?? "").replace(/\r\n/g, "\n").trim();
  if (!text) return [];
  if (text.length <= max) return [text];
  const parts: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    let cut = window.lastIndexOf("\n\n");
    if (cut < max * 0.5) cut = window.lastIndexOf("\n");
    if (cut < max * 0.5) cut = window.lastIndexOf(" ");
    if (cut < max * 0.5) cut = max; // sem ponto bom: corta seco
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts.filter((p) => p.length > 0);
}
