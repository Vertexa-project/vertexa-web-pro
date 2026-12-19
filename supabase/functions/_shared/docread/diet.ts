// Dieta — leitura DETERMINÍSTICA do texto do PDF (modo demonstração): refeições com horário, opções exclusivas, itens e quantidades.
// Quadro #2114 (especificação V2, IMP/BUG-01): "07:00 - Café da manhã - 365 kcal" é refeição com horário e kcal; "Opção 1:" abre
// um grupo (nunca vira alimento); "2 ovos + 2 claras" são dois itens; "1 pão francês ou 2 fatias de pão integral" é UM item com troca;
// "Café, se tolerado" guarda a condição sem inventar quantidade. Opção 1 = a própria refeição; opções 2+ = alternativas (group com parent).
import { foldKeepLength, parseNumberBR } from "./numbers.ts";
import { applyRules } from "./validate.ts";
import { extractCodeTable } from "./dietCodes.ts";
import { DISH_ROW_RE, isTableHeader, parseDishRow, splitIngredients, splitTrailingKcal } from "./dietTable.ts";
import type { ReadField, ReadGroup } from "./types.ts";

const MEAL_NAMES = "cafe da manha|desjejum|lanche da manha|colacao|almoco|lanche da tarde|lanche da noite|lanche|pre[- ]?treino|pos[- ]?treino|jantar|ceia|refeicao\\s*\\d+";
/** Horário antes do nome ("07:00 - Café da manhã"), número de ordem ("1) Café") ou nada. */
const MEAL_RE = new RegExp(String.raw`^(?:\d+[.)]\s*)?(?:(\d{1,2})[:h](\d{2})\s*(?:[-–—|·:]\s*)?)?(${MEAL_NAMES})\b(.*)$`);
const OPTION_RE = /^(?:[-–•*·▪]\s*)?op(?:cao|t)\s*(\d{1,2})\b\s*[:.)\-–—]?\s*(.*)$/;
const OR_LINE_RE = /^(?:ou|ou entao)\s*:?$/;
const STOP_RE = /^(?:alternativas|substitu|orienta|observa|obs\b|total|recomenda|hidrata|suplement|assinatura|nutricionista|crn|documento\b|paciente\s*:|data\s*:)/;
const HOUSEHOLD = /\b(colher(?:es)?|colher de sopa|xicaras?|copos?|conchas?|porcoes?|porcao|escumadeiras?)\b/;
const FREE = /\b(a vontade|livre|a gosto)\b/;
const CONDITION = /(?:\s*[,\-–—]\s*|\s+)(se tolerad[oa]|conforme tolerancia|se desejar|opcional)\s*$/;
const TIME = /(\d{1,2})[:h](\d{2})/;
const KCAL = /(\d{1,2}\.\d{3}|\d{2,4})\s*kcal/;
const UNIT_WORDS = "(?:g|gramas?|kg|ml|l|un|unid(?:ades?)?|fatias?|colher(?:es)?(?: de (?:sopa|cha|sobremesa))?|xicaras?|copos?|conchas?|porcoes?|porcao|scoops?|ovos?)";
const LEAD_QTY = new RegExp(String.raw`^(\d+(?:[.,]\d+)?)\s*(${UNIT_WORDS})\b\s*(?:de\s+)?(.+)$`);
const LEAD_COUNT = /^(\d{1,2})\s+([a-z].+)$/;
const TAIL_QTY = new RegExp(String.raw`^(.+?)\s*[-–—:]\s*(\d+(?:[.,]\d+)?\s*${UNIT_WORDS}\b.*)$`);

