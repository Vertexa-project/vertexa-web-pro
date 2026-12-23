// Ler suplementos e manipulados (Quadro #2660, entrega 2) — PDF, foto ou texto colado viram uma lista de itens para conferir.
// Mesmo contrato do guia da Vertexa IA: o resultado nasce RASCUNHO, tudo vem do que está escrito (nada é calculado nem completado),
// linha não entendida vira item "a conferir" com o texto original e nada some em silêncio. Puro: sem I/O, roda na função e no navegador.
// Arquivo à parte de propósito (não mexe em DocKind/model.ts/validate.ts): o tipo novo entra de forma aditiva.
import { stripAccents } from "./numbers.ts";

export const SUPPLEMENTS_KIND = "suplementos" as const;
export type SupplementsKind = typeof SUPPLEMENTS_KIND;
export const isSupplementsKind = (v: unknown): v is SupplementsKind => v === SUPPLEMENTS_KIND;

export interface SuppActive { name: string; amount: string }

export interface SuppItem {
  /** "s0", "s1"… (estável na tela). */
  id: string;
  /** null = linha não entendida (a conferir). */
  name: string | null;
  brand: string | null;
  /** Quantidade + unidade por tomada ("6 g", "1 cápsula", "1 porção"). */
  dose: string | null;
  /** cápsula, porção, g, mL… */
  form: string | null;
  /** Quando tomar ("junto ao almoço", "20–30 min antes do treino"). */
  moment: string | null;
  /** Com que frequência ("Diariamente, inclusive sem treino", "2x ao dia"). */
  frequency: string | null;
  durationDays: number | null;
  /** Duração como está escrita ("60 dias", "uso contínuo"). */
  durationText: string | null;
  optional: boolean;
  note: string | null;
  /** Manipulado: ativos e quantidades da fórmula. */
  actives: SuppActive[] | null;
  /** Manipulado: quantidade a aviar ("60 cápsulas"). */
  dispense: string | null;
  isCompounded: boolean;
  /** Texto original de onde saiu o item. */
  source: string;
  page: number | null;
  confidence: number;
  uncertain: boolean;
  reason: string | null;
}

export interface SuppReadResult {
  kind: SupplementsKind;
  mode: "demo" | "openai";
  items: SuppItem[];
  notice: string | null;
  warnings: string[];
  /** Títulos e textos de apoio do documento que não viraram item (aparecem na tela, nada some). */
  skipped: string[];
  legible: boolean;
}

export const NOTICE_NO_SUPPLEMENTS = "Não encontrei suplementos neste texto. Nada foi lido; cadastre à mão ou cole o texto da prescrição.";
export const MAX_PASTED_TEXT = 20000;

// ───────────────────────── expressões
const N = String.raw`(?:\d{1,3}(?:\.\d{3})+|\d+(?:[.,]\d+)?)`;
const RANGE = String.raw`${N}(?:\s*(?:a|à|–|-|—|ou)\s*${N})?`;
const UNITS = String.raw`mcg|mg|µg|ug|kg|g|gramas?|ui|iu|ml|cápsulas?|capsulas?|caps?|comprimidos?|comps?|cp|sachês?|saches?|sache|porç(?:ão|ões)|porcao|porcoes|scoops?|doses?|gotas?|colher(?:es)?(?:\s+de\s+(?:sopa|chá|cha|café|cafe|sobremesa))?|dosadores?|tabletes?|ampolas?|softgels?|unidades?|un|pastilhas?|gomas?`;
export const DOSE_RE = new RegExp(String.raw`(?<![\p{L}\d.,])(${RANGE})\s*(${UNITS})(?![\p{L}\d])`, "iu");
const MASS_UNITS = new Set(["g", "mg", "mcg", "kg", "UI", "mL"]);

