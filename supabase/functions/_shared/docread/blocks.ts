// Treino — blocos que não são musculação: aquecimento, cardio e mobilidade (Quadro #2660, Entrega 1).
// Leitura DETERMINÍSTICA de uma linha do documento ("Esteira 20 min Z2", "Mobilidade de quadril 2x30s", "Cardio 3x por semana 30 min").
// Puro e sem I/O. O vínculo com a biblioteca de exercícios é feito na tela de Conferência (src/lib/domain/exerciseMatch.ts).
import { foldKeepLength, parseNumberBR } from "./numbers.ts";

export type BlockKind = "aquecimento" | "cardio" | "mobilidade";
export const BLOCK_KINDS: readonly BlockKind[] = ["aquecimento", "cardio", "mobilidade"];
/** Valores do campo `.tipo` de um item do treino. "ignorar" = o profissional decidiu não importar a linha. */
export const ITEM_TYPES = ["forca", "aquecimento", "cardio", "mobilidade", "ignorar"] as const;
export type ItemType = (typeof ITEM_TYPES)[number];
export const ITEM_TYPE_LABEL: Record<ItemType, string> = { forca: "Musculação", aquecimento: "Aquecimento", cardio: "Cardio", mobilidade: "Mobilidade", ignorar: "Não importar" };
/** As mesmas 6 regiões da biblioteca de exercícios (exerciseTaxonomy.ts). */
export const BLOCK_REGIONS = ["quadril", "tornozelo", "coluna_toracica", "ombros", "core", "equilibrio"] as const;
export const REGION_NAME: Record<string, string> = { quadril: "Quadril", tornozelo: "Tornozelo", coluna_toracica: "Coluna torácica", ombros: "Ombros", core: "Estabilidade de core", equilibrio: "Equilíbrio" };

const SECTION_RE: Array<[BlockKind | "forca", RegExp]> = [
  ["aquecimento", /^(?:aquecimento|aquec\.?|warm[- ]?up|ativacao)(?![a-z])/],
  ["cardio", /^(?:cardio|aerobico|aerobica|aerobicos|hiit|condicionamento)(?![a-z])/],
  ["mobilidade", /^(?:mobilidade|alongamentos?|flexibilidade|soltura)(?![a-z])/],
  ["forca", /^(?:musculacao|treino de forca|parte principal|forca)(?![a-z])/],
];
const MOB_KW = /\b(?:mobilidade|alongament\w*|alongar|mobiliza\w*|liberacao miofascial|foam roller|rotacao (?:toracica|de tronco|do tronco)|gato.?camelo|cat.?cow|90\/90|abertura de quadril|open book|livro aberto)\b/;
const CARDIO_KW = /\b(?:cardio|aerobic\w*|hiit|esteira|bike|bicicleta|spinning|corrida|correr|trote|caminhada|caminhar|eliptico|transport|remo erg\w*|remo indoor|rowing|natacao|nadar|pular corda|escada|stair\w*)\b/;
const WARM_KW = /\b(?:aquecimento|aquecer|warm[- ]?up)\b/;
export const MODALITY = /\b(esteira|bike|bicicleta|spinning|corrida|correr|trote|caminhada|caminhar|eliptico|transport|remo erg\w*|remo indoor|rowing|natacao|nadar|pular corda|escada|hiit)\b/;
const LEAD_IN = /^(?:comece|comecar|inicie|finalize|finalizar|termine|terminar|feche|fechar|para fechar|para finalizar|depois|em seguida|por fim|no final|ao final|e depois|faca|fazer|realize|realizar|opcional)\b/;

export interface SectionHead { kind: BlockKind | "forca"; /** texto depois da palavra da seção (original, com pontuação) */ rest: string; /** só o título da seção, sem conteúdo */ only: boolean; /** conteúdo veio depois de ":" ou "-" */ colon: boolean }

