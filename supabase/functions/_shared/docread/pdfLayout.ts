// Leitura de PDF por POSIÇÃO (Quadro #2689): o texto corrido do PDF perde as colunas ("Supino reto com barra 4 6–8 1–2 2–3 min"),
// então os números trocam de coluna. Aqui os itens de texto do pdf.js (getTextContent: texto + transform com x/y) viram linhas visuais
// com células, e as tabelas de treino são remontadas coluna a coluna. Puro, sem I/O: a função só entrega os itens.
import { foldKeepLength } from "./numbers.ts";

export interface LayoutItem { s: string; x: number; y: number; w: number; h: number }
export interface LayoutPage { items: LayoutItem[] }
export interface LayoutCell { x: number; x2: number; text: string }
export interface LayoutLine { y: number; h: number; cells: LayoutCell[]; text: string }

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Itens de getTextContent() do pdf.js → itens enxutos (guardados como fixture nos testes). */
export function toLayoutPage(items: ReadonlyArray<{ str?: string; transform?: number[]; width?: number; height?: number }>): LayoutPage {
  const out: LayoutItem[] = [];
  for (const it of items) {
    const s = typeof it.str === "string" ? it.str : "";
    if (!s.trim() || !Array.isArray(it.transform) || it.transform.length < 6) continue;
    const h = Math.abs(it.height || it.transform[3] || 0) || 8;
    out.push({ s, x: r1(it.transform[4]), y: r1(it.transform[5]), w: r1(it.width ?? 0), h: r1(h) });
  }
  return { items: out };
}

/** Itens da mesma linha visual (mesmo y, com tolerância pela altura da letra), células separadas por espaço largo. */
export function layoutLines(page: LayoutPage): LayoutLine[] {
  const sorted = [...page.items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: LayoutItem[][] = [];
  for (const it of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].y - it.y) <= Math.max(1.5, 0.4 * Math.max(it.h, row[0].h))) row.push(it);
    else rows.push([it]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const h = Math.max(...row.map((i) => i.h));
    const cells: LayoutCell[] = [];
    for (const it of row) {
      const last = cells[cells.length - 1];
      const gap = last ? it.x - last.x2 : 0;
      if (last && gap <= Math.max(4, 0.55 * h)) {
        last.text += (gap > 0.1 * h ? " " : "") + it.s.trim();
        last.x2 = Math.max(last.x2, it.x + it.w);
      } else cells.push({ x: it.x, x2: it.x + it.w, text: it.s.trim() });
    }
    for (const c of cells) c.text = c.text.replace(/\s+/g, " ").trim();
    return { y: row[0].y, h, cells, text: cells.map((c) => c.text).join(" ") };
  });
}

// ───────────────────────── tabela de treino por colunas
export type ColKey = "ex" | "sets" | "reps" | "rir" | "rest" | "load" | "note";
const COL_RE: Array<[ColKey, RegExp]> = [
  ["ex", /^(?:exercicios?|nome do exercicio|movimento)$/],
  ["sets", /^(?:series?|sets?|ser\.?)$/],
  ["reps", /^(?:repeticoes|reps?\.?|rep\.?|repeticao)$/],
  ["rir", /^(?:rir|rpe|reserva|repeticoes em reserva)$/],
  ["rest", /^(?:descanso|intervalo|pausa|desc\.?)$/],
  ["load", /^(?:carga|peso|kg)$/],
  ["note", /^(?:nota tecnica|notas?|obs\.?|observacao|observacoes|instrucao|instrucoes|execucao|dica|tecnica|detalhes)$/],
];
export interface TableCols { cols: Array<{ key: ColKey; x: number }> }

/** Linha de cabeçalho da tabela de treino ("Exercício | Séries | Reps | RIR | Descanso | Nota técnica"). */
export function detectTableHeader(line: LayoutLine): TableCols | null {
  const cols: TableCols["cols"] = [];
  for (const c of line.cells) {
    const f = foldKeepLength(c.text).replace(/\([^)]*\)/g, "").replace(/[:.]+$/, "").trim();
    const hit = COL_RE.find(([, re]) => re.test(f));
    if (!hit || cols.some((k) => k.key === hit[0])) return null;
    cols.push({ key: hit[0], x: c.x });
  }
  const keys = cols.map((c) => c.key);
  // só é tabela de exercício com nome + séries + repetições (e nada mais além de colunas conhecidas na linha)
  return cols.length >= 3 && keys.includes("ex") && keys.includes("sets") && keys.includes("reps") && cols.length === line.cells.length ? { cols } : null;
}