const MEALS = String.raw`café da manhã|almoço|jantar|lanche(?: da (?:manhã|tarde))?|treino|refeições|refeição|ceia|desjejum`;
const MOMENT_RES: RegExp[] = [
  /(?<![\p{L}\d])às\s*\d{1,2}(?:[:h]\d{2})?\s*(?:h(?:oras)?)?(?![\p{L}\d])/iu,
  new RegExp(String.raw`(?<![\p{L}\d])\d+(?:\s*[–-]\s*\d+)?\s*(?:min(?:utos?)?|h(?:oras?)?)\s+(?:antes|depois|após|apos)\s+(?:d[oae]s?|de)\s+(?:${MEALS}|\p{L}+)`, "iu"),
  new RegExp(String.raw`(?<![\p{L}\d])(?:junto|próximo|perto|logo)(?:\s+ou\s+\p{L}+)?\s+(?:a|ao|à|da|do|com)\s+(?:o\s+|a\s+|uma?\s+)?(?:${MEALS})`, "iu"),
  new RegExp(String.raw`(?<![\p{L}\d])(?:antes|depois|após|apos|durante)\s+(?:de\s+|d[oa]s?\s+|o\s+|a\s+)?(?:${MEALS}|dormir|deitar)`, "iu"),
  new RegExp(String.raw`(?<![\p{L}\d])(?:no|na|ao|à|com o|com a|em)\s+(?:${MEALS})(?![\p{L}\d])`, "iu"),
  /(?<![\p{L}\d])(?:em jejum|ao acordar|ao deitar|antes de dormir|ao dormir|na hora de dormir|à noite|de noite|de manhã|pela manhã|à tarde|de tarde|pré-treino|pós-treino|pre-treino|pos-treino)(?![\p{L}\d])/iu,
];
const WEEKDAY = String.raw`(?:segundas?|terças?|quartas?|quintas?|sextas?|sábados?|domingos?)(?:-feiras?)?`;
const FREQ_N_RE = /(?<![\p{L}\d])(\d+)\s*(?:x|vezes|vez)\s*(?:ao|por|\/|na|no|à)?\s*(dia|semana|mês|mes)(?![\p{L}\d])/iu;
const FREQ_EVERY_RE = /(?<![\p{L}\d])a cada\s+(\d+)\s*(?:h|horas)(?![\p{L}\d])/iu;
const FREQ_DAILY_RE = /(?<![\p{L}\d])(?:todos os dias|todo dia|diariamente|diário|ao dia|por dia|\/dia)(?![\p{L}\d])/iu;
const FREQ_DAILY_ALL = new RegExp(FREQ_DAILY_RE.source, "giu");
const FREQ_OTHER_RE = new RegExp(String.raw`(?<![\p{L}\d])(?:(?:apenas|só|somente)\s+)?(?:nos dias (?:de|sem) treino|dias alternados|em dias alternados|(?:(?:nas?|às|aos|de)\s+)?${WEEKDAY}(?:\s*(?:,|e|a|à)\s*${WEEKDAY})*)(?![\p{L}\d])`, "iu");
const FREQ_EXTRA_RE = /,?\s*(?:inclusive|também|mesmo)\s+(?:nos\s+dias\s+)?sem\s+treino/iu;
const DURATION_RE = /(?<![\p{L}\d])(?:por|durante|pelos|pelas|pelo)\s+(?:cerca de\s+|um período de\s+)?(\d+)\s*(dias?|semanas?|meses|mês|mes)(?![\p{L}\d])/iu;
const CONTINUOUS_RE = /(?<![\p{L}\d])(?:uso contínuo|uso continuo|contínuo|tempo indeterminado|sem prazo)(?![\p{L}\d])/iu;
const OPTIONAL_RE = /\(?\s*(?<![\p{L}\d])(?:opcional|se introduzido|se for introduzido|se desejar|se quiser)(?![\p{L}\d])\s*\)?/iu;
const DISPENSE_RE = /(?<![\p{L}\d])(?:aviar|avie|manipular|quantidade|qtd\.?)\s*:?\s*(\d+)\s*(cápsulas?|capsulas?|doses?|sachês?|saches?|comprimidos?|ml|g|gramas?|porções|porcoes|gotas?|unidades?)?/iu;
const COMP_UNIT = String.raw`mcg|mg|µg|ug|g|ui|iu|ml|%|meq|ufc|bilhões|bilhoes`;
const COMP_LINE_RE = new RegExp(String.raw`^(.{2,70}?)[\s:.…_-]+(${N})\s*(${COMP_UNIT})\.?$`, "iu");
const POSO_KEY_RE = /(?<![\p{L}\d])(?:tomar|usar|ingerir|posologia|modo de uso|uso:|aviar|avie|manipular|qsp|q\.s\.p|excipiente|veículo|veiculo|via oral|dose:)(?![\p{L}\d])/iu;
const POSO_LINE_RE = /^(?:tomar|usar|uso\b|ingerir|posologia|modo de uso|aviar|avie|manipular|dose\b|duração|q\.?s\.?p\.?|excipiente|veículo|veiculo|via oral|\d+\s*(?:cápsulas?|capsulas?|doses?|sachês?|comprimidos?|ml|gotas|porç)|\d+\s*x\b|por\s+\d+\s*(?:dias|semanas|meses))/iu;
const COMPOUND_HEAD_RE = /^(manipulad[oa]s?|fórmula|formula|composição|composicao)(?:\s+(?:n[ºo.]?\s*)?\d+)?([^:–—]{0,40})?\s*(?:[:–—-]\s*(.*))?$/iu;
const CONTINUATION_RE = /^(?:se|caso|confirmar|conferir|obs\b|obs\.|observação|observações|atenção|evitar|não|nao|em caso|lembrando|importante)(?![\p{L}])/iu;
const STOP_WORDS_NAME = /^(tomar|usar|ingerir|consumir|fazer uso (?:de|do|da))\s+/iu;

