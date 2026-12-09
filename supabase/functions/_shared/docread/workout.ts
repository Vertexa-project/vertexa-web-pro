// Treino — leitura DETERMINÍSTICA do texto do PDF (modo demonstração): dias/grupos, exercícios, séries, repetições, carga,
// descanso e observação. Quadro #2114 Entrega 5: fichas divididas em "Treino A/B/C/D", "Dia 1/2" e "Superiores/Inferiores".
// O vínculo do exercício com a biblioteca NÃO é feito aqui (a biblioteca vive no banco): a tela de Conferência liga o nome
// ao catálogo (src/lib/domain/exerciseMatch.ts). Aqui o nome fica como está escrito no documento.
import { fmtNumberBR, foldKeepLength, parseNumberBR } from "./numbers.ts";
import { applyRules } from "./validate.ts";
import { keywordKind, looksLikeProse, parseBlock, sectionHead, type BlockKind, type BlockSpec } from "./blocks.ts";
import { tidyDayName } from "./dayName.ts";
import { ROW_MARK } from "./pdfLayout.ts";
import { parseLabeledRow, rowFields, type RowCells } from "./workoutRow.ts";
import type { ReadField, ReadGroup } from "./types.ts";

/** "Treino A", "Ficha B - Costas", "Dia 1: Peito". */
const DAY_RE = /^(?:treino|ficha|dia)\s+([a-f]|\d{1,2})\b\s*[-–—:|·•]?\s*(.*)$/;
/** "DIA 1 · SEGUNDA": o dia da semana é parte do nome do dia, não o subtítulo (Quadro #2689). */
const WEEKDAY_RE = /^(segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:\s*-?\s*feira)?$/;
const WEEKDAY_NAME: Record<string, string> = { segunda: "Segunda", terca: "Terça", quarta: "Quarta", quinta: "Quinta", sexta: "Sexta", sabado: "Sábado", domingo: "Domingo" };
/** "Superiores", "Treino Inferior - Pernas". */
const SPLIT_RE = /^(?:treino\s+|ficha\s+)?(superior(?:es)?|inferior(?:es)?)\b\s*[-–—:|]?\s*(.*)$/;
const SETS_REPS = /(\d{1,2})\s*(?:x|×|series?\s*(?:x|de)|sets?\s*(?:x|de))\s*(\d{1,3})(?:\s*(?:-|–|—|a|ate)\s*(\d{1,3}))?(?:\s*(?:rep|repeticoes|reps))?/;
const LOAD = /(?:^|[^\d])(\d+(?:[.,]\d+)?)\s*kg\b/;
const LOAD_WORD = /carga\s*:?\s*(\d+(?:[.,]\d+)?)\b/;
const REST_KEY = /\b(?:descanso|desc|intervalo|int|pausa)\b\.?\s*:?\s*(?:de\s+)?/;
const REST_LINE = /^(?:descanso|desc|intervalo|int|pausa)\b/;
const GENERAL_REST = /entre (?:as |os )?(?:series|exercicios|todas|todos)|todos os exercicios|em todas/;
const NOTE_KEY = /^(?:obs(?:ervacao|ervacoes)?|nota|dica)\b\.?\s*:?\s*(.*)$/;
const BARE_REST = /^\s*\d{1,3}\s*(?:s|seg\w*|min\w*|"|″|'')\s*$/;
const IGNORE = /^(?:obs|descanso|intervalo|orienta|assinatura|educador|crefito|cref|paciente|nome|data|documento)/;
const TABLE_COLS: Array<[string, RegExp]> = [["ex", /exercicio/], ["sets", /series/], ["reps", /repeticoes|\breps\b/], ["load", /carga/], ["rest", /descanso|intervalo/]];
const MAX_UNKNOWN = 15;

const clip = (s: string, n = 80) => s.replace(/\s+/g, " ").trim().slice(0, n);
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** "60s", "1 min", "1min30", "1'30", "1:30", "90 seg" → segundos. Sem unidade: número pequeno = minutos (incerto). */
export function parseRest(text: string): { seconds: number; unitGuessed: boolean; bare: number } | null {
  const t = foldKeepLength(text.trim());
  let m = /^(\d{1,2})\s*['′:]\s*(\d{2})\b/.exec(t);
  if (m) return { seconds: Number(m[1]) * 60 + Number(m[2]), unitGuessed: false, bare: Number(m[1]) };
  m = /^(\d{1,3})\s*(?:min|m)[a-z]*\s*(?:e\s*)?(?:(\d{1,2})\s*(?:s|seg\w*)?)?/.exec(t);
  if (m) return { seconds: Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0), unitGuessed: false, bare: Number(m[1]) };
  m = /^(\d{1,3})\s*(?:s|seg\w*|"|″|'')(?![a-z])/.exec(t);
  if (m) return { seconds: Number(m[1]), unitGuessed: false, bare: Number(m[1]) };
  m = /^(\d{1,3})\b/.exec(t);
  if (m) {
    const n = Number(m[1]);
    return { seconds: n <= 10 ? n * 60 : n, unitGuessed: true, bare: n };
  }
  return null;
}

interface DayHead { title: string; subtitle: string | null }

function dayHeading(raw: string, f: string): DayHead | null {
  const dm = DAY_RE.exec(f);
  if (dm) {
    const key = dm[1];
    const kind = f.startsWith("dia") ? "Dia" : "Treino";
    const label = /^[a-f]$/.test(key) ? key.toUpperCase() : key;
    const sub = raw.slice(raw.length - dm[2].length).trim().replace(/^[-–—:|·•\s]+/, "");
    const wd = WEEKDAY_RE.exec(foldKeepLength(sub).replace(/[.\s]+$/, ""));
    if (wd) return { title: `${kind} ${label} · ${WEEKDAY_NAME[wd[1]]}`, subtitle: null };
    return { title: `${kind} ${label}`, subtitle: sub || null };
  }
  const sm = SPLIT_RE.exec(f);
  if (sm) {
    const word = sm[1].startsWith("superior") ? "Superiores" : "Inferiores";
    const sub = raw.slice(raw.length - sm[2].length).trim().replace(/^[-–—:|\s]+/, "");
    return { title: word, subtitle: sub || null };
  }
  return null;
}

interface Common { group: string; unit: string | null; required: boolean; source: string; page: number }
interface ExState { k: string; name: string; common: Common; hasRest: boolean; hasNote: boolean; block?: boolean }

/** Cabeçalho de tabela ("Exercício Séries Repetições Carga Descanso"): colunas na ordem em que aparecem. */
function tableHeader(fb: string): string[] | null {
  if (/\d/.test(fb)) return null;
  const found = TABLE_COLS.map(([k, re]) => [k, fb.search(re)] as const).filter(([, at]) => at >= 0).sort((a, b) => a[1] - b[1]).map(([k]) => k);
  return found.length >= 3 && found.includes("sets") && found.includes("reps") ? found : null;
}

/** Linha de tabela (nome e números por coluna) → a mesma frase que a leitura de musculação já entende ("Nome 4x10 20 kg descanso 60s"). */
function tableRow(body: string, fb: string, cols: string[]): string | null {
  const need = cols.filter((c) => c !== "ex");
  const nums = [...fb.matchAll(/\d+(?:[.,]\d+)?(?:\s*(?:kg|seg\w*|min\w*|s|"|'))?(?:\s*[-–—]\s*\d+(?:[.,]\d+)?)?/g)];
  if (nums.length < need.length) return null;
  const used = nums.slice(nums.length - need.length);
  const name = body.slice(0, used[0].index).replace(/[-–—|:·,\s]+$/, "").trim();
  if (name.length < 2) return null;
  const val: Record<string, string> = {};
  need.forEach((c, i) => { val[c] = used[i][0].trim(); });
  if (!val.sets || !val.reps) return null;
  const load = val.load ? (/kg/.test(val.load) ? val.load : `${val.load} kg`) : "";
  return `${name} ${val.sets}x${val.reps}${load ? ` ${load}` : ""}${val.rest ? ` descanso ${val.rest}` : ""}`;
}

const itemMinutes = (s: number) => fmtNumberBR(s / 60, 1);

export function extractWorkout(pages: string[]): { groups: ReadGroup[]; fields: ReadField[]; unrecognized: string[] } {
  const groups: ReadGroup[] = [];
  const fields: ReadField[] = [];
  const unrecognized: string[] = [];
  const counters = new Map<string, number>();
  let cur = -1;
  let week: string | null = null;
  let unknownCount = 0;
  let last: ExState | null = null;
  let section: BlockKind | null = null;
  let cols: string[] | null = null;
  // Leitura por posição (Quadro #2689): as linhas da tabela chegam prontas, por coluna, com o marcador ROW_MARK.
  const layoutMode = pages.some((p) => p.includes(ROW_MARK));
  let awaitSub = false;
  let tableInDay = false;
  const nextKey = (gid: string) => { const n = counters.get(gid) ?? 0; counters.set(gid, n + 1); return `${gid}.e${n}`; };
  const weekGroup = (): string => {
    if (!week) { week = "w0"; groups.push({ id: week, title: "Na semana", subtitle: "Vale para a semana toda" }); }
    return week;
  };
  const addDay = (rawTitle: string, rawSubtitle: string | null) => {
    const title = tidyDayName(rawTitle) || rawTitle, subtitle = tidyDayName(rawSubtitle) || null;
    cur = groups.filter((g) => g.id !== week).length;
    groups.splice(groups.length - (week ? 1 : 0), 0, { id: `d${cur}`, title, subtitle });
    awaitSub = subtitle == null;
    tableInDay = false;
  };
  const dayGroupRef = () => groups.find((g) => g.id === `d${cur}`);
  /** Linha de tabela já separada por colunas (leitura por posição). */
  const emitRow = (json: string, pi: number) => {
    let row: { c: RowCells; s: string };
    try { row = JSON.parse(json); } catch { return; }
    emitCells(row.c, row.s, pi);
  };
  const emitCells = (c: RowCells, source: string, pi: number) => {
    const name = (c.ex ?? "").replace(/\s+/g, " ").trim();
    if (name.length < 2) { if (unrecognized.length < 10) unrecognized.push(clip(source)); return; }
    const gid = dayGroup(), k = nextKey(gid);
    const common: Common = { group: gid, unit: null, required: false, source: clip(source, 100), page: pi + 1 };
    const st: ExState = { k, name, common, hasRest: true, hasNote: true };
    fields.push(...rowFields(c, { k, gid, name, source: common.source, page: common.page }));
    last = st;
    tableInDay = true;
    awaitSub = false;
  };
  const dayGroup = (): string => {
    if (cur < 0) addDay("Treino", null);
    return `d${cur}`;
  };

  const pushRest = (st: ExState, restText: string) => {
    const r = parseRest(restText);
    if (!r || r.seconds <= 0 || r.seconds > 900 || st.hasRest) return;
    st.hasRest = true;
    const opts = r.unitGuessed ? [...new Set([String(r.seconds), String(r.bare)])] : null;
    fields.push({
      ...st.common, key: `${st.k}.rest`, label: `${cap(st.name)} · descanso`, unit: "s", value: String(r.seconds),
      uncertain: r.unitGuessed, reason: r.unitGuessed ? `O documento não diz a unidade do descanso: lemos ${r.seconds} s. Confira.` : null,
      options: opts, confidence: r.unitGuessed ? 0.5 : 0.95,
    });
  };
  const pushNote = (st: ExState, note: string) => {
    const n = note.replace(/\s+/g, " ").trim().replace(/^[-–—:;,.\s]+|[;,\s]+$/g, "");
    if (n.length < 2 || st.hasNote) return;
    st.hasNote = true;
    fields.push({ ...st.common, key: `${st.k}.note`, label: `${cap(st.name)} · observação`, value: n.slice(0, 200), uncertain: false, reason: null, options: null, confidence: 0.95 });
  };

  /** Aquecimento, cardio ou mobilidade → campos do tipo (tempo, distância, intensidade, região…). */
  const emitBlock = (spec: BlockSpec, raw: string, pi: number, gidOverride?: string) => {
    const gid = gidOverride ?? (spec.weekly || cur < 0 ? weekGroup() : `d${cur}`);
    const k = nextKey(gid);
    const common: Common = { group: gid, unit: null, required: false, source: clip(raw), page: pi + 1 };
    const L = (s: string) => `${cap(spec.name)} · ${s}`;
    const add = (suffix: string, label: string, value: string | null, extra: Partial<ReadField> = {}) =>
      fields.push({ ...common, key: `${k}.${suffix}`, label: L(label), value, uncertain: false, reason: null, options: null, confidence: 0.95, ...extra });
    add("tipo", "tipo", spec.kind, { confidence: 0.9 });
    if (spec.sets != null) add("sets", "séries", String(spec.sets));
    if (spec.reps != null) add("reps", "repetições", String(spec.reps));
    if (spec.seconds != null && spec.unit === "s") add("sec", "tempo", String(spec.seconds), { unit: "s" });
    else if (spec.seconds != null) add("min", "tempo", itemMinutes(spec.seconds), { unit: "min" });
    else if (spec.kind === "cardio" && spec.km == null) add("min", "tempo", null, { unit: "min", uncertain: true, reason: "O documento não diz o tempo. Preencha ou deixe em branco se não houver.", confidence: 0 });
    if (spec.km != null) add("km", "distância", fmtNumberBR(spec.km, 2), { unit: "km" });
    if (spec.intensity) add("intensity", "intensidade", spec.intensity);
    if (spec.hr) add("hr", "frequência cardíaca", spec.hr, { unit: "bpm" });
    if (spec.loadKg != null && spec.kind === "aquecimento") add("load", "carga", fmtNumberBR(spec.loadKg, 2), { unit: "kg" });
    if (spec.kind === "mobilidade") {
      add("region", "região", spec.region, spec.region ? {} : { uncertain: true, reason: "Não deu para saber a região do corpo. Escolha uma.", confidence: 0 });
    }
    if (gid === week) {
      if (spec.freq != null) add("freq", "vezes por semana", String(spec.freq));
      else if (!/final de cada treino/i.test(spec.note ?? "")) add("freq", "vezes por semana", null, { uncertain: true, reason: "O documento não diz quantas vezes por semana.", confidence: 0 });
    }
    if (spec.note) add("note", "observação", spec.note.slice(0, 200));
    const st: ExState = { k, name: spec.name, common, hasRest: true, hasNote: Boolean(spec.note), block: true };
    last = st;
  };

  /** Linha que não é nenhum tipo conhecido: vira item "a conferir" com o texto original (nada some em silêncio). */
  const emitUnknown = (raw: string, pi: number) => {
    if (unknownCount >= MAX_UNKNOWN) return;
    unknownCount++;
    const gid = `d${cur}`;
    const k = nextKey(gid);
    const prose = looksLikeProse(raw);
    const common: Common = { group: gid, unit: null, required: false, source: clip(raw, 100), page: pi + 1 };
    fields.push({
      ...common, key: `${k}.tipo`, label: "Linha a conferir · tipo", value: prose ? "ignorar" : null, required: true, uncertain: true,
      reason: prose ? "Parece um comentário, não um exercício. Confirme que pode ficar de fora ou escolha o tipo." : "Não entendi esta linha do documento. Diga o que ela é ou escolha Não importar.",
      options: null, confidence: 0,
    });
    fields.push({ ...common, key: `${k}.name`, label: "Linha a conferir · texto", value: clip(raw, 80), required: true, uncertain: false, reason: null, options: null, confidence: 0.95 });
  };

  pages.forEach((p, pi) => {
    for (const rawLine of p.split(/\r?\n/)) {
      const raw = rawLine.trim();
      if (!raw) continue;
      if (raw.startsWith(ROW_MARK)) { emitRow(raw.slice(ROW_MARK.length), pi); continue; }
      const f = foldKeepLength(raw);
      // ficha em tabela: a linha logo abaixo de "DIA 5 · SÁBADO" é o subtítulo do dia, mesmo que comece com "Superiores:" (nunca uma divisão nova)
      if (layoutMode && awaitSub && cur >= 0 && !DAY_RE.test(f) && raw.length >= 3 && raw.length <= 90) {
        awaitSub = false;
        const g = dayGroupRef();
        if (g) { g.subtitle = raw.replace(/\s+/g, " ").trim(); continue; }
      }
      const head = SETS_REPS.test(f) ? null : dayHeading(raw, f);
      if (head) {
        addDay(head.title, head.subtitle);
        last = null;
        section = null;
        cols = null;
        continue;
      }
      let body = raw.replace(/^[-–•*·▪]\s*/, "").replace(/^\d+[.)]\s+/, "");
      let fb = foldKeepLength(body);
      const th = tableHeader(fb);
      if (th) { cols = th; continue; }
      if (layoutMode) {
        // ficha em tabela: texto antes do 1º dia (cabeçalho do paciente, orientações) e texto depois da tabela (rodapé) não são exercício
        awaitSub = false;
        if (cur < 0) continue;
        // depois da tabela: rodapé e orientação não são exercício (cardio/mobilidade/aquecimento seguem para a leitura de blocos)
        if (tableInDay && !sectionHead(body) && !keywordKind(fb)) { last = null; if (!/p[aá]gina\s+\d+|^\W*$/i.test(raw) && unrecognized.length < 10) unrecognized.push(clip(raw)); continue; }
      } else if (awaitSub) {
        awaitSub = false;
        const g = dayGroupRef();
        if (g && cur >= 0 && !g.subtitle && !/\d/.test(raw) && raw.length >= 3 && raw.length <= 80 && !sectionHead(body) && !keywordKind(fb) && !NOTE_KEY.test(fb) && !REST_LINE.test(fb)) { g.subtitle = raw.replace(/\s+/g, " ").trim(); continue; }
      }

      // "Supino reto | Séries: 4 | Repetições: 8 | Descanso: 150 s" (Quadro #2705): campos rotulados, separados por "|"
      const labeled = layoutMode ? null : parseLabeledRow(body);
      if (labeled) { emitCells(labeled, raw, pi); continue; }

      // seções e linhas de aquecimento / cardio / mobilidade
      const sh = sectionHead(body);
      if (sh) {
        if (sh.kind === "forca") {
          section = null;
          if (sh.only) continue;
          body = sh.rest; fb = foldKeepLength(body);
        } else if (sh.only) {
          section = sh.kind; last = null;
          continue;
        } else {
          emitBlock(parseBlock(sh.kind, sh.colon ? sh.rest : body, sh.colon), raw, pi);
          continue;
        }
      } else {
        const kw = keywordKind(fb);
        const strengthy = LOAD.test(fb) || /\b(?:descanso|desc|intervalo|pausa)\b\.?\s*:?\s*(?:de\s+)?\d/.test(fb);
        let kind: BlockKind | null = null;
        if (kw && !(strengthy && kw !== "aquecimento")) kind = kw;
        else if (!kw && section && /\d/.test(fb) && !strengthy && !NOTE_KEY.test(fb) && !REST_LINE.test(fb)) kind = section;
        if (kind) { emitBlock(parseBlock(kind, body, false), raw, pi); continue; }
        if (section && strengthy) section = null;
      }

      let work = body;
      let fw = fb;
      let sr = SETS_REPS.exec(fw);
      if (!sr && cols) {
        const syn = tableRow(body, fb, cols);
        if (syn) { work = syn; fw = foldKeepLength(syn); sr = SETS_REPS.exec(fw); }
      }
      if (!sr) {
        // continuação do exercício anterior: "Obs: ..." ou "Descanso: 60s" na linha de baixo (nunca a regra geral do treino)
        const nk = NOTE_KEY.exec(fb);
        if (last && nk && !GENERAL_REST.test(fb) && (!last.block || /^obs/.test(fb))) { pushNote(last, body.slice(body.length - nk[1].length)); continue; }
        if (last && REST_LINE.test(fb) && !GENERAL_REST.test(fb)) {
          const km = REST_KEY.exec(fb);
          if (km) { pushRest(last, fb.slice(km.index + km[0].length)); continue; }
        }
        if (IGNORE.test(fb) || fb.length < 4) continue;
        // dentro de um dia vira item "a conferir"; antes do 1º dia (título, saudação) só entra na lista se tiver número
        if (cur >= 0) emitUnknown(raw, pi);
        else if (/\d/.test(raw) && unrecognized.length < 10) unrecognized.push(clip(raw));
        last = null;
        continue;
      }
      const after = work.slice(sr.index + sr[0].length);
      const fa = fw.slice(sr.index + sr[0].length);
      let name = work.slice(0, sr.index).replace(/[-–—|:·,\s]+$/, "").trim();
      if (name.length < 2) {
        // "4x10 Supino reto 20 kg": o nome vem depois da série
        name = after.replace(/\(.*$/, "").replace(/\d+(?:[.,]\d+)?\s*kg.*$/i, "").replace(/\b(?:desc|descanso|intervalo|obs)\b.*$/i, "").replace(/^[-–—|:·,\s]+|[-–—|:·,\s]+$/g, "").trim();
      }
      if (name.length < 2) { if (cur >= 0) emitUnknown(raw, pi); else if (unrecognized.length < 10) unrecognized.push(clip(raw)); last = null; continue; }
      const gid = dayGroup(), k = nextKey(gid);
      const common: Common = { group: gid, unit: null, required: false, source: clip(raw), page: pi + 1 };
      const st: ExState = { k, name, common, hasRest: false, hasNote: false };
      last = st;
      fields.push({ ...common, key: `${k}.sets`, label: `${cap(name)} · séries`, value: sr[1], uncertain: false, reason: null, options: null, confidence: 0.95 });
      if (sr[3]) {
        const lo = Number(sr[2]), hi = Number(sr[3]);
        const mid = Math.round((lo + hi) / 2);
        const opts = [...new Set([lo, mid, hi])].filter((n) => n >= 1).map(String);
        fields.push({ ...common, key: `${k}.reps`, label: `${cap(name)} · repetições`, value: null, uncertain: true, reason: `O treino traz ${lo}–${hi} repetições: escolha o número.`, options: opts, confidence: 0.5 });
      } else {
        fields.push({ ...common, key: `${k}.reps`, label: `${cap(name)} · repetições`, value: sr[2], uncertain: false, reason: null, options: null, confidence: 0.95 });
      }
      const ld = LOAD.exec(fa) ?? LOAD_WORD.exec(fa);
      const loadN = ld ? parseNumberBR(ld[1]) : null;
      fields.push({ ...common, key: `${k}.load`, label: `${cap(name)} · carga`, unit: "kg", value: loadN != null ? String(loadN).replace(".", ",") : null, uncertain: false, reason: null, options: null, confidence: ld ? 0.95 : 0 });
      // descanso e observação na mesma linha
      const rk = REST_KEY.exec(fa);
      if (rk) pushRest(st, fa.slice(rk.index + rk[0].length));
      const ob = /\bobs(?:ervacao)?\b\.?\s*:?\s*(.+)$/.exec(fa);
      if (ob) pushNote(st, after.slice(after.length - ob[1].length));
      else {
        const par = /\(([^)]*)\)/.exec(after);
        if (par) {
          const inner = foldKeepLength(par[1]);
          const rr = REST_KEY.exec(inner);
          if (rr) pushRest(st, inner.slice(rr.index + rr[0].length));
          else if (BARE_REST.test(inner)) pushRest(st, inner.trim());
          else if (!/^\s*\d+(?:[.,]\d+)?\s*kg\s*$/.test(inner)) pushNote(st, par[1]);
        }
      }
    }
  });
  const withEx = new Set(fields.map((f) => f.group));
  const keep = groups.filter((g) => withEx.has(g.id));
  return { groups: keep, fields: applyRules("treino", fields.filter((f) => f.group && withEx.has(f.group))), unrecognized };
}