const PAD = 6;
const colOf = (t: TableCols, c: LayoutCell): number => {
  const cx = (c.x + c.x2) / 2;
  let idx = 0;
  t.cols.forEach((k, i) => { if (i > 0 && cx >= k.x - PAD) idx = i; });
  return idx;
};
/** A célula cabe numa coluna só? Texto corrido que atravessa colunas (rodapé, orientação) não é conteúdo da tabela. */
function fitsOneColumn(t: TableCols, c: LayoutCell): boolean {
  const i = colOf(t, c);
  const right = i + 1 < t.cols.length ? t.cols[i + 1].x - PAD + 4 : Infinity;
  return c.x2 <= right;
}

const NUMERIC = /^\d{1,3}(?:[.,]\d+)?\s*(?:[-–—]\s*\d{1,3}(?:[.,]\d+)?)?(?:\s*(?:x|×))?$/;

export interface TableRow { cells: Partial<Record<ColKey, string>>; text: string; y: number }
/** Linha com séries (número) e repetições preenchidas = abre um exercício. */
export function lineIsData(t: TableCols, l: LayoutLine): boolean {
  const m: Partial<Record<ColKey, string>> = {};
  for (const c of l.cells) { const k = t.cols[colOf(t, c)].key; m[k] = m[k] ? `${m[k]} ${c.text}` : c.text; }
  return NUMERIC.test((m.sets ?? "").trim()) && Boolean((m.reps ?? "").trim());
}

export interface Assembled { lead: LayoutLine[]; rows: TableRow[]; trail: LayoutLine[] }


/**
 * Linhas dentro da tabela → exercícios. O espaçamento separa as linhas: dentro de uma célula quebrada o passo entre linhas é o menor da tabela;
 * entre exercícios ele é maior (preenchimento da célula). Cada trecho com UMA linha de números (séries + repetições) vira um exercício, com as
 * linhas de nome/nota que a célula quebrou. Sem essa folga (ou com 2+ exercícios num trecho), a linha solta vai para o exercício mais próximo.
 * Trecho sem números antes do 1º exercício (subtítulo) ou longe do último (rodapé) sai como texto.
 */
export function assembleRows(lines: LayoutLine[], t: TableCols): Assembled {
  const colsOf = (l: LayoutLine) => {
    const m: Partial<Record<ColKey, string>> = {};
    for (const c of l.cells) { const k = t.cols[colOf(t, c)].key; m[k] = m[k] ? `${m[k]} ${c.text}` : c.text; }
    return m;
  };
  const info = lines.map((l) => ({ l, m: colsOf(l), data: lineIsData(t, l) }));
  const dataIdx = info.map((x, i) => (x.data ? i : -1)).filter((i) => i >= 0);
  if (dataIdx.length === 0) return { lead: lines, rows: [], trail: [] };

  const gaps = info.slice(1).map((x, i) => info[i].l.y - x.l.y);
  const g0 = Math.min(...gaps.filter((g) => g > 0.5), Infinity);
  const segs: number[][] = [[0]];
  gaps.forEach((g, i) => { if (Number.isFinite(g0) && g > g0 * 1.25) segs.push([i + 1]); else segs[segs.length - 1].push(i + 1); });

  const owner = new Map<number, number>(); // índice da linha → índice da linha de números do exercício
  const orphans: number[][] = [];
  for (const seg of segs) {
    const d = seg.filter((i) => info[i].data);
    if (d.length === 0) { orphans.push(seg); continue; }
    for (const i of seg) {
      if (d.length === 1) owner.set(i, d[0]);
      else if (info[i].data) owner.set(i, i);
      else owner.set(i, d.reduce((best, j) => (Math.abs(info[j].l.y - info[i].l.y) < Math.abs(info[best].l.y - info[i].l.y) - 0.01 ? j : best), d[0]));
    }
  }
  const first = dataIdx[0], lastData = dataIdx[dataIdx.length - 1];
  const dg = dataIdx.slice(1).map((i, n) => info[dataIdx[n]].l.y - info[i].l.y).sort((a, b) => a - b);
  const pitch = dg.length ? dg[Math.floor(dg.length / 2)] : 0;
  const lead: LayoutLine[] = [], trail: LayoutLine[] = [];
  for (const seg of orphans) {
    if (seg[0] < first) { seg.forEach((i) => lead.push(info[i].l)); continue; }
    const prev = [...dataIdx].reverse().find((j) => j < seg[0]) ?? lastData;
    if (seg[0] > lastData && pitch > 0 && info[prev].l.y - info[seg[0]].l.y > pitch * 1.6) { seg.forEach((i) => trail.push(info[i].l)); continue; }
    seg.forEach((i) => owner.set(i, prev)); // linha solta logo abaixo do exercício: continuação dele
  }
  const rows = dataIdx.map((di) => {
    const parts = info.map((x, i) => ({ x, i })).filter(({ i }) => owner.get(i) === di).map(({ x }) => x).sort((a, b) => b.l.y - a.l.y);
    const cells: Partial<Record<ColKey, string>> = {};
    for (const p of parts) for (const [k, v] of Object.entries(p.m) as Array<[ColKey, string]>) cells[k] = cells[k] ? `${cells[k]} ${v}` : v;
    return { cells, text: parts.map((p) => p.l.text).join(" "), y: info[di].l.y };
  });
  return { lead, rows, trail };
}

