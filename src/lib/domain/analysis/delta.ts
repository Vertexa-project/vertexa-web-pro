// Variação de um número contra o período anterior. Ausência de registro nunca vira zero. Puro.
export const NO_RECORD = "não registrado";
export const VERSUS_PREVIOUS = " em relação ao período anterior";
export const NO_PREVIOUS = "sem registro no período anterior";

export const num = (n: number, digits = 1): string => n.toLocaleString("pt-BR", { maximumFractionDigits: digits });
export const withUnit = (n: number | null, unit: string, digits = 1): string => (n == null ? NO_RECORD : `${num(n, digits)}${unit}`);

/** "+1,2 kg em relação ao período anterior" | "igual ao período anterior" | "sem registro no período anterior"; null quando não há número atual. */
export function variation(current: number | null, previous: number | null, unit: string, digits = 1): string | null {
  if (current == null) return null;
  if (previous == null) return NO_PREVIOUS;
  const f = 10 ** digits;
  const d = Math.round((current - previous) * f) / f;
  if (d === 0) return "igual ao período anterior";
  return `${d > 0 ? "+" : "−"}${num(Math.abs(d), digits)}${unit}${VERSUS_PREVIOUS}`;
}