// ───────────────────────── unidades
const COUNT_UNITS: Array<[RegExp, string, string]> = [
  [/^(?:cápsulas?|capsulas?|caps?)$/i, "cápsula", "cápsulas"],
  [/^(?:comprimidos?|comps?|cp)$/i, "comprimido", "comprimidos"],
  [/^(?:sachês?|saches?|sache)$/i, "sachê", "sachês"],
  [/^(?:porç(?:ão|ões)|porcao|porcoes)$/i, "porção", "porções"],
  [/^scoops?$/i, "scoop", "scoops"],
  [/^doses?$/i, "dose", "doses"],
  [/^gotas?$/i, "gota", "gotas"],
  [/^dosadores?$/i, "dosador", "dosadores"],
  [/^tabletes?$/i, "tablete", "tabletes"],
  [/^ampolas?$/i, "ampola", "ampolas"],
  [/^softgels?$/i, "softgel", "softgels"],
  [/^(?:unidades?|un)$/i, "unidade", "unidades"],
  [/^pastilhas?$/i, "pastilha", "pastilhas"],
  [/^gomas?$/i, "goma", "gomas"],
];

/** "6" + "gramas" → { text: "6 g", form: "g" }; "2" + "cápsula" → "2 cápsulas". Conserva o número como está escrito. */
export function formatDose(amount: string, unitRaw: string): { text: string; form: string } {
  const unit = unitRaw.trim().replace(/\s+/g, " ");
  const plural = !/^1$/.test(amount.trim());
  const colher = /^colher(?:es)?(?:\s+de\s+(.+))?$/i.exec(unit);
  if (colher) {
    const base = plural ? "colheres" : "colher";
    return { text: `${amount} ${base}${colher[1] ? ` de ${colher[1].toLowerCase()}` : ""}`, form: "colher" };
  }
  for (const [re, one, many] of COUNT_UNITS) if (re.test(unit)) return { text: `${amount} ${plural ? many : one}`, form: one };
  const low = unit.toLowerCase();
  const m = /^gramas?$/.test(low) ? "g" : low === "ml" ? "mL" : low === "iu" || low === "ui" ? "UI" : low === "µg" || low === "ug" ? "mcg" : low;
  return { text: `${amount} ${m}`, form: m };
}

// ───────────────────────── linhas
interface Ln { t: string; page: number | null; bullet: boolean }
const BLANK: Ln = { t: "", page: null, bullet: false };
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;
const BULLET_RE = /^\s*(?:[-•*·▪●○►]+|\d{1,2}[.)]|[a-z][.)])\s+/;

const fold = (s: string) => stripAccents(s).replace(/\s+/g, " ").trim();
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const isAllCaps = (s: string) => /\p{L}/u.test(s) && s === s.toUpperCase() && !/\d/.test(s);