/** A linha começa por Aquecimento/Cardio/Mobilidade/Musculação…? Devolve a seção e o que vem depois. */
export function sectionHead(raw: string): SectionHead | null {
  const f = foldKeepLength(raw);
  for (const [kind, re] of SECTION_RE) {
    const m = re.exec(f);
    if (!m) continue;
    const rest = raw.slice(m[0].length);
    const tail = foldKeepLength(rest).replace(/[\s:;\-–—.()]/g, "");
    const hasLetters = /[a-z]/.test(foldKeepLength(rest).replace(/\b\d+\s*(?:min\w*|seg\w*|s|h|km|m|x|rep\w*)\b/g, "").replace(/[0-9]/g, ""));
    if (tail === "" || (!hasLetters && kind !== "forca" && !/\d/.test(tail))) return { kind, rest: "", only: true, colon: false };
    const colon = /^\s*[:\-–—]\s*\S/.test(rest);
    // "(5 min)" ou "5 min": título com tempo → conteúdo
    if (!hasLetters && /\d/.test(tail)) return { kind, rest: rest.replace(/^[\s:\-–—(]+|[\s)]+$/g, ""), only: false, colon: true };
    return { kind, rest: rest.replace(/^\s*[:\-–—]\s*/, ""), only: false, colon };
  }
  return null;
}

/** Palavra-chave da linha (sem seção explícita): aquecimento, mobilidade ou cardio. */
export function keywordKind(fb: string): BlockKind | null {
  if (WARM_KW.test(fb)) return "aquecimento";
  if (MOB_KW.test(fb)) return "mobilidade";
  if (CARDIO_KW.test(fb)) return "cardio";
  return null;
}

const REGION_RULES: Array<[string, RegExp]> = [
  ["tornozelo", /tornozelo|panturrilha|dorsiflex|calcanhar/],
  ["coluna_toracica", /toracic|coluna|torax|gato|cat.?cow|open book|livro aberto|rotacao (?:de|do) tronco/],
  ["ombros", /ombro|escapul|peitoral|punho/],
  ["quadril", /quadril|gluteo|isquio|posterior|flexor|adutor|pombo|sapo|90\/90|coxa/],
  ["core", /\bcore\b|abdomen|lombar|prancha/],
  ["equilibrio", /equilibrio|unipodal/],
];
/** Região do corpo a partir do nome (mobilidade). null = não deu para saber. */
export function inferRegion(text: string): string | null {
  const f = foldKeepLength(text);
  for (const [k, re] of REGION_RULES) if (re.test(f)) return k;
  return null;
}

export interface BlockSpec {
  kind: BlockKind;
  name: string;
  sets: number | null;
  reps: number | null;
  /** segundos de cada execução (ou do bloco todo) */
  seconds: number | null;
  /** unidade em que o documento escreveu o tempo (decide qual campo aparece: minutos ou segundos) */
  unit: "min" | "s" | null;
  km: number | null;
  intensity: string | null;
  hr: string | null;
  region: string | null;
  loadKg: number | null;
  /** vezes por semana (bloco da semana); weekly = a linha fala da semana toda */
  freq: number | null;
  weekly: boolean;
  note: string | null;
}

const WEEK_NOTE: Array<[RegExp, string]> = [
  [/\b(?:ao final|apos|depois|no fim|ao termino)\s+(?:de cada|do|dos|de todo|de todos os|de todo o)\s+treinos?\b|\btodo treino\b|\btodos os treinos\b|\bao final de cada treino\b/, "Ao final de cada treino"],
];
const EDGE_WORDS = new Set(["em", "por", "com", "ritmo", "na", "no", "e", "ou", "durante", "ao", "final", "para", "bem", "a", "o", "total", "tempo", "mais", "ate", "cerca", "aprox", "aproximadamente", "intensidade"]);

function trimEdges(s: string): string {
  const words = s.replace(/[,;:.\-–—()/|]+/g, " ").split(/\s+/).filter(Boolean);
  while (words.length && EDGE_WORDS.has(foldKeepLength(words[0]))) words.shift();
  while (words.length && EDGE_WORDS.has(foldKeepLength(words[words.length - 1]))) words.pop();
  return words.join(" ");
}
const capFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * Lê uma linha de bloco. `body` = texto original; `kind` já decidido; `named` = o texto já veio sem a palavra da seção ("Cardio: Esteira…"),
 * então um nome vazio cai no nome padrão do tipo.
 */