const TAIL_SPACE = new RegExp(String.raw`^(.+?)\s+(\d+(?:[.,]\d+)?\s*${UNIT_WORDS}\b.*)$`);
const TAIL_BARE = /^([a-z].*?[a-z])\s+(\d+(?:[.,]\d+)?)$/;
/** Troca escrita com "ou" fora de parênteses: "150 g ou carne magra - 130 g" → "150 g (ou carne magra - 130 g)". */
const swapOut = (q: string) => { const m = /^(?![^()]*\()(.+?)\s+ou\s+(.+)$/i.exec(q); return m ? `${m[1]} (ou ${m[2]})` : q; };

const clip = (s: string, n = 80) => s.replace(/\s+/g, " ").trim().slice(0, n);
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

interface Line { raw: string; fold: string; page: number }

function toLines(pages: string[]): Line[] {
  const out: Line[] = [];
  pages.forEach((p, i) => {
    for (const raw of p.split(/\r?\n/)) {
      const t = raw.trim();
      if (t) out.push({ raw: t, fold: foldKeepLength(t), page: i + 1 });
    }
  });
  return out;
}

/** "a; b" e "2 ovos + 2 claras" viram itens separados. */
export function splitItems(s: string): string[] {
  return s
    .split(/\s*;\s*/)
    .flatMap((x) => x.split(/\s+\+\s+/))
    .map((x) => x.trim())
    .filter(Boolean);
}

export interface ParsedItem { name: string; qty: string | null; uncertain: boolean; reason: string | null }

function kcalOf(s: string): string | null {
  const m = KCAL.exec(foldKeepLength(s));
  if (!m) return null;
  const n = parseNumberBR(m[1], { integer: true });
  return n == null ? null : String(n);
}

/** Uma linha de alimento → nome + quantidade escrita. Nunca inventa quantidade: sem número = null (incerto). */
export function parseItem(rawIn: string, opts: { bareNumber?: boolean } = {}): ParsedItem | null {
  let raw = rawIn.replace(/^[-–•*·▪]\s*/, "").replace(/^\d+[.)]\s+/, "").trim();
  if (raw.length < 2) return null;
  // troca dentro do item: "1 pão francês ou 2 fatias de pão integral" → item principal + "(ou 2 fatias de pão integral)"
  let swap = "";
  const sw = /^(\d.*?)\s+ou\s+(\d.*)$/i.exec(raw);
  if (sw) { raw = sw[1].trim(); swap = sw[2].trim(); }
  // condição: "Café sem açúcar, se tolerado" / "Salada verde - conforme tolerância"
  let cond: string | null = null;
  const cm = CONDITION.exec(foldKeepLength(raw));
  if (cm && cm.index > 1) { cond = raw.slice(raw.length - cm[1].length).trim(); raw = raw.slice(0, cm.index).trim(); }
  let f = foldKeepLength(raw);
  let paren = "";
  const pm = /\(([^)]*\d[^)]*|\s*ou\s[^)]*)\)\s*$/.exec(raw);
  if (pm) { paren = pm[1].trim(); raw = raw.slice(0, pm.index).trim(); f = foldKeepLength(raw); }
  let name: string, qty: string | null = null, bareUnit = false;
  const lead = LEAD_QTY.exec(f);
  const tail = lead ? null : TAIL_QTY.exec(f) ?? TAIL_SPACE.exec(f);
  const bare = lead || tail || !opts.bareNumber ? null : TAIL_BARE.exec(f);
  const count = lead || tail || bare ? null : LEAD_COUNT.exec(f);
  if (lead) {
    const n = parseNumberBR(lead[1]);
    const at = f.indexOf(lead[2], lead[1].length);
    const unit = raw.slice(at, at + lead[2].length);
    name = raw.slice(raw.length - lead[3].length).trim();
    let u = unit;
    if (/^ovos?$/i.test(unit)) { u = "un"; name = `${unit} ${name}`.trim(); }
    // "4 colheres de sopa de arroz": a unidade pode vir com "de sopa"
    qty = `${n != null ? String(n).replace(".", ",") : lead[1]} ${u}`.trim();
  } else if (tail) {
    name = raw.slice(0, tail[1].length).trim();
    qty = swapOut(raw.slice(raw.length - tail[2].length).trim());
  } else if (bare) {
    // "Legumes 150": número sem unidade — mantém o que está escrito, mas pede conferência (nunca chuta g/ml)
    name = raw.slice(0, bare[1].length).trim(); qty = raw.slice(raw.length - bare[2].length).trim();
    bareUnit = true;
  } else if (count) {
    // "2 claras", "1 banana média": contagem sem unidade = unidades
    name = raw.slice(raw.length - count[2].length).trim();
    qty = `${count[1]} un`;
  } else if (FREE.test(f)) {
    name = raw.replace(/\s*(à|a)\s+vontade|\s*livre|\s*a gosto/i, "").trim() || raw; qty = "à vontade";
  } else { name = raw; qty = null; }
  name = name.replace(/^de\s+/i, "").replace(/[,\-–—:\s]+$/, "").trim();
  if (!name || name.length < 2) return null;
  let uncertain = false, reason: string | null = null;
  if (qty == null && cond) qty = cond;
  else if (cond) qty = `${qty}, ${cond}`;
  if (qty == null) { uncertain = true; reason = "O PDF não traz a quantidade."; }
  else if (bareUnit) { uncertain = true; reason = "O PDF não traz a unidade (g, ml, un): confirme."; }
  else {
    if (paren) qty = `${qty} (${paren})`;
    if (swap) qty = `${qty} (ou ${swap})`;
    if (!cond && !paren && HOUSEHOLD.test(foldKeepLength(qty)) && !/\d\s*(g|ml|kg)\b/.test(qty)) { uncertain = true; reason = "Medida caseira sem peso: confirme a conversão."; }
  }
  return { name: cap(name), qty, uncertain, reason };
}