function toLines(pages: string[]): Ln[] {
  const out: Ln[] = [];
  pages.forEach((p, i) => {
    for (const raw of p.split(/\r?\n|\f/)) {
      const noMd = raw.replace(EMOJI_RE, "").replace(/\uFE0F/g, "").replace(/[*_`#>]+/g, "").replace(/\u00a0/g, " ");
      if (!noMd.trim()) { out.push(BLANK); continue; }
      const bullet = BULLET_RE.test(noMd);
      out.push({ t: clean(noMd.replace(BULLET_RE, "")), page: i + 1, bullet });
    }
    out.push(BLANK);
  });
  return out;
}

const isBoilerplate = (t: string, patient: string | null | undefined): boolean =>
  /documento individual e confidencial/i.test(t) || /^\d{1,2}\s*\/\s*\d{1,2}$/.test(t) || /^fase\s+\d/i.test(t) ||
  (patient != null && patient.trim() !== "" && fold(t) === fold(patient));

// ───────────────────────── extração de um item
interface Span { from: number; to: number }
function cutOut(text: string, spans: Span[]): string {
  const sorted = [...spans].sort((a, b) => b.from - a.from);
  let t = text;
  for (const s of sorted) t = t.slice(0, s.from) + " \u0001 " + t.slice(s.to);
  return t;
}
const spanOf = (m: RegExpExecArray): Span => ({ from: m.index, to: m.index + m[0].length });

function leftoverNote(text: string): string | null {
  const parts = text.split("\u0001").map((p) => p.replace(/^[\s,;.:–—|()-]+|[\s,;:–—|()-]+$/g, "").replace(/^(?:e|ou|de|do|da|ao|à|no|na|em)\s+(?=\S)/i, "").trim()).filter((p) => p.length > 2 && !/^(?:e|ou|de|do|da|ao|à|no|na|em|por|com|junto|dia)$/i.test(p));
  return parts.length ? clean(parts.join("; ")) : null;
}

interface Fields { dose: string | null; form: string | null; moment: string | null; frequency: string | null; durationDays: number | null; durationText: string | null; optional: boolean; spans: Span[]; doseSpan: Span | null }

function extractFields(text: string, preferCount = false): Fields {
  const spans: Span[] = [];
  let dose: string | null = null, form: string | null = null, doseSpan: Span | null = null;
  const all: RegExpExecArray[] = [];
  const g = new RegExp(DOSE_RE.source, "giu");
  for (let m = g.exec(text); m; m = g.exec(text)) all.push(m);
  const pick = (preferCount ? all.find((m) => !MASS_UNITS.has(formatDose(m[1], m[2]).form)) : undefined) ?? all[0];
  if (pick) { const f = formatDose(pick[1].replace(/\s+/g, " "), pick[2]); dose = f.text; form = f.form; doseSpan = spanOf(pick); spans.push(doseSpan); }

  let durationDays: number | null = null, durationText: string | null = null;
  const dm = DURATION_RE.exec(text);
  if (dm) {
    const n = Number(dm[1]); const u = dm[2].toLowerCase();
    durationDays = u.startsWith("dia") ? n : u.startsWith("sem") ? n * 7 : n * 30;
    durationText = `${n} ${u}`;
    spans.push(spanOf(dm));
  } else {
    const cm = CONTINUOUS_RE.exec(text);
    if (cm) { durationText = cm[0].toLowerCase(); spans.push(spanOf(cm)); }
  }
  const inSpans = (m: RegExpExecArray) => spans.some((s) => m.index < s.to && m.index + m[0].length > s.from);
  const run = (re: RegExp): RegExpExecArray | null => { const m = re.exec(text); return m && !inSpans(m) ? m : null; };

  let freq: string | null = null;
  const fn = run(FREQ_N_RE), fe = run(FREQ_EVERY_RE), fd = run(FREQ_DAILY_RE), fo = run(FREQ_OTHER_RE);
  if (fn) { freq = `${fn[1]}x ${/^d/i.test(fn[2]) ? "ao dia" : /^s/i.test(fn[2]) ? "por semana" : "ao mês"}`; spans.push(spanOf(fn)); }
  else if (fe) { freq = `a cada ${fe[1]} horas`; spans.push(spanOf(fe)); }
  else if (fd) {
    freq = "diariamente";
    for (const m of text.matchAll(FREQ_DAILY_ALL)) { const sp = { from: m.index ?? 0, to: (m.index ?? 0) + m[0].length }; if (!spans.some((x) => sp.from < x.to && sp.to > x.from)) spans.push(sp); }
  }
  else if (fo) { freq = fo[0].trim().toLowerCase(); spans.push(spanOf(fo)); }
  const fx = run(FREQ_EXTRA_RE);
  if (fx) { freq = [freq ?? "diariamente", "inclusive sem treino"].join(", "); spans.push(spanOf(fx)); }

  let moment: string | null = null;
  const moments: string[] = [];
  for (const re of MOMENT_RES) {
    for (const m of text.matchAll(new RegExp(re.source, re.flags.replace("g", "") + "g"))) {
      const sp = { from: m.index ?? 0, to: (m.index ?? 0) + m[0].length };
      if (moments.length < 2 && !spans.some((x) => sp.from < x.to && sp.to > x.from)) { moments.push(clean(m[0]).toLowerCase()); spans.push(sp); }
    }
  }
  if (moments.length) moment = moments.join(", ");

  let optional = false;
  const om = run(OPTIONAL_RE);
  if (om) { optional = true; spans.push(spanOf(om)); }
  return { dose, form, moment, frequency: freq ? cap(freq) : null, durationDays, durationText, optional, spans, doseSpan };
}

function nameFromPrefix(prefix: string): { name: string | null; brand: string | null; optional: boolean } {
  const optional = OPTIONAL_RE.test(prefix);
  let p = prefix.replace(OPTIONAL_RE, " ");
  p = p.replace(STOP_WORDS_NAME, "").replace(/[\s:–—|-]+$/g, "").replace(/^[\s:–—|-]+/g, "").trim();
  let brand: string | null = null;
  const bar = p.split("|").map((x) => x.trim()).filter(Boolean);
  if (bar.length > 1) { p = bar[0]; brand = bar.slice(1).join(" | "); }
  const bm = /\(\s*marca\s*:?\s*([^)]+)\)/i.exec(p);
  if (bm) { brand = bm[1].trim(); p = p.replace(bm[0], "").trim(); }
  if (!p || p.split(/\s+/).length > 8) return { name: null, brand, optional };
  return { name: p.slice(0, 120), brand, optional };
}

let seq = 0;
const newItem = (source: string, page: number | null, over: Partial<SuppItem>): SuppItem => ({
  id: `s${seq++}`, name: null, brand: null, dose: null, form: null, moment: null, frequency: null, durationDays: null, durationText: null,
  optional: false, note: null, actives: null, dispense: null, isCompounded: false, source: source.slice(0, 400), page, confidence: 1, uncertain: false, reason: null, ...over,
});

function finish(it: SuppItem): SuppItem {
  if (!it.name && !it.dose && it.reason) return { ...it, uncertain: true, confidence: 0.5 };
  const reasons: string[] = [];
  if (!it.name) reasons.push("Não consegui separar o nome. Confira o texto original.");
  if (!it.dose) reasons.push("Não achei a dose (quantidade e unidade).");
  if (it.reason) reasons.push(it.reason);
  const uncertain = reasons.length > 0;
  return { ...it, uncertain, reason: uncertain ? reasons.join(" ") : null, confidence: uncertain ? 0.5 : 1 };
}

/** Uma linha (ou linhas juntas de uma tabela) → item comum. Sem nenhum dado reconhecido, vira linha "a conferir" com o texto original. */
export function parseEntry(text: string, page: number | null = null): SuppItem {
  const src = clean(text);
  const f = extractFields(src);
  const hasData = f.dose != null || f.moment != null || f.frequency != null || f.durationText != null;
  if (!hasData) return finish(newItem(src, page, { reason: "Não entendi esta linha. Corrija ou não inclua." }));
  const firstSpan = f.spans.length ? Math.min(...f.spans.map((s) => s.from)) : src.length;
  const cut = f.doseSpan ? f.doseSpan.from : firstSpan;
  let nm = nameFromPrefix(src.slice(0, cut));
  let spans = f.spans;
  if (!nm.name && f.doseSpan && !src.slice(0, cut).trim()) {
    // "2 cápsulas de Ômega 3 no almoço": o nome vem depois da dose
    const after = src.slice(f.doseSpan.to);
    const m = /^\s*(?:de|do|da)\s+(.+?)(?=\s+(?:no|na|ao|à|às|antes|depois|após|junto|por|durante|em|todos|diariamente|\d+\s*(?:x|vezes))|[,.;]|$)/iu.exec(after);
    if (m) { nm = nameFromPrefix(m[1]); spans = [...spans, { from: f.doseSpan.to + m.index, to: f.doseSpan.to + m.index + m[0].length }]; }
  }
  const rest = cutOut(src, [...spans, { from: 0, to: nm.name || nm.brand ? Math.min(cut, src.length) : 0 }]);
  return finish(newItem(src, page, {
    name: nm.name, brand: nm.brand, dose: f.dose, form: f.form, moment: f.moment ? cap(f.moment) : null, frequency: f.frequency,
    durationDays: f.durationDays, durationText: f.durationText, optional: f.optional || nm.optional, note: leftoverNote(rest),
  }));
}

// ───────────────────────── manipulado
export function parseActives(part: string): { actives: SuppActive[]; rest: string[] } {
  const actives: SuppActive[] = [];
  const rest: string[] = [];
  for (const seg of part.split(/\s*(?:\+|;|\n|,\s(?=\D))\s*/)) {
    const s = seg.trim().replace(/[.\s]+$/g, "");
    if (!s) continue;
    const m = COMP_LINE_RE.exec(s);
    if (m && !/^(?:excipiente|veículo|veiculo|q\.?s\.?p)/i.test(m[1].trim())) actives.push({ name: clean(m[1]).replace(/[:.…_-]+$/g, ""), amount: `${m[2]} ${/^(iu|ui)$/i.test(m[3]) ? "UI" : /^(µg|ug)$/i.test(m[3]) ? "mcg" : m[3].toLowerCase()}` });
    else rest.push(s);
  }
  return { actives, rest };
}

/** Linhas de um manipulado (ativos + posologia) → um item só, com a fórmula. */
export function parseCompounded(lines: string[], page: number | null = null): SuppItem {
  const source = lines.join("\n");
  let title: string | null = null;
  const compPart: string[] = [];
  const poso: string[] = [];
  let excipient: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i];
    const head = i === 0 ? COMPOUND_HEAD_RE.exec(l) : null;
    if (head) {
      const mid = (head[2] ?? "").replace(/^[\s:–—-]+|[\s:–—-]+$/g, "").replace(/^(?:de|para|do|da)\s+/i, "").trim();
      l = (head[3] ?? "").trim();
      if (mid) title = mid;
      else if (l && !DOSE_RE.test(l) && !POSO_KEY_RE.test(l) && !/^(?:fórmula|formula|composição|composicao)$/i.test(l)) { title = l.replace(/^(?:fórmula|formula)\s+(?:para|de|do|da)\s+/i, ""); l = ""; }
      if (!l) continue;
    }
    if (/^(?:fórmula|formula|composição|composicao)\s*:/i.test(l)) l = l.replace(/^[^:]+:\s*/, "");
    if (/^(?:excipiente|veículo|veiculo|q\.?s\.?p)/i.test(l)) { excipient = l.replace(/[.\s]+$/g, ""); continue; }
    const k = POSO_KEY_RE.exec(l);
    if (k) {
      const before = l.slice(0, k.index).trim();
      if (before && parseActives(before).actives.length > 0) { compPart.push(before); poso.push(l.slice(k.index)); }
      else poso.push(l);
      continue;
    }
    if (compPart.length === 0 || COMP_LINE_RE.test(l.replace(/[.\s]+$/g, ""))) { compPart.push(l); continue; }
    // sem palavra-chave: a primeira frase tem os ativos, o resto é posologia
    const sentence = /^(.+?\d\s*(?:mg|mcg|µg|ug|g|ui|iu|ml|%))\.\s+(.+)$/iu.exec(l);
    if (sentence && COMP_LINE_RE.test(sentence[1].split(/\s*(?:\+|;)\s*/).pop()!.trim())) { compPart.push(sentence[1]); poso.push(sentence[2]); }
    else poso.push(l);
  }
  const { actives, rest: compRest } = parseActives(compPart.join("\n"));
  let posoText = clean(poso.join(" ").replace(/(?<![\p{L}\d])(?:posologia|modo de uso|uso)\s*:|(?<![\p{L}\d])(?:tomar|usar|ingerir)(?![\p{L}\d])/giu, " "));
  const dsp = DISPENSE_RE.exec(posoText);
  let dispense: string | null = null;
  if (dsp) {
    dispense = dsp[2] ? formatDose(dsp[1], dsp[2]).text : dsp[1];
    posoText = posoText.slice(0, dsp.index) + " \u0001 " + posoText.slice(dsp.index + dsp[0].length);
  }
  const f = extractFields(posoText, true);
  const rest = cutOut(posoText, f.spans);
  const noteParts = [excipient, leftoverNote(rest), compRest.length ? compRest.join("; ") : null].filter(Boolean) as string[];
  const name = title ? `Manipulado – ${cap(title)}`.slice(0, 120) : actives.length ? `Manipulado: ${actives.map((a) => a.name).join(" + ")}`.slice(0, 120) : "Manipulado";
  let reason: string | null = null;
  if (actives.length === 0) reason = "Não achei os ativos da fórmula (nome e quantidade).";
  else if (!f.dose) reason = "Não achei a posologia (quanto tomar por vez).";
  else reason = enoughForDuration(f.dose, f.form, f.frequency, f.durationDays, dispense);
  return finish(newItem(source, page, {
    name: actives.length || title ? name : null, dose: f.dose, form: f.form, moment: f.moment ? cap(f.moment) : null, frequency: f.frequency,
    durationDays: f.durationDays, durationText: f.durationText, optional: f.optional, note: noteParts.length ? noteParts.join("; ") : null,
    actives: actives.length ? actives : null, dispense, isCompounded: true, reason: actives.length === 0 && !title ? reason : reason,
  }));
}

/** Confere só a conta que está escrita: quantidade aviada × (tomadas por dia × dias). Não completa nada que falte. */
function enoughForDuration(dose: string, form: string | null, freq: string | null, days: number | null, dispense: string | null): string | null {
  if (!dispense || !days) return null;
  const per = /^(\d+)/.exec(dose);
  const dsp = /^(\d+)\s*(\p{L}+)/u.exec(dispense);
  if (!per || !dsp || !form || !dsp[2].toLowerCase().startsWith(form.toLowerCase().slice(0, 5))) return null;
  const fm = freq ? /^(\d+)x ao dia/i.exec(freq) : null;
  const daily = fm ? Number(fm[1]) : freq && /^diariamente/i.test(freq) ? 1 : null;
  if (daily == null) return null;
  const need = Number(per[1]) * daily * days;
  return Number(dsp[1]) < need ? `A quantidade a aviar (${dispense}) não cobre ${days} dias: a posologia pede ${need}. Confira.` : null;
}

// ───────────────────────── documento inteiro
/** Rótulos de cabeçalho/rodapé de receita que não são item. */
export const LABEL_RE = /^(?:paciente|responsável técnico|responsavel tecnico|farmácia|farmacia|prescritor|médico|medico|data|crf|crm|nome)\s*:/i;
export const TABLE_HEAD_RE = /^suplementos?\b.*\b(?:dose|posologia|como tomar|quando)/i;

function isCompLine(t: string): boolean { return COMP_LINE_RE.test(t.replace(/[.\s]+$/g, "")) && !/^(?:tomar|usar)/i.test(t); }

function pagesToRows(lines: Ln[]): { rows: Array<{ lines: string[]; page: number | null; compounded: boolean }>; skipped: string[] } {
  const rows: Array<{ lines: string[]; page: number | null; compounded: boolean }> = [];
  const skipped: string[] = [];
  let i = 0;
  let tableMode = false;
  const hi = lines.findIndex((l) => TABLE_HEAD_RE.test(l.t));
  if (hi >= 0) { tableMode = true; i = hi + 1; }
  let prev: { lines: string[]; page: number | null; compounded: boolean } | null = null;
  const endsSentence = (s: string) => /[.;)]$/.test(s);
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (!l.t) { prev = null; continue; }
    if (tableMode && (isAllCaps(l.t) && l.t.split(/\s+/).length >= 3 || /^\d{2}$/.test(l.t))) {
      const tail: string[] = [l.t];
      for (let j = i + 1; j < lines.length && lines[j].t; j++) tail.push(lines[j].t);
      skipped.push(clean(tail.join(" ")).slice(0, 240));
      break;
    }
    // bloco de manipulado: cabeçalho ou lista de ativos seguida de posologia
    const head = COMPOUND_HEAD_RE.test(l.t) && !/^(?:composição|composicao)\s+(?:corporal|do plano)/i.test(l.t);
    // Lista de ativos sem cabeçalho só é fórmula se a posologia vem logo depois ("Creatina 5 g" e "Whey 30 g" em linhas seguidas são dois suplementos)
    let after = i + 1;
    while (after < lines.length && isCompLine(lines[after].t)) after++;
    const implicit = isCompLine(l.t) && (POSO_LINE_RE.test(lines[after]?.t ?? "") || /^(?:excipiente|veículo|veiculo|q\.?s\.?p)/i.test(lines[after]?.t ?? ""));
    if (head || implicit) {
      const block = [l.t];
      let j = i + 1;
      while (j < lines.length && lines[j].t && (isCompLine(lines[j].t) || (POSO_LINE_RE.test(lines[j].t) && !lines[j].bullet) || /^(?:excipiente|veículo|veiculo|q\.?s\.?p)/i.test(lines[j].t) || (lines[j].t && /^\p{Ll}/u.test(lines[j].t)))) { block.push(lines[j].t); j++; }
      const joined = block.join(" ");
      const single = block.length === 1 && head;
      const inlineOk = parseActives(joined.replace(COMPOUND_HEAD_RE, "$3")).actives.length > 0 || POSO_KEY_RE.test(joined);
      if (block.length > 1 || (single && inlineOk) || (head && !single)) { rows.push({ lines: block, page: l.page, compounded: true }); prev = null; i = j - 1; continue; }
    }
    // linha comum com ativos separados por + e sem outra palavra: fórmula
    const plusParts = parseActives(l.t);
    if (plusParts.actives.length >= 2 && plusParts.rest.length === 0) { rows.push({ lines: [l.t], page: l.page, compounded: true }); prev = null; continue; }

    // Tabela de PDF: o nome ou a dose da mesma linha da tabela quebra em várias linhas; só começa linha nova quem tem nome antes da dose
    // (ou vem depois de uma frase terminada). Texto colado: toda linha é um item, salvo as que continuam a anterior.
    const dm = DOSE_RE.exec(l.t);
    const rowStart = /^\p{Lu}/u.test(l.t) && !CONTINUATION_RE.test(l.t) && ((dm != null && /\p{L}/u.test(l.t.slice(0, dm.index))) || (prev != null && endsSentence(prev.lines[prev.lines.length - 1])));
    const isCont = prev != null && (/^\p{Ll}/u.test(l.t) || CONTINUATION_RE.test(l.t) || (tableMode && !rowStart));
    if (isCont && prev) { prev.lines.push(l.t); continue; }
    if (!tableMode && !DOSE_RE.test(l.t) && (l.t.endsWith(":") || LABEL_RE.test(l.t) || (isAllCaps(l.t) && !COMPOUND_HEAD_RE.test(l.t))) && !FREQ_DAILY_RE.test(l.t)) { skipped.push(l.t); prev = null; continue; }
    prev = { lines: [l.t], page: l.page, compounded: false };
    rows.push(prev);
  }
  return { rows, skipped };
}

export interface ParseOptions { patientName?: string | null }

/** Texto por página (PDF) ou texto colado (uma "página") → itens a conferir. Nada some: o que não foi entendido vira item "a conferir". */
export function parseSupplements(pages: string[], opts: ParseOptions = {}): { items: SuppItem[]; skipped: string[] } {
  seq = 0;
  const lines = toLines(pages).filter((l) => !l.t || !isBoilerplate(l.t, opts.patientName));
  const { rows, skipped } = pagesToRows(lines);
  const items = rows.map((r) => (r.compounded ? parseCompounded(r.lines, r.page) : parseEntry(r.lines.join(" "), r.page)));
  return { items, skipped: skipped.slice(0, 10) };
}

export interface SuppReadInput { pages: string[] | null; isImage: boolean; patientName?: string | null }

/** Modo demonstração (sem OPENAI_API_KEY): texto real do PDF ou colado + regras determinísticas. Foto/PDF sem texto = nada lido. */
export function readSupplementsDemo(i: SuppReadInput, noPhoto: string, noText: string): SuppReadResult {
  const base = { kind: SUPPLEMENTS_KIND, mode: "demo" as const, warnings: [] as string[], skipped: [] as string[] };
  if (i.isImage || !i.pages) return { ...base, items: [], notice: noPhoto, legible: false };
  const total = i.pages.reduce((n, p) => n + p.replace(/\s/g, "").length, 0);
  if (total < 8) return { ...base, items: [], notice: noText, legible: false };
  const { items, skipped } = parseSupplements(i.pages, { patientName: i.patientName });
  if (items.length === 0) return { ...base, items: [], skipped, notice: NOTICE_NO_SUPPLEMENTS, legible: false };
  return { ...base, items, skipped, notice: null, legible: true };
}
