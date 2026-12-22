// «Dados usados» ajustados pela médica (#3428 C09): vêm do navegador, são tratados como texto dela e têm limite de tamanho.
export const MAX_DATA_TEXT = 3000;

/** undefined = não mexeu (vale o prontuário); null = pedido inválido; "" = ela apagou tudo. Uma informação por linha. */
export function parseDataText(raw: unknown): string | null | undefined {
  if (raw == null) return undefined;
  if (typeof raw !== "string" || raw.length > MAX_DATA_TEXT) return null;
  return raw.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}
