// Nome do dia do treino sem separador "·" repetido ou sobrando (Quadro #2705): "Dia 1 · · Segunda" → "Dia 1 · Segunda", "· Segunda ·" → "Segunda".
// Vem de títulos que já trazem "·" e de quem junta título + subtítulo com " · ". Idempotente.
export function tidyDayName(s: string | null | undefined): string {
  return (s ?? "")
    .replace(/\s+/g, " ")
    .replace(/(?:\s*[·•]\s*){2,}/g, " · ")
    .replace(/^(?:\s*[·•]\s*)+|(?:\s*[·•]\s*)+$/g, "")
    .trim();
}
