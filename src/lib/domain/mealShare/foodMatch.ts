// Liga um texto de alimento à base por nome (normalizado, sem acento). Exato = ligado; parecido = SUGESTÃO que o profissional confirma.
import { normalizeName } from "./normalize";
import type { Food } from "./types";

export type MatchStatus = "linked" | "suggest" | "none";
export interface FoodMatch {
  status: MatchStatus;
  food?: Food;
  suggestions: Food[];
}

const STOP = new Set(["de", "da", "do", "das", "dos", "com", "sem", "e", "ou", "em", "a", "o", "na", "no", "ao", "para", "tipo", "pequeno", "pequena", "medio", "media", "grande", "bem", "cozido", "cozida", "cru", "crua"]);

/** Singular tosco o bastante para "ovos" = "ovo", "pães" = "pao" (plural em -oes/-aes/-s). */
function stem(t: string): string {
  if (t.length > 4 && (t.endsWith("oes") || t.endsWith("aes"))) return t.slice(0, -3) + (t.endsWith("oes") ? "ao" : "ao");
  if (t.length > 3 && t.endsWith("s")) return t.slice(0, -1);
  return t;
}

export function tokens(s: string, dropPrep = true): string[] {
  return normalizeName(s)
    .replace(/[^a-z0-9% ]+/g, " ")
    .split(" ")
    .filter((t) => t && !(dropPrep && STOP.has(t)))
    .map(stem);
}

/** Texto do item sem quantidade/medida residual, para comparar com o nome do alimento. */
function foodTokens(f: Food): string[][] {
  const base = [tokens(f.name)];
  if (f.taco_name) base.push(tokens(f.taco_name));
  return base;
}

function score(q: string[], f: Food): number {
  if (q.length === 0) return 0;
  let best = 0;
  for (const ft of foodTokens(f)) {
    if (ft.length === 0) continue;
    const inter = q.filter((t) => ft.includes(t)).length;
    if (inter === 0) continue;
    const jac = inter / (q.length + ft.length - inter);
    // todos os termos do texto aparecem no alimento (ou o contrário): parecido forte
    const contained = inter === q.length || inter === ft.length ? 0.15 : 0;
    best = Math.max(best, Math.min(0.99, jac + contained));
  }
  return best;
}

/** Procura o alimento: nome normalizado idêntico (ou sem 'de/com/...') liga; senão devolve até 5 sugestões, da mais parecida. */
export function matchFood(text: string, foods: Food[]): FoodMatch {
  const norm = normalizeName(text);
  if (!norm) return { status: "none", suggestions: [] };
  // 1) igualdade exata do nome normalizado (nome mostrado ou descrição TACO); empate entre fontes: o da biblioteca/TACO ligado primeiro, rótulo da clínica antes
  const exact = foods.filter((f) => normalizeName(f.name) === norm || (f.taco_name != null && normalizeName(f.taco_name) === norm));
  if (exact.length === 1) return { status: "linked", food: exact[0], suggestions: [] };
  if (exact.length > 1) {
    const rot = exact.filter((f) => f.source === "rotulo");
    if (rot.length === 1) return { status: "linked", food: rot[0], suggestions: [] };
    return { status: "suggest", suggestions: exact.slice(0, 5) };
  }
  // 2) mesma lista de termos significativos (ignora artigos, 'cozido' etc.)
  const q = tokens(text);
  if (q.length === 0) return { status: "none", suggestions: [] };
  const key = [...q].sort().join(" ");
  const same = foods.filter((f) => foodTokens(f).some((ft) => ft.length > 0 && [...ft].sort().join(" ") === key));
  if (same.length === 1) return { status: "linked", food: same[0], suggestions: [] };
  // 3) sugestões
  const ranked = foods
    .map((f) => ({ f, s: score(q, f) }))
    .filter((x) => x.s >= 0.34)
    .sort((a, b) => b.s - a.s || a.f.name.length - b.f.name.length)
    .slice(0, 5)
    .map((x) => x.f);
  return { status: ranked.length ? "suggest" : "none", suggestions: ranked };
}

/** Busca da caixa de pesquisa: todos os termos digitados (sem acento) precisam estar no nome/descrição; começa-com vem primeiro. */
export function searchFoods(query: string, foods: Food[], limit = 30): Food[] {
  const qs = normalizeName(query).split(" ").filter(Boolean);
  if (qs.length === 0) return [];
  const out: Array<{ f: Food; r: number }> = [];
  for (const f of foods) {
    if (!qs.every((t) => f.name_norm.includes(t))) continue;
    const starts = normalizeName(f.name).startsWith(qs[0]) ? 0 : 1;
    const own = f.source === "rotulo" ? 0 : f.source === "TACO" && f.emoji ? 1 : 2;
    out.push({ f, r: starts * 10 + own });
  }
  return out.sort((a, b) => a.r - b.r || a.f.name.length - b.f.name.length || a.f.name.localeCompare(b.f.name, "pt-BR")).slice(0, limit).map((x) => x.f);
}
