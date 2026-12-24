// Treino ditado ou escrito em texto livre (Quadro #3428, C08) → o MESMO rascunho da Conferência que a leitura de documento usa. PURO, sem I/O.
// Regra: o nome que vai para a tela é o que o profissional disse. A biblioteca só entra como sugestão para ele confirmar; o exercício
// que ele não citou (para completar "6 exercícios") nasce marcado "a conferir". Número que não está no texto não entra.
import { applyRules } from "./validate.ts";
import { fmtNumberBR } from "./numbers.ts";
import type { DocReadResult, ReadField, ReadGroup } from "./types.ts";

export const MAX_WORKOUT_TEXT = 4000;

export interface TextLibraryItem {
  id: string;
  name: string;
  aliases: string[];
  /** Grupo em português ("Quadríceps"); null em cardio e mobilidade. */
  muscle: string | null;
  modality: string | null;
  hasGif: boolean;
  rank: number;
}

type Kind = "forca" | "cardio" | "mobilidade" | "aquecimento";
export interface TextItem {
  kind: Kind;
  name: string;
  sets: number | null;
  reps: number | null;
  repsMax: number | null;
  load: number | null;
  rir: number | null;
  rirMax: number | null;
  pse: number | null;
  rest: number | null;
  minutes: number | null;
  intensity: string | null;
  note: string | null;
  /** O profissional não citou: completa a quantidade pedida e precisa ser confirmado. */
  suggested?: boolean;
  /** Nomes da biblioteca mais parecidos (a IA pode indicar; nunca substituem o nome dito). */
  closest?: string[];
  /** Zona dita fora da escala ("Zona 9"): não é gravada, e a Conferência avisa. */
  badZone?: string;
}
export interface TextDay { title: string; subtitle: string | null; wanted: number | null; items: TextItem[] }

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const STOP = new Set(["de", "da", "do", "das", "dos", "na", "no", "com", "em", "a", "o", "e", "para", "um", "uma"]);
export const tokens = (s: string): string[] =>
  fold(s).replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((t) => t && !STOP.has(t)).map((t) => (t.length > 4 && t.endsWith("s") && !/(ceps|press)$/.test(t) ? t.slice(0, -1) : t));

const item = (kind: Kind, name: string, extra: Partial<TextItem> = {}): TextItem => ({
  kind, name, sets: null, reps: null, repsMax: null, load: null, rir: null, rirMax: null, pse: null, rest: null, minutes: null, intensity: null, note: null, ...extra,
});

// ───────── números por extenso (o ditado nem sempre devolve algarismo)
const UNITS: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, noventa: 90 };
const NUMBER_WORD = new RegExp(`(?<![\\p{L}])(${["três", ...Object.keys(UNITS)].join("|")})(?![\\p{L}])(?=\\s*(?:x\\b|vezes|s[ée]ries?|repeti|reps?\\b|a\\s|de\\s|min|seg|exerc|quilos?|kg|$|[,.;]))`, "giu");
const AFTER_KEY = new RegExp(`((?:rir|pse|de|a|x|vezes)\\s+)(${["três", ...Object.keys(UNITS)].join("|")})(?![\\p{L}])`, "giu");

export function normalizeSpoken(text: string): string {
  const n = (w: string) => String(UNITS[fold(w)] ?? w);
  return text.replace(NUMBER_WORD, (w) => n(w))
    .replace(AFTER_KEY, (_m, k: string, w: string) => (/^(uma?)$/i.test(w) ? `${k}${w}` : `${k}${n(w)}`))
    .replace(/(\d+)\s*(?:vezes|s[ée]ries?\s+de)\s+(\d+)/gi, "$1x$2")
    .replace(/(\d+x\d+)\s+(?:a|at[ée])\s+(\d+)/gi, "$1-$2")
    .replace(/(\d+)\s*s[ée]ries?\b/gi, "$1 series")
    .replace(/(\d),(\d)/g, "$1.$2");
}

