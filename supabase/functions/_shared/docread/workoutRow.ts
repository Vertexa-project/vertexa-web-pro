// Treino em tabela (Quadro #2689): uma linha da tabela, já separada por colunas, vira os campos do exercício.
// Faixas ("6–8", "2–3 min") guardam mínimo e máximo; RIR e nota técnica têm campo próprio; nada é chutado (o que não lê vira incerto).
import { foldKeepLength } from "./numbers.ts";
import type { ColKey } from "./pdfLayout.ts";
import type { ReadField } from "./types.ts";

export type RowCells = Partial<Record<ColKey, string>>;

const DASH = String.raw`(?:[-–—]|\s+a\s+|\s+ate\s+)`;
const RANGE_RE = new RegExp(String.raw`^(\d{1,3}(?:[.,]\d+)?)\s*(?:${DASH}\s*(\d{1,3}(?:[.,]\d+)?))?$`);
const num = (s: string) => Number(s.replace(",", "."));

/** "6–8", "6-8", "6 a 8" → { lo: 6, hi: 8 }; "10" → { lo: 10, hi: null }; texto que não é número → null. */
export function parseRange(text: string): { lo: number; hi: number | null } | null {
  const m = RANGE_RE.exec(foldKeepLength(text).trim());
  if (!m) return null;
  const lo = num(m[1]), hi = m[2] != null ? num(m[2]) : null;
  return hi != null && hi < lo ? { lo: hi, hi: lo } : { lo, hi: hi != null && hi === lo ? null : hi };
}