// ───────────────────────── texto para as regras e para a IA
export const ROW_MARK = "\u0001ROW\u0001";

const isDayMarker = (text: string) => text.length < 70 && /^(?:dia|treino|ficha)\s+(?:[a-f]|\d{1,2})\b/.test(foldKeepLength(text));

/** Percorre as linhas da página: texto solto sai como texto; linhas da tabela saem como exercícios. A tabela segue valendo até outro cabeçalho. */
function walkPage(lines: LayoutLine[], carry: TableCols | null, onText: (t: string) => void, onRows: (rows: TableRow[], cols: TableCols) => void, onHeader?: (l: LayoutLine) => void): TableCols | null {
  let cols = carry;
  let buf: LayoutLine[] = [];
  let afterHeader = false; // logo abaixo do cabeçalho (só para reconhecer o cabeçalho que quebra em duas linhas)
  let headY = 0; // y da última linha de cabeçalho (cabeçalho que quebra em 2 linhas: "Carga" + "(kg)")
  const flush = () => {
    if (cols && buf.length) {
      const a = assembleRows(buf, cols);
      a.lead.forEach((l) => onText(l.text));
      onRows(a.rows, cols);
      a.trail.forEach((l) => onText(l.text));
    }
    buf = [];
    afterHeader = false;
  };
  for (const l of lines) {
    const head = detectTableHeader(l);
    if (head) { flush(); cols = head; afterHeader = true; headY = l.y; buf = []; onHeader?.(l); continue; }
    if (isDayMarker(l.text)) { flush(); onText(l.text); continue; }
    if (cols && afterHeader && buf.length === 0 && !lineIsData(cols, l) && headY - l.y <= 1.4 * l.h && !/\d/.test(l.text)) { headY = l.y; continue; }
    if (cols && l.cells.every((c) => fitsOneColumn(cols as TableCols, c))) { buf.push(l); continue; }
    flush();
    onText(l.text);
  }
  flush();
  return cols;
}

export function layoutPagesForRules(pages: LayoutPage[]): string[] {
  let carry: TableCols | null = null;
  return pages.map((p) => {
    const out: string[] = [];
    carry = walkPage(layoutLines(p), carry, (t) => out.push(t), (rows) => {
      for (const r of rows) out.push(ROW_MARK + JSON.stringify({ c: r.cells, s: r.text }));
    });
    return out.join("\n");
  });
}

/** Texto legível para a IA: o cabeçalho e cada exercício numa linha só, células na ordem das colunas separadas por " | ". */
export function layoutPagesForModel(pages: LayoutPage[]): string[] {
  let carry: TableCols | null = null;
  return pages.map((p) => {
    const lines = layoutLines(p);
    const out: string[] = [];
    // o cabeçalho sai como as células dele; as linhas da tabela, remontadas por exercício
    const heads = new Map<number, string>(lines.map((l, i) => [i, l.cells.map((c) => c.text).join(" | ")] as [number, string]).filter(([i]) => detectTableHeader(lines[i]) != null));
    carry = walkPage(lines, carry, (t) => out.push(t), (rows, cols) => {
      for (const r of rows) out.push(cols.cols.map((c) => r.cells[c.key] ?? "").join(" | ").replace(/(?: \| )+$/, ""));
    }, (l) => { const i = lines.indexOf(l); if (heads.has(i)) out.push(heads.get(i)!); });
    return out.join("\n");
  });
}

/** Texto corrido das páginas em layout (para aviso de nome e conferência do que a IA devolve). */
export function layoutPlainPages(pages: LayoutPage[]): string[] {
  return pages.map((p) => layoutLines(p).map((l) => l.text).join("\n"));
}

export const hasExerciseTable = (pages: LayoutPage[]): boolean => pages.some((p) => layoutLines(p).some((l) => detectTableHeader(l) != null));
