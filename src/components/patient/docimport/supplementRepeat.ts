// Quadro #3428 (D268): "Vitamina D3" pode repetir a "Vitamina D" já ativa. Só avisa; quem decide é o profissional.
import { stripAccents } from "../../../../supabase/functions/_shared/docread/numbers";
import type { Supplement } from "@/types/db";

/** D2/D3 → D e K1/K2 → K. Nas vitaminas do complexo B o número é outra vitamina: fica. */
const family = (name: string) => stripAccents(name)
  .replace(/[^a-z0-9]+/g, " ").trim()
  .replace(/\bvit\b/g, "vitamina")
  .replace(/\bvitamina (d)[23]\b|\bvitamina (k)[12]\b/g, (_m, d, k) => `vitamina ${d ?? k}`);

export function possibleRepeat(name: string, existing: readonly Supplement[], today: string): Supplement | null {
  const n = family(name);
  if (!n) return null;
  return existing.find((s) => {
    const e = family(s.name);
    return (!s.ends_on || s.ends_on >= today) && (e === n || e.startsWith(`${n} `) || n.startsWith(`${e} `));
  }) ?? null;
}