const UNIT_MIN = /^(?:min|mins|minuto|minutos|m)$/;
const UNIT_SEC = /^(?:s|seg|segs|segundo|segundos|"|″)$/;
const REST_RE = new RegExp(String.raw`^(\d{1,3}(?:[.,]\d+)?)\s*(?:${DASH}\s*(\d{1,3}(?:[.,]\d+)?))?\s*([a-z"″]*)\.?$`);

/** "2–3 min" = 120 a 180 s; "60–90 s"; "90 s"; "1'30" = 90 s. Sem unidade: ≤ 10 = minutos, senão segundos (incerto). */
export function parseRestRange(text: string): { lo: number; hi: number | null; unitGuessed: boolean } | null {
  const t = foldKeepLength(text).trim();
  const mm = /^(\d{1,2})\s*['′:]\s*(\d{2})$/.exec(t);
  if (mm) return { lo: Number(mm[1]) * 60 + Number(mm[2]), hi: null, unitGuessed: false };
  const m = REST_RE.exec(t);
  if (!m) return null;
  const a = num(m[1]), b = m[2] != null ? num(m[2]) : null, u = m[3];
  let k: number, guessed = false;
  if (UNIT_MIN.test(u)) k = 60;
  else if (UNIT_SEC.test(u)) k = 1;
  else if (u === "") { guessed = true; k = Math.max(a, b ?? 0) <= 10 ? 60 : 1; } else return null;
  const lo = Math.round(Math.min(a, b ?? a) * k), hi = b != null ? Math.round(Math.max(a, b) * k) : null;
  return { lo, hi: hi != null && hi !== lo ? hi : null, unitGuessed: guessed };
}

// ───────── Linha "rótulo: valor" separada por "|" (Quadro #2705): "Supino reto com barra | Séries: 4 | Repetições: 8 | Descanso: 150 s"
const LABEL_KEY: Array<[RegExp, ColKey | "name"]> = [
  [/^(?:series?|sets?)$/, "sets"], [/^(?:repeticoes?|reps?|repeticao)$/, "reps"], [/^(?:descanso|intervalo|pausa|rest)$/, "rest"],
  [/^(?:carga|peso|load)$/, "load"], [/^rir$/, "rir"], [/^(?:obs|observacao|observacoes|nota|notas|dica)$/, "note"], [/^(?:exercicio|nome)$/, "name"],
];
const labelOf = (seg: string): { key: ColKey | "name"; value: string } | null => {
  const m = /^\s*([^:|]{1,20}?)\s*:\s*(.*)$/s.exec(seg);
  if (!m) return null;
  const f = foldKeepLength(m[1]).trim().replace(/\.$/, "");
  const hit = LABEL_KEY.find(([re]) => re.test(f));
  return hit ? { key: hit[1], value: m[2].trim() } : null;
};

/**
 * Linha de exercício com campos "Rótulo: valor" separados por "|". O primeiro pedaço sem rótulo é o nome (ou "Exercício: ...").
 * Só vale com pelo menos 2 pedaços rotulados e séries ou repetições entre eles; qualquer outra linha com "|" fica como estava.
 */
export function parseLabeledRow(text: string): RowCells | null {
  if (!text.includes("|")) return null;
  const segs = text.split("|").map((x) => x.trim()).filter(Boolean);
  const cells: RowCells = {};
  let name = "";
  let labeled = 0;
  for (const seg of segs) {
    const l = labelOf(seg);
    if (!l) { if (!name && labeled === 0) name = seg; else return null; continue; }
    labeled++;
    if (l.key === "name") { name = l.value; continue; }
    if (cells[l.key] != null) return null;
    cells[l.key] = l.value;
  }
  if (name.replace(/[-–—_.·\s]/g, "").length < 2 || labeled < 2 || (cells.sets == null && cells.reps == null)) return null;
  // coluna que o documento não traz fica ausente; séries/repetições ausentes viram "preencha" em rowFields
  cells.ex = name;
  if (cells.sets == null) cells.sets = "";
  if (cells.reps == null) cells.reps = "";
  return cells;
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const EMPTY_CELL = /^[\s\-–—_.·•/]*$/;

export interface RowCtx { k: string; gid: string; name: string; source: string; page: number }

/** Campos do exercício de uma linha da tabela. Campo que a tabela nem tem não aparece; campo com texto que não dá para ler fica vazio e incerto. */
export function rowFields(c: RowCells, x: RowCtx): ReadField[] {
  const out: ReadField[] = [];
  const nm = cap(x.name);
  const add = (suffix: string, label: string, value: string | null, extra: Partial<ReadField> = {}) =>
    out.push({ key: `${x.k}.${suffix}`, group: x.gid, label: `${nm} · ${label}`, value, unit: null, required: false, uncertain: false, reason: null, options: null, source: x.source, page: x.page, confidence: 0.95, ...extra });
  const bad = (suffix: string, label: string, col: string, text: string, extra: Partial<ReadField> = {}) =>
    add(suffix, label, null, { uncertain: true, reason: `O documento traz «${text.slice(0, 30)}» em ${col}: preencha o número.`, confidence: 0, ...extra });
  const txt = (k: ColKey) => (c[k] ?? "").replace(/\s+/g, " ").trim();

  const sets = txt("sets");
  const sr = /^(\d{1,2})\s*(?:x|×)?$/.exec(sets);
  if (sr) add("sets", "séries", sr[1]); else bad("sets", "séries", "Séries", sets);

  const reps = txt("reps");
  const rr = parseRange(reps);
  if (rr) {
    add("reps", "repetições", String(rr.lo));
    if (rr.hi != null) add("repsmax", "repetições (máx.)", String(rr.hi));
  } else bad("reps", "repetições", "Repetições", reps);

  if (c.load != null) {
    const l = txt("load");
    const m = /^(\d+(?:[.,]\d+)?)\s*(?:kg)?$/i.exec(l);
    add("load", "carga", m ? m[1].replace(".", ",") : null, { unit: "kg", ...(l && !m && !EMPTY_CELL.test(l) ? { uncertain: true, reason: `O documento traz «${l.slice(0, 30)}» em Carga: preencha o número.`, confidence: 0 } : {}) });
  } else add("load", "carga", null, { unit: "kg", confidence: 0 });

  const rir = txt("rir");
  if (rir && !EMPTY_CELL.test(rir)) {
    const r = parseRange(rir);
    if (r) {
      add("rir", "RIR", String(r.lo));
      if (r.hi != null) add("rirmax", "RIR (máx.)", String(r.hi));
    } else bad("rir", "RIR", "RIR", rir);
  }

  const rest = txt("rest");
  if (rest && !EMPTY_CELL.test(rest)) {
    const r = parseRestRange(rest);
    if (r && r.lo > 0) {
      const guess = r.unitGuessed ? { uncertain: true, reason: `O documento não diz a unidade do descanso («${rest}»): lemos ${r.lo}${r.hi ? ` a ${r.hi}` : ""} s. Confira.`, confidence: 0.5 } : {};
      add("rest", "descanso", String(r.lo), { unit: "s", ...guess });
      if (r.hi != null) add("restmax", "descanso (máx.)", String(r.hi), { unit: "s", ...guess });
    } else bad("rest", "descanso", "Descanso", rest, { unit: "s" });
  }

  const note = txt("note");
  if (note && !EMPTY_CELL.test(note)) {
    const cut = note.length > 200;
    add("note", "observação", note.slice(0, 200), cut ? { uncertain: true, reason: "Nota técnica longa: o texto foi cortado em 200 caracteres. Confira.", confidence: 0.6 } : {});
  }
  return out;
}