/** Rodapé "Horários sugeridos: café 07:00; almoço 12:00; lanche 16:00; jantar 19:30": preenche o horário vazio da refeição que casa com UM só nome. */
function applyDeclaredTimes(lines: Line[], meals: ReadGroup[], fields: ReadField[]): void {
  const hl = lines.find((l) => /^horarios?(?:\s+sugeridos?)?\s*:/.test(l.fold));
  if (!hl) return;
  const body = hl.raw.slice(hl.raw.indexOf(":") + 1);
  for (const part of body.split(/\s*[;,]\s*/)) {
    const m = /^([^\d]+?)\s*[:\-–]?\s*(\d{1,2})[:h](\d{2})[.\s]*$/.exec(part.trim());
    if (!m) continue;
    const key = foldKeepLength(m[1]).trim();
    const hit = meals.filter((g) => { const t = foldKeepLength(g.title); return t === key || t.startsWith(key + " ") || key.startsWith(t + " "); });
    if (hit.length !== 1) continue;
    const f = fields.find((x) => x.key === `${hit[0].id}.time`);
    if (!f || f.value != null) continue;
    Object.assign(f, { value: `${m[2].padStart(2, "0")}:${m[3]}`, source: clip(hl.raw), page: hl.page, confidence: 0.9 });
  }
}

interface Cur { meal: number; gid: string; option: number; items: number }

