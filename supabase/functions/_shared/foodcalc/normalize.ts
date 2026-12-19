// Normalização e casamento de nomes de alimentos (puro). Mesma ideia de src/lib/domain/mealShare/foodMatch.ts:
// sem acento, minúsculo, sem pontuação; plural tosco ("ovos" = "ovo", "pães" = "pao").

const STOP = new Set(["de", "da", "do", "das", "dos", "com", "sem", "e", "ou", "em", "a", "o", "na", "no", "ao", "para", "tipo", "pequeno", "pequena", "medio", "media", "grande", "bem", "cozido", "cozida", "cru", "crua"]);

/** Minúsculo, sem acento, só [a-z0-9%] e espaço simples. */
export function norm(s: string | null | undefined): string {
  return (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9% ]+/g, " ").replace(/\s+/g, " ").trim();
}

export function stem(t: string): string {
  if (t.length > 3 && (t.endsWith("oes") || t.endsWith("aes"))) return `${t.slice(0, -3)}ao`;
  if (t.length > 3 && t.endsWith("s")) return t.slice(0, -1);
  return t;
}

/** Chave de igualdade exata (todas as palavras, no plural-singular): é a que o alias usa. */
export const wordsKey = (s: string): string => norm(s).split(" ").filter(Boolean).map(stem).join(" ");

/** Termos significativos (sem "de", "com", "cozido"…). */
export function tokens(s: string): string[] {
  return norm(s).split(" ").filter((t) => t && !STOP.has(t)).map(stem);
}

/** Mesmo conjunto de termos, em qualquer ordem. */
export const tokensKey = (s: string): string => [...tokens(s)].sort().join(" ");

/** Parecença 0..1 (só para busca/sugestão; a calculadora nunca liga alimento por parecença). */
export function score(q: string[], ft: string[]): number {
  if (q.length === 0 || ft.length === 0) return 0;
  const inter = q.filter((t) => ft.includes(t)).length;
  if (inter === 0) return 0;
  const jac = inter / (q.length + ft.length - inter);
  return Math.min(0.99, jac + (inter === q.length || inter === ft.length ? 0.15 : 0));
}