export function parseBlock(kind: BlockKind, body: string, named: boolean): BlockSpec {
  const fb = foldKeepLength(body);
  let work = fb;
  let firstTok = Infinity;
  const take = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(work);
    if (!m) return null;
    firstTok = Math.min(firstTok, m.index);
    work = work.slice(0, m.index) + " ".repeat(m[0].length) + work.slice(m.index + m[0].length);
    return m;
  };
  let freq: number | null = null;
  let weekly = false;
  let weekNote: string | null = null;
  const fm = take(/(\d{1,2})\s*(?:x|vezes|dias)\s*(?:por|na|a|\/)\s*semana/) ?? null;
  if (fm) { freq = Number(fm[1]); weekly = true; }
  else if (take(/\b(?:todos os dias|todo dia|diariamente)\b/)) { freq = 7; weekly = true; }
  else if (take(/\b(?:semanal|na semana|por semana)\b/)) weekly = true;
  for (const [re, txt] of WEEK_NOTE) if (take(re)) { weekly = true; weekNote = txt; }

  const isHiit = /\bhiit\b/.test(fb);
  let hr: string | null = null;
  const hm = take(/\bfc\s*:?\s*(\d{2,3})(?:\s*(?:-|–|—|a|ate)\s*(\d{2,3}))?\s*(?:bpm)?/) ?? take(/(\d{2,3})\s*(?:-|–|—|a)\s*(\d{2,3})\s*bpm/);
  if (hm) hr = hm[2] ? `${hm[1]}-${hm[2]}` : hm[1];

  let sets: number | null = null, reps: number | null = null, seconds: number | null = null, unit: "min" | "s" | null = null;
  const st = take(/(\d{1,2})\s*(?:x|×)\s*(\d{1,3})\s*(s|seg\w*|min\w*|')(?![a-z])/);
  if (st) {
    sets = Number(st[1]);
    const u = st[3].startsWith("min") || st[3] === "'" ? "min" : "s";
    seconds = Number(st[2]) * (u === "min" ? 60 : 1);
    unit = u;
  } else {
    const sr = take(/(\d{1,2})\s*(?:x|×|series?\s*(?:x|de)|sets?\s*(?:x|de))\s*(\d{1,3})(?:\s*(?:-|–|—|a|ate)\s*(\d{1,3}))?(?:\s*(?:rep\w*))?/);
    if (sr) { sets = Number(sr[1]); reps = Number(sr[3] ?? sr[2]); }
  }
  if (seconds == null) {
    const hh = take(/(\d{1,2}(?:[.,]\d)?)\s*(?:h|hora|horas)(?![a-z])/);
    const mm = hh ? null : take(/(\d{1,3})\s*(?:min\w*|')(?![a-z])/);
    const ss = hh || mm ? null : take(/(\d{1,3})\s*(?:s|seg\w*)(?![a-z0-9])/);
    if (hh) { seconds = Math.round((parseNumberBR(hh[1]) ?? 0) * 3600); unit = "min"; }
    else if (mm) { seconds = Number(mm[1]) * 60; unit = "min"; }
    else if (ss) { seconds = Number(ss[1]); unit = "s"; }
  }
  let km: number | null = null;
  const dm = take(/(\d+(?:[.,]\d+)?)\s*(km|quilometros?|metros?|m)(?![a-z])/);
  if (dm) {
    const n = parseNumberBR(dm[1]);
    if (n != null) km = dm[2] === "km" || dm[2].startsWith("quil") ? n : n / 1000;
  }
  if (reps == null) {
    const rm = take(/(\d{1,3})\s*(?:rep\w*|rotac\w*|vezes|giros|voltas|passos)(?![a-z])/);
    if (rm) reps = Number(rm[1]);
  }
  let loadKg: number | null = null;
  const lm = take(/(\d+(?:[.,]\d+)?)\s*kg(?![a-z])/);
  if (lm) loadKg = parseNumberBR(lm[1]);

  let intensity: string | null = null;
  const zm = take(/\bz([1-5])\b/) ?? take(/\bzona\s*([1-5])\b/);
  if (zm) intensity = `Zona ${zm[1]}`;
  if (isHiit) intensity = intensity ?? "Intervalado";
  else {
    const im = take(/\b(leve|suave|moderad[oa]|intens[oa]|forte|baixa intensidade|media intensidade|alta intensidade|rpe\s*\d+)\b/);
    if (im) intensity = capFirst(body.slice(im.index, im.index + im[0].length).toLowerCase());
  }

  // região (mobilidade) e nome
  const region = kind === "mobilidade" ? inferRegion(body) : null;
  const outsideParens = fb.replace(/\([^)]*\)/g, (m) => " ".repeat(m.length));
  const modality = MODALITY.exec(outsideParens);
  let name = trimEdgesName(body.slice(0, Math.min(firstTok, body.length)));
  const words = name.split(/\s+/).filter(Boolean).length;
  const kindWord = foldKeepLength(name);
  const generic = name === "" || words > 5 || LEAD_IN.test(kindWord) || /^(?:aquecimento|cardio|aerobico|aerobica|warm.?up)$/.test(kindWord);
  if (generic && modality) name = capFirst(body.slice(modality.index, modality.index + modality[0].length).toLowerCase());
  else if (generic) name = named ? DEFAULT_NAME[kind] : name && words <= 5 && !LEAD_IN.test(kindWord) ? name : DEFAULT_NAME[kind];
  name = capFirst(name.length > 70 ? name.slice(0, 70).trim() : name);

  // observação: o que sobrou entre parênteses; senão o resto da frase, se for curto e útil
  let note: string | null = null;
  const par = /\(([^)]{2,120})\)/.exec(body);
  if (par) {
    note = par[1].trim();
    const parAt = body.indexOf(par[0]);
    // o que está entre parênteses não entra na leitura dos números (já lido acima) — só vira observação
    work = work.slice(0, parAt) + " ".repeat(par[0].length) + work.slice(parAt + par[0].length);
  }
  const rest = body.split("").map((c, i) => (work[i] === " " && fb[i] !== " " ? " " : c)).join("").slice(Math.min(firstTok, body.length));
  const leftover = trimEdges(rest.replace(/[A-Za-zÀ-ÿ]+/g, (w) => (MODALITY.test(foldKeepLength(w)) || /^(?:aquecimento|cardio|mobilidade|alongamento|aerobico)$/.test(foldKeepLength(w)) ? " " : w)));
  if (!note && isHiit && st) note = body.slice(st.index + st[0].length).replace(/^[-–—:,\s]+/, "").trim().slice(0, 120) || null;
  if (!note && leftover.length >= 4 && foldKeepLength(leftover) !== foldKeepLength(name) && !/^(?:cardio|aquecimento|mobilidade|alongamento)$/.test(foldKeepLength(leftover))) note = capFirst(leftover).slice(0, 120);
  if (weekNote) note = note ? `${weekNote}. ${note}` : weekNote;
  return { kind, name, sets, reps, seconds, unit, km: km != null && km > 0 ? Math.round(km * 100) / 100 : null, intensity, hr, region, loadKg, freq, weekly, note };
}

const DEFAULT_NAME: Record<BlockKind, string> = { aquecimento: "Aquecimento", cardio: "Cardio", mobilidade: "Mobilidade" };

function trimEdgesName(s: string): string {
  return s.replace(/^[\s•\-–—*·]+/, "").replace(/[\s:;,\-–—|·.(]+$/g, "").replace(/\s+(?:por|durante|de|em|com|na|no|ao|e)$/i, "").trim();
}

/** Linha "descritiva", sem número nem sinal de exercício (comentário, saudação, aviso): o parecer sugerido é "não importar". */
export function looksLikeProse(raw: string): boolean {
  const words = raw.trim().split(/\s+/).filter(Boolean);
  return !/\d/.test(raw) && words.length >= 3;
}