// ───────── leitor por regras (modo demonstração: sem a Vertexa IA)
const CARDIO_RE = /\b(caminhada|esteira|bicicleta|bike|el[ií]ptico|transport|corrida|trote|remo erg[oô]metro|escada|pular corda|polichinelo|cardio)\b/i;
const MOBILITY_RE = /\b(mobilidade|alongamento|alongar)\b/i;
const HEADS = /^(cadeira|mesa|rosca|supino|remada|puxada|agachamento|eleva[cç][aã]o|crucifixo|desenvolvimento|prancha|leg)\b/i;
const MUSCLE_WORD = /^(quadr[ií]ceps|posterior(?: de coxa)?|gl[uú]teos?|panturrilhas?|peito|peitoral|costas|dorsais|ombros?|b[ií]ceps|tr[ií]ceps|core|abd[oô]men|abdominal|pernas?|superiores|inferiores|full ?body|corpo todo)$/i;

interface Chunk { name: string; p: Partial<TextItem> }

function readChunk(raw: string): { chunk: Chunk; wanted: number | null } {
  let s = ` ${raw} `;
  const p: Partial<TextItem> = {};
  let wanted: number | null = null;
  const take = (re: RegExp, fn: (m: RegExpExecArray) => void) => {
    const m = re.exec(s);
    if (m) { fn(m); s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`; }
  };
  take(/\b(\d{1,2})\s*exerc[ií]cios?\b/i, (m) => { wanted = Number(m[1]); });
  take(/\b(?:obs|observa[cç][aã]o)\s*:?\s*(.+)$/i, (m) => { p.note = m[1].trim(); });
  take(/\b(\d{1,2})\s*[x×]\s*(\d{1,3})(?:\s*(?:-|–|a|at[ée])\s*(\d{1,3}))?/i, (m) => { p.sets = Number(m[1]); p.reps = Number(m[2]); p.repsMax = m[3] ? Number(m[3]) : null; });
  take(/\b(\d{1,2})\s*series\b/i, (m) => { p.sets = p.sets ?? Number(m[1]); });
  take(/\b(\d{1,3})(?:\s*(?:-|–|a)\s*(\d{1,3}))?\s*(?:repeti[cç][oõ]es|reps?)\b/i, (m) => { p.reps = Number(m[1]); p.repsMax = m[2] ? Number(m[2]) : null; });
  take(/\brir\s*(?:de\s+)?(\d)(?:\s*(?:-|–|a)\s*(\d))?/i, (m) => { p.rir = Number(m[1]); p.rirMax = m[2] ? Number(m[2]) : null; });
  take(/\bpse\s*(?:de\s+)?(\d{1,2})\b/i, (m) => { p.pse = Number(m[1]); });
  take(/\b(?:descanso|intervalo|pausa)\s*(?:de\s+)?(\d{1,3})\s*(min\w*|seg\w*|s\b)?/i, (m) => { p.rest = Number(m[1]) * (/^min/i.test(m[2] ?? "") ? 60 : 1); });
  take(/\b(\d+(?:\.\d+)?)\s*(?:kg|quilos?)\b/i, (m) => { p.load = Number(m[1]); });
  take(/\b(\d{1,3})\s*(?:min\b|minutos?|mins\b)/i, (m) => { p.minutes = Number(m[1]); });
  take(/\bzona\s*(\d+)\b/i, (m) => { if (/^[1-5]$/.test(m[1])) p.intensity = `Zona ${m[1]}`; else p.badZone = `Zona ${m[1]}`; });
  if (CARDIO_RE.test(s)) take(/\b(leve|moderad[ao]|intens[ao]|forte)\b/i, (m) => { p.intensity = p.intensity ?? ({ l: "Leve", m: "Moderada", i: "Intensa", f: "Intensa" } as Record<string, string>)[m[1][0].toLowerCase()]; });
  const name = s.replace(/\s+/g, " ").trim()
    .replace(/^(?:(?:e|mais|de|com|depois|fazer|incluir|colocar|foco em)\s+)+/i, "")
    .replace(/(?:\s+(?:de|com|e|em|por))+$/i, "")
    .replace(/^[-:–\s]+|[-:–\s]+$/g, "");
  return { chunk: { name, p }, wanted };
}

/** "cadeira extensora e flexora" → dois nomes; "quadríceps e posterior" continua sendo o foco do dia. */
function splitNames(name: string): string[] {
  const parts = name.split(/\s+e\s+/i).map((x) => x.trim()).filter(Boolean);
  return parts.map((part, i) => {
    const head = i > 0 && !part.includes(" ") ? HEADS.exec(parts[i - 1])?.[1] : null;
    return head && !HEADS.test(part) ? `${head} ${part}` : part;
  });
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function parseWorkoutText(text: string): TextDay[] {
  const norm = normalizeSpoken(text);
  const heads = [...norm.matchAll(/\b(treino|dia|ficha)\s+([a-f]|\d{1,2})\b\s*[:\-–,.]?/gi)];
  const sections = heads.length
    ? heads.map((m, i) => ({ title: `${cap(m[1].toLowerCase())} ${m[2].toUpperCase()}`, body: norm.slice(m.index! + m[0].length, heads[i + 1]?.index ?? norm.length) }))
    : [{ title: "Treino A", body: norm }];
  return sections.map(({ title, body }) => {
    const day: TextDay = { title, subtitle: null, wanted: null, items: [] };
    const loose: Partial<TextItem>[] = [];
    const focus: string[] = [];
    for (const raw of body.split(/(?:[,;\n]|\.(?!\d)|\bmais\b|\bdepois\b)+/i)) {
      if (!raw.trim()) continue;
      const { chunk, wanted } = readChunk(raw);
      day.wanted = wanted ?? day.wanted;
      const { name, p } = chunk;
      if (name.length < 3) { if (Object.keys(p).length) loose.push(p); continue; }
      if (CARDIO_RE.test(name)) { day.items.push(item("cardio", cap(name), p)); continue; }
      if (MOBILITY_RE.test(name)) { day.items.push(item(/aquec/i.test(name) ? "aquecimento" : "mobilidade", cap(name), p)); continue; }
      if (name.split(/\s+e\s+/i).every((x) => MUSCLE_WORD.test(x.trim()))) { focus.push(name.toLowerCase()); if (Object.keys(p).length) loose.push(p); continue; }
      for (const n of splitNames(name)) day.items.push(item(/^aquecimento/i.test(n) ? "aquecimento" : "forca", cap(n), p));
    }
    day.subtitle = focus.length ? cap(focus.join(" e ")) : null;
    spread(day, loose);
    return day;
  });
}

/** Prescrição solta ("…, 3x10-12, RIR 2") vale para os exercícios sem a própria; se o dia tem uma só, vale para todos. */
function spread(day: TextDay, loose: Partial<TextItem>[]): void {
  const strength = day.items.filter((i) => i.kind === "forca");
  for (const group of [["sets", "reps", "repsMax"], ["rir", "rirMax"], ["pse"], ["rest"]] as const) {
    const has = (p: Partial<TextItem>) => p[group[0]] != null || (group.length > 1 && p[group[1]!] != null);
    const own = [...new Set(strength.filter(has).map((i) => JSON.stringify(group.map((k) => i[k] ?? null))))];
    const general = loose.find(has);
    const source = general ?? (own.length === 1 ? strength.find(has) : undefined);
    if (!source) continue;
    for (const it of strength) if (!has(it)) for (const k of group) (it as unknown as Record<string, unknown>)[k] = source[k] ?? null;
  }
  const cardio = day.items.filter((i) => i.kind === "cardio");
  const time = loose.find((p) => p.minutes != null);
  if (time && cardio.length === 1 && cardio[0].minutes == null) cardio[0].minutes = time.minutes!;
}

// ───────── com a IA
export const WORKOUT_TEXT_SCHEMA = {
  type: "object", additionalProperties: false, required: ["days"],
  properties: {
    days: {
      type: "array",
      items: {
        type: "object", additionalProperties: false, required: ["title", "focus", "wanted", "items"],
        properties: {
          title: { type: "string" }, focus: { type: ["string", "null"] }, wanted: { type: ["integer", "null"] },
          items: {
            type: "array",
            items: {
              type: "object", additionalProperties: false,
              required: ["kind", "said", "library_name", "sets", "reps", "reps_max", "load_kg", "rir", "rir_max", "pse", "rest_seconds", "minutes", "intensity", "note"],
              properties: {
                kind: { type: "string", enum: ["forca", "cardio", "mobilidade", "aquecimento"] },
                said: { type: ["string", "null"] }, library_name: { type: ["string", "null"] },
                sets: { type: ["integer", "null"] }, reps: { type: ["integer", "null"] }, reps_max: { type: ["integer", "null"] },
                load_kg: { type: ["number", "null"] }, rir: { type: ["integer", "null"] }, rir_max: { type: ["integer", "null"] }, pse: { type: ["integer", "null"] },
                rest_seconds: { type: ["integer", "null"] }, minutes: { type: ["integer", "null"] }, intensity: { type: ["string", "null"] }, note: { type: ["string", "null"] },
              },
            },
          },
        },
      },
    },
  },
} as const;

export const workoutTextPrompt = () => [
  "Você organiza o treino que um profissional de saúde brasileiro ditou ou escreveu. Responda só com o JSON pedido.",
  "Em cada item, said = as palavras dele para o exercício (complete só a palavra repetida: \"cadeira extensora e flexora\" são \"cadeira extensora\" e \"cadeira flexora\").",
  "library_name = o nome idêntico da biblioteca que corresponde; se não houver igual, o mais parecido; se nada parecer, null. Nunca troque said.",
  "Se ele pediu uma quantidade de exercícios maior que a citada, complete com exercícios da biblioteca do mesmo foco, com said = null.",
  "Use só os números que ele disse. O que ele não disse fica null. Não invente carga, mobilidade nem cardio.",
].join("\n");

const zone = (v: string | null): Pick<TextItem, "intensity" | "badZone"> =>
  /^zona\s*(?![1-5]$)\d+$/i.test(v ?? "") ? { intensity: null, badZone: v!.replace(/^zona\s*/i, "Zona ") } : { intensity: v?.replace(/^zona\s*([1-5])$/i, "Zona $1") ?? null };

const withSpokenZone = (z: Pick<TextItem, "intensity" | "badZone">, p: Partial<TextItem> | undefined): Pick<TextItem, "intensity" | "badZone"> =>
  z.intensity != null || z.badZone ? z : { intensity: p?.intensity ?? null, ...(p?.badZone ? { badZone: p.badZone } : {}) };

const num = (v: unknown, allowed: Set<number>, min: number, max: number): number | null =>
  typeof v === "number" && v >= min && v <= max && allowed.has(v) ? v : null;
const str = (v: unknown, n: number): string | null => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, n) : null);

/** Resposta da IA → mesmos dias do leitor por regras. Nome citado precisa estar no texto; sugerido precisa estar na biblioteca. */
export function normalizeTextModel(raw: unknown, text: string, library: readonly TextLibraryItem[]): TextDay[] | null {
  const days = (raw as { days?: unknown } | null)?.days;
  if (!Array.isArray(days) || days.length === 0) return null;
  const norm = normalizeSpoken(text);
  const said = new Set(tokens(norm));
  const numbers = new Set<number>([...norm.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0])));
  for (const m of norm.matchAll(/(\d{1,2})\s*(?:min|minutos?)\s*(?:de\s+)?(?:descanso|intervalo)|(?:descanso|intervalo|pausa)\s*(?:de\s+)?(\d{1,2})\s*min/gi)) numbers.add(Number(m[1] ?? m[2]) * 60);
  const byName = new Map(library.map((l) => [fold(l.name), l]));
  return days.slice(0, 7).map((d, i) => {
    const o = d as Record<string, unknown>;
    const items: TextItem[] = [];
    for (const r of (Array.isArray(o.items) ? o.items : []).slice(0, 14) as Record<string, unknown>[]) {
      const lib = byName.get(fold(String(r.library_name ?? "")));
      // "Esteira 20 min zona 9" dito inteiro como nome: a prescrição sai do nome, senão a zona que não existe ia para o treino (D305)
      const spoken = str(r.said, 80);
      const chunk = spoken ? readChunk(normalizeSpoken(spoken)).chunk : null;
      let name = chunk && chunk.name.length >= 3 ? chunk.name : spoken;
      const quoted = name != null && tokens(name).length > 0 && tokens(name).every((t) => said.has(t));
      if (!quoted) name = lib?.name ?? null;
      if (!name) continue;
      const kind = (["forca", "cardio", "mobilidade", "aquecimento"] as const).find((k) => k === r.kind) ?? "forca";
      items.push(item(kind, cap(name), {
        sets: num(r.sets, numbers, 1, 20), reps: num(r.reps, numbers, 1, 100), repsMax: num(r.reps_max, numbers, 1, 100),
        load: num(r.load_kg, numbers, 0.5, 500), rir: num(r.rir, numbers, 0, 10), rirMax: num(r.rir_max, numbers, 0, 10), pse: num(r.pse, numbers, 0, 10),
        rest: num(r.rest_seconds, numbers, 1, 900), minutes: num(r.minutes, numbers, 1, 180), ...withSpokenZone(zone(str(r.intensity, 40)), chunk?.p), note: str(r.note, 200),
        ...(quoted ? (lib ? { closest: [lib.name] } : {}) : { suggested: true }),
      }));
    }
    const letter = String.fromCharCode(65 + i);
    return { title: str(o.title, 30) ?? `Treino ${letter}`, subtitle: str(o.focus, 80), wanted: typeof o.wanted === "number" && numbers.has(o.wanted) ? o.wanted : null, items };
  }).filter((d) => d.items.length > 0);
}

// ───────── biblioteca
const namesOf = (l: TextLibraryItem) => [l.name, ...l.aliases];
const exists = (name: string, library: readonly TextLibraryItem[]) => {
  const key = tokens(name).sort().join(" ");
  return library.some((l) => namesOf(l).some((n) => tokens(n).sort().join(" ") === key));
};
/** Mais parecidos da biblioteca (palavras em comum, inclusive começo de palavra: "extensor" ~ "extensora"). Só sugestão. */
export function closestExercises(name: string, library: readonly TextLibraryItem[], max = 4): TextLibraryItem[] {
  const mine = tokens(name);
  const same = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5));
  return library
    .map((l) => ({ l, score: Math.max(...namesOf(l).map((n) => { const t = tokens(n); const hit = mine.filter((m) => t.some((x) => same(m, x))).length; return hit / (mine.length + t.length - hit || 1); })) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.l.rank - b.l.rank)
    .slice(0, max)
    .map((x) => x.l);
}

/**
 * As regras entenderam o texto inteiro: todo exercício existe na biblioteca (ou é cardio com parecido), tem prescrição e todo número
 * do texto foi usado. Aí não precisa da IA, que leva de 3 a 6 segundos. Qualquer dúvida vai para a IA.
 */
export function workoutTextIsComplete(days: TextDay[], text: string, library: readonly TextLibraryItem[]): boolean {
  if (!days.length || days.some((d) => !d.items.length || (d.wanted != null && !d.subtitle))) return false;
  const used = new Set<number>();
  const use = (v: number | null) => { if (v != null) used.add(v); };
  for (const d of days) {
    use(d.wanted);
    for (const i of d.items) {
      if (i.kind === "forca" ? !exists(i.name, library) || i.sets == null || i.reps == null : i.kind !== "cardio" || i.minutes == null || !closestExercises(i.name, ofKind("cardio", library), 1).length) return false;
      if (/\d/.test(i.name) || i.note) return false;
      for (const v of [i.sets, i.reps, i.repsMax, i.load, i.rir, i.rirMax, i.pse, i.rest, i.rest != null ? i.rest / 60 : null, i.minutes]) use(v);
      for (const z of [i.intensity, i.badZone]) use(z && /\d/.test(z) ? Number(z.replace(/\D/g, "")) : null);
    }
  }
  const body = normalizeSpoken(text).replace(/\b(treino|dia|ficha)\s+([a-f]|\d{1,2})\b/gi, " ");
  return [...body.matchAll(/\d+(?:\.\d+)?/g)].every((m) => used.has(Number(m[0])));
}

const GROUPS: Array<[string, RegExp]> = [["Quadríceps", /quadr|perna|inferior/], ["Posterior", /posterior|perna|inferior/], ["Glúteo", /glute/], ["Panturrilha", /panturr/], ["Peito", /peit|superior/], ["Costas", /costa|dorsa|superior/], ["Ombro", /ombro/], ["Bíceps", /bicep/], ["Tríceps", /tricep/], ["Core", /core|abdom/]];

/** Sugestão de parecido só dentro do mesmo tipo: cardio entre cardios, mobilidade entre mobilidades. */
const ofKind = (kind: Kind, library: readonly TextLibraryItem[]) =>
  library.filter((l) => (kind === "forca" ? l.modality !== "cardio" && l.modality !== "mobilidade" : kind === "mobilidade" ? l.modality === "mobilidade" || l.modality === "equilibrio" : l.modality === "cardio"));

/** "6 exercícios" com 3 citados: completa com a biblioteca (com animação), do foco do dia, sempre marcado para conferir. */
function complete(day: TextDay, library: readonly TextLibraryItem[]): TextItem[] {
  const strength = day.items.filter((i) => i.kind === "forca");
  const missing = Math.min(12, day.wanted ?? 0) - strength.length;
  if (missing <= 0) return day.items;
  const focus = fold(day.subtitle ?? "");
  let muscles = GROUPS.filter(([, re]) => re.test(focus)).map(([g]) => g);
  if (!muscles.length) muscles = [...new Set(strength.flatMap((i) => closestExercises(i.name, library, 1).map((l) => l.muscle ?? "")))].filter(Boolean);
  const said = new Set(strength.map((i) => tokens(i.name).sort().join(" ")));
  // "leg press" dito vale para todos os que atendem por esse nome: nenhum deles volta como sugestão
  const used = new Set([
    ...strength.flatMap((i) => closestExercises(i.name, library, 1).map((l) => l.id)),
    ...library.filter((l) => namesOf(l).some((n) => said.has(tokens(n).sort().join(" ")))).map((l) => l.id),
  ]);
  const pools = muscles.map((m) => library.filter((l) => l.muscle === m && l.modality === "forca" && l.hasGif && !used.has(l.id)).sort((a, b) => a.rank - b.rank));
  const extra: TextItem[] = [];
  const base = strength[0];
  for (let i = 0; extra.length < missing && pools.some((p) => p.length > i); i++) {
    for (const pool of pools) {
      const l = pool[i];
      if (!l || extra.length >= missing) continue;
      extra.push(item("forca", l.name, { suggested: true, sets: base?.sets ?? null, reps: base?.reps ?? null, repsMax: base?.repsMax ?? null, rir: base?.rir ?? null, rirMax: base?.rirMax ?? null, pse: base?.pse ?? null, rest: base?.rest ?? null }));
    }
  }
  const at = day.items.map((i) => i.kind).lastIndexOf("forca") + 1;
  return [...day.items.slice(0, at), ...extra, ...day.items.slice(at)];
}

export const SUGGESTED_REASON = "Você não citou este exercício: ele completa a quantidade pedida. Confira ou escolha Não importar.";

/** Dias → grupos e campos da Conferência. */
export function textReadResult(days: TextDay[], library: readonly TextLibraryItem[], mode: "demo" | "openai"): DocReadResult {
  const groups: ReadGroup[] = [];
  const fields: ReadField[] = [];
  const suggestions: Record<string, string[]> = {};
  const warnings: string[] = [];
  days.forEach((day, di) => {
    const gid = `d${di}`;
    groups.push({ id: gid, title: day.title, subtitle: day.subtitle });
    complete(day, library).forEach((it, ei) => {
      const k = `${gid}.e${ei}`;
      const add = (suffix: string, label: string, value: string | null, extra: Partial<ReadField> = {}) =>
        fields.push({ key: `${k}.${suffix}`, group: gid, label: `${it.name} · ${label}`, value, unit: null, required: false, uncertain: false, reason: null, options: null, source: it.suggested ? "sugestão da biblioteca" : it.name, page: null, confidence: 0.95, ...extra });
      const n = (v: number | null) => (v == null ? null : fmtNumberBR(v, 2));
      if (it.kind !== "forca" || it.suggested) add("tipo", "tipo", it.kind, it.suggested ? { uncertain: true, reason: SUGGESTED_REASON, confidence: 0.5 } : {});
      if (it.kind === "forca") {
        add("sets", "séries", n(it.sets));
        add("reps", "repetições", n(it.reps));
        if (it.repsMax != null && it.repsMax !== it.reps) add("repsmax", "repetições (máx.)", n(it.repsMax));
        add("load", "carga", n(it.load), { unit: "kg" });
        if (it.pse != null) add("pse", "PSE", n(it.pse));
        else add("rir", "RIR", n(it.rir));
        if (it.rirMax != null) add("rirmax", "RIR (máx.)", n(it.rirMax));
        if (it.rest != null) add("rest", "descanso", n(it.rest), { unit: "s" });
      } else {
        add("min", "tempo", n(it.minutes), { unit: "min" });
        if (it.sets != null) add("sets", "séries", n(it.sets));
        if (it.reps != null) add("reps", "repetições", n(it.reps));
        add("intensity", "intensidade", it.pse != null ? `PSE ${it.pse}` : it.intensity, it.badZone && it.intensity == null && it.pse == null ? { uncertain: true, reason: `${it.badZone} não existe: a escala vai de 1 a 5. Escreva a zona certa ou deixe em branco.`, confidence: 0.5 } : {});
        if (it.kind === "mobilidade") add("region", "região", null);
      }
      if (it.note) add("note", "observação", it.note);
      if (!exists(it.name, library)) {
        const near = [...(it.closest ?? []).flatMap((c) => library.filter((l) => l.name === c)), ...closestExercises(it.name, ofKind(it.kind, library))];
        if (near.length) suggestions[k] = [...new Set(near.map((l) => l.id))].slice(0, 4);
      }
    });
    if (day.wanted && !day.items.some((i) => i.suggested)) {
      const got = complete(day, library).filter((i) => i.kind === "forca").length;
      if (got < day.wanted) warnings.push(`${day.title}: você pediu ${day.wanted} exercícios e há ${got}. Acrescente os que faltam no editor.`);
    }
  });
  return {
    kind: "treino", mode, groups, fields: applyRules("treino", fields), suggestions,
    notice: mode === "demo" ? "Organizei o texto por regras simples. Confira cada exercício antes de salvar." : null,
    warnings, unrecognized: [], legible: fields.length > 0,
  };
}