export function extractDiet(pages: string[]): { groups: ReadGroup[]; fields: ReadField[]; unrecognized: string[] } {
  // Tabela com código ("B1 · Prato  Nome, qtd; …  kcal"): leitura exata por regras (Quadro #3429); se não é esse formato, segue o leitor geral.
  const table = extractCodeTable(pages);
  if (table) return table;
  const lines = toLines(pages);
  const groups: ReadGroup[] = [];
  const fields: ReadField[] = [];
  let meals = 0;
  let cur: Cur | null = null;
  let mealTitle = "";

  const markBase = (base: string) => {
    const g = groups.find((x) => x.id === base);
    if (g) { g.subtitle = "Opção 1"; g.option = 1; }
  };
  const pushParsed = (it: ParsedItem, source: string, page: number) => {
    if (!cur) return;
    fields.push({ key: `${cur.gid}.i${cur.items++}`, group: cur.gid, label: it.name, value: it.qty, unit: null, required: false, uncertain: it.uncertain, reason: it.reason, options: null, source: clip(source), page, confidence: it.uncertain ? 0.5 : 0.95 });
  };
  const pushItems = (text: string, L: Line) => {
    for (const part of splitItems(text)) { const it = parseItem(part); if (it) pushParsed(it, L.raw, L.page); }
  };
  const dishOf = new Map<string, string>();
  const stopped: string[] = [];
  let afterStop = false;
  /** Linha de tabela "B1 - Prato | ingredientes | kcal": remonta as linhas quebradas pela célula e vira uma opção da refeição. */
  const readDish = (at: number): number => {
    const L0 = lines[at];
    let text = L0.raw, k = at + 1;
    for (; k < lines.length && k - at < 9; k++) {
      const nl = lines[k];
      const unitNext = /^(g|ml|kg|un|unid\w*|fatias?|colheres?|xicaras?|copos?|porcoes?|conchas?)\b/.test(nl.fold);
      if (!unitNext) {
        if (nl.page !== L0.page || splitTrailingKcal(text).kcal != null) break;
        if (DISH_ROW_RE.test(nl.fold) || (MEAL_RE.test(nl.fold) && !LEAD_QTY.test(nl.fold)) || isTableHeader(nl.fold) || STOP_RE.test(nl.fold) || OPTION_RE.test(nl.fold)) break;
      }
      text += ` ${nl.raw}`;
    }
    const row = parseDishRow(text);
    if (!row || !cur) return at;
    openOption(cur.option + 1, L0, "");
    dishOf.set(cur.gid, `${row.code} - ${row.name}`);
    if (row.kcal && !fields.some((f) => f.key === `${cur!.gid}.kcal`)) fields.push({ key: `${cur.gid}.kcal`, group: cur.gid, label: "Calorias", value: row.kcal, unit: "kcal", required: false, uncertain: false, reason: null, options: null, source: clip(text), page: L0.page, confidence: 0.95 });
    splitIngredients(row.ingredients).forEach((seg, n) => {
      const it = parseItem(seg, { bareNumber: true });
      if (!it) return;
      if (n === 0 && row.nameUnsure && !it.uncertain) { it.uncertain = true; it.reason = "Confira onde termina o nome do prato e começam os ingredientes."; }
      pushParsed(it, text, L0.page);
    });
    return k - 1;
  };
  const openOption = (n: number, L: Line, rest: string) => {
    if (!cur) return;
    const base = `m${cur.meal}`;
    // "Opção 1" (ou itens antes da 1ª opção) = a própria refeição
    if (n <= 1 && cur.option <= 1 && cur.gid === base && cur.items === 0) { cur.option = 1; markBase(base); }
    else {
      const next = Math.max(n, cur.option + 1, 2);
      cur.option = next;
      cur.gid = `${base}o${next}`;
      cur.items = 0;
      markBase(base);
      groups.push({ id: cur.gid, title: mealTitle, subtitle: `Opção ${next}`, parent: base, option: next });
    }
    const kc = kcalOf(rest);
    if (kc && cur.gid !== base) fields.push({ key: `${cur.gid}.kcal`, group: cur.gid, label: "Calorias", value: kc, unit: "kcal", required: false, uncertain: false, reason: null, options: null, source: clip(L.raw), page: L.page, confidence: 0.95 });
    // item na mesma linha: "Opção 2: Whey protein - 30 g"
    const inline = rest.replace(/\s*[(\-–—]*\s*\d{1,2}\.?\d{2,3}\s*kcal\s*\)?/i, "").replace(/^[\s:\-–—]+|[\s\-–—]+$/g, "");
    if (inline.length >= 2) pushItems(inline, L);
  };

  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    if (isTableHeader(L.fold)) continue; // cabeçalho da tabela nunca vira campo
    const mm = MEAL_RE.exec(L.fold);
    if (mm && !LEAD_QTY.test(L.fold)) {
      const meal = meals++;
      const gid = `m${meal}`;
      cur = { meal, gid, option: 0, items: 0 };
      afterStop = false;
      const at = L.fold.length - mm[3].length - mm[4].length;
      mealTitle = cap(L.raw.slice(at, at + mm[3].length).trim().toLowerCase());
      const rest = L.raw.slice(at + mm[3].length);
      let time: string[] | null = mm[1] ? [`${mm[1]}:${mm[2]}`, mm[1], mm[2]] : TIME.exec(rest);
      let kcal = kcalOf(rest);
      // horário/kcal podem vir na linha seguinte ("07:30 · 420 kcal")
      const nxt = lines[i + 1];
      if (nxt && /^[\d:h\s·\-–|.kcal]+$/i.test(nxt.raw) && (TIME.test(nxt.raw) || KCAL.test(nxt.raw))) {
        time = time ?? TIME.exec(nxt.raw); kcal = kcal ?? kcalOf(nxt.raw);
        i++;
      }
      groups.push({ id: gid, title: mealTitle, subtitle: null });
      fields.push({ key: `${gid}.time`, group: gid, label: "Horário", value: time ? `${time[1].padStart(2, "0")}:${time[2]}` : null, unit: null, required: false, uncertain: false, reason: null, options: null, source: time ? clip(L.raw) : null, page: time ? L.page : null, confidence: time ? 0.95 : 0 });
      if (kcal) fields.push({ key: `${gid}.kcal`, group: gid, label: "Calorias", value: kcal, unit: "kcal", required: false, uncertain: false, reason: null, options: null, source: clip(L.raw), page: L.page, confidence: 0.95 });
      continue;
    }
    if (!cur) {
      if (afterStop && /:$/.test(L.raw) && stopped.length < 10) stopped.push(clip(L.raw));
      continue;
    }
    if (STOP_RE.test(L.fold)) { cur = null; afterStop = true; continue; }
    if (DISH_ROW_RE.test(L.fold) && !LEAD_QTY.test(L.fold)) { i = readDish(i); continue; }
    const om = OPTION_RE.exec(L.fold);
    if (om) {
      openOption(Number(om[1]), L, om[2] ? L.raw.slice(L.raw.length - om[2].length) : "");
      continue;
    }
    if (OR_LINE_RE.test(L.fold)) { openOption(Math.max(cur.option, 1) + 1, L, ""); continue; }
    if (/^[\d:h\s·\-–|.kcal]+$/i.test(L.raw)) continue;
    pushItems(L.raw, L);
  }
  // grupo (refeição ou opção) sem item = inútil; a refeição fica se alguma opção dela tem item
  const withItems = new Set(fields.filter((f) => /\.i\d+$/.test(f.key)).map((f) => f.group));
  const keepGroups = groups.filter((g) => withItems.has(g.id) || (!g.parent && groups.some((o) => o.parent === g.id && withItems.has(o.id))));
  // "Opção 1" sozinha (sem 2ª opção) não precisa de rótulo
  for (const g of keepGroups) {
    if (!g.parent && g.option === 1 && !keepGroups.some((o) => o.parent === g.id)) { g.subtitle = null; delete g.option; }
  }
  // prato de tabela: "Opção 2 · J3 - Omelete com arroz" (sem opções: só o nome do prato)
  for (const g of keepGroups) {
    const d = dishOf.get(g.id);
    if (d) g.subtitle = g.option ? `Opção ${g.option} · ${d}` : d;
  }
  applyDeclaredTimes(lines, keepGroups.filter((g) => !g.parent), fields);
  const keepIds = new Set(keepGroups.map((g) => g.id));
  return { groups: keepGroups, fields: applyRules("dieta", fields.filter((f) => f.group && keepIds.has(f.group))), unrecognized: stopped };
}
