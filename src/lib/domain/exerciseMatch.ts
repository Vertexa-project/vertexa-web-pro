// Ligar o nome de um exercício lido de um PDF à biblioteca de exercícios (tabela exercise_library) — Quadro #2114, Entrega 5.
// Puro e sem rede. Só liga sozinho quando o nome (ou apelido, ou o nome com sinônimos simples) casa com UM item do catálogo;
// qualquer dúvida (parecido, mais de um candidato, nada) vira "conferir" e quem decide é o profissional.
import { normalizeExerciseName, type ExerciseLibraryItem } from "@/lib/domain/exerciseLibrary";

/** "region" = nada com o mesmo nome, mas há exercícios de mobilidade da mesma região do corpo (sugestão fraca: não trava o Confirmar). */
export type MatchStatus = "linked" | "ambiguous" | "similar" | "none" | "region";
export type MatchVia = "nome" | "apelido" | "sinonimo";

export interface ExerciseMatch {
  status: MatchStatus;
  /** Preenchido só quando status = linked. */
  item: ExerciseLibraryItem | null;
  /** Parecidos para o profissional escolher (ambiguous/similar), no máximo 4. */
  candidates: ExerciseLibraryItem[];
  via: MatchVia | null;
}

const STOPWORDS = new Set(["de", "da", "do", "das", "dos", "na", "no", "nas", "nos", "com", "em", "a", "o", "e", "c", "para", "pelo", "pela"]);
/** Sinônimos simples (já sem acento, minúsculas). */
const SYNONYMS: Record<string, string> = {
  halter: "halteres", haltere: "halteres", dumbbell: "halteres", dumbbells: "halteres",
  cabo: "polia", cabos: "polia", pulley: "polia", cross: "crossover",
  puxador: "puxada", puxadas: "puxada",
  abdominais: "abdominal", gluteos: "gluteo", panturrilhas: "panturrilha", agachamentos: "agachamento",
  bicep: "biceps", tricep: "triceps", quadricep: "quadriceps",
  maq: "maquina", machine: "maquina",
  bike: "bicicleta",
  inclinada: "inclinado", declinada: "declinado", sentada: "sentado",
  unilat: "unilateral",
};
const KEEP_S = new Set(["triceps", "biceps", "quadriceps", "halteres", "press", "abs", "crossover"]);

/** "Supino inclinado c/ halteres" → ["supino","inclinado","halteres"] (ordem alfabética, sem repetição). */
export function exerciseTokens(name: string): string[] {
  const base = normalizeExerciseName(name).replace(/[^a-z0-9 ]+/g, " ");
  const out = new Set<string>();
  for (let t of base.split(/\s+/)) {
    if (!t || STOPWORDS.has(t)) continue;
    t = SYNONYMS[t] ?? t;
    if (t.length > 4 && t.endsWith("s") && !t.endsWith("ss") && !KEEP_S.has(t)) t = t.slice(0, -1);
    out.add(t);
  }
  return [...out].sort();
}

const tokenKey = (name: string) => exerciseTokens(name).join(" ");

export interface ExerciseMatcher {
  match: (name: string) => ExerciseMatch;
}

const NONE: ExerciseMatch = { status: "none", item: null, candidates: [], via: null };

export function buildExerciseMatcher(items: ExerciseLibraryItem[]): ExerciseMatcher {
  const byName = new Map<string, ExerciseLibraryItem>();
  const byAlias = new Map<string, ExerciseLibraryItem[]>();
  const byTokens = new Map<string, ExerciseLibraryItem[]>();
  const tokenized = items.map((item) => ({ item, tokens: new Set(exerciseTokens(item.name)) }));
  const push = (m: Map<string, ExerciseLibraryItem[]>, k: string, item: ExerciseLibraryItem) => {
    if (!k) return;
    const list = m.get(k) ?? [];
    if (!list.includes(item)) list.push(item);
    m.set(k, list);
  };
  for (const item of items) {
    byName.set(normalizeExerciseName(item.name), item);
    push(byTokens, tokenKey(item.name), item);
    for (const a of item.aliases) {
      push(byAlias, normalizeExerciseName(a), item);
      push(byTokens, tokenKey(a), item);
    }
  }
  return {
    match(name: string): ExerciseMatch {
      const norm = normalizeExerciseName(name);
      if (!norm) return NONE;
      const exact = byName.get(norm);
      if (exact) return { status: "linked", item: exact, candidates: [], via: "nome" };
      const aliased = byAlias.get(norm);
      if (aliased?.length === 1) return { status: "linked", item: aliased[0], candidates: [], via: "apelido" };
      if (aliased && aliased.length > 1) return { status: "ambiguous", item: null, candidates: aliased.slice(0, 4), via: null };
      const key = tokenKey(name);
      const same = key ? byTokens.get(key) : undefined;
      if (same?.length === 1) return { status: "linked", item: same[0], candidates: [], via: "sinonimo" };
      if (same && same.length > 1) return { status: "ambiguous", item: null, candidates: same.slice(0, 4), via: null };
      // parecidos: um nome contém o outro (todas as palavras) ou divide a maioria das palavras
      const mine = new Set(exerciseTokens(name));
      if (mine.size === 0) return NONE;
      const scored = tokenized
        .map(({ item, tokens }) => {
          let shared = 0;
          for (const t of mine) if (tokens.has(t)) shared++;
          const union = mine.size + tokens.size - shared;
          const contains = shared === mine.size || shared === tokens.size;
          return { item, score: shared / union, contains, shared };
        })
        .filter((s) => s.shared >= 1 && (s.score >= 0.5 || (s.contains && s.shared >= 2)))
        .sort((a, b) => b.score - a.score || a.item.sortOrder - b.item.sortOrder)
        .slice(0, 4)
        .map((s) => s.item);
      return scored.length > 0 ? { status: "similar", item: null, candidates: scored, via: null } : NONE;
    },
  };
}

export function matchExercise(name: string, items: ExerciseLibraryItem[]): ExerciseMatch {
  return buildExerciseMatcher(items).match(name);
}

/** Sugestão pela região do corpo (mobilidade): só quando o nome não achou nada. Até 4 exercícios de mobilidade/equilíbrio dessa região. */
export function suggestByRegion(region: string | null | undefined, items: ExerciseLibraryItem[]): ExerciseMatch {
  if (!region) return NONE;
  const candidates = items
    .filter((i) => i.mobilityRegions.includes(region as ExerciseLibraryItem["mobilityRegions"][number]))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .slice(0, 4);
  return candidates.length > 0 ? { status: "region", item: null, candidates, via: null } : NONE;
}
