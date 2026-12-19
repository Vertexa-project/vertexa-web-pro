// Dieta em TABELA com código (Quadro #3429): "B1 · Vitamina banana + whey  Banana, 100 g; Whey, 30 g; Aveia, 40 g  453".
// Diferente do leitor do #2663 (nome do prato sem separador, itens por vírgula), aqui a célula de ingredientes é "Nome, qtd unidade"
// separada por ";" e o separador do código pode ser "·", "-", "–", "—", "." ou ":". Puro, sem I/O.
// Regras (contrato do cartão):
//  · Seção = linha só com o nome da refeição ("Café da manhã") seguida do cabeçalho "Código / prato Ingredientes (quantidade) kcal" (ignorado).
//  · Linha que começa com código abre uma opção; as linhas seguintes sem código continuam a opção (a célula é quebrada pela largura).
//  · O nome do prato vai até o 1º ingrediente (1ª palavra com inicial maiúscula cujo resto é "Nome, número …"); "+" no nome NÃO separa item.
//  · O número solto no fim da última linha (depois de unidade) é o kcal da opção, em campo próprio — nunca colado no item.
//  · Rodapé "Plano alimentar • valores aproximados Página N" e páginas sem seção (receita especial) não viram refeição nem item.
// Só assume o documento quando ≥ 3 linhas usam "·" ou ";" (é exato); senão devolve null e o leitor antigo segue valendo.
import { foldKeepLength, parseNumberBR } from "./numbers.ts";
import { isTableHeader } from "./dietTable.ts";
import { applyRules } from "./validate.ts";
import type { ReadField, ReadGroup } from "./types.ts";

const MEAL_HEAD = /^(?:cafe da manha|desjejum|lanche da manha|colacao|almoco|lanche da tarde|lanche da noite|lanche|pre[- ]?treino|pos[- ]?treino|jantar|ceia)\s*$/;
const FOOTER = /^plano alimentar\b.*\bpagina\s*\d+\s*$/;
const CODE_ROW = /^([A-Za-z]{1,2}\d{1,2})\s*([·•|:.\-–—])\s*(\S.*)$/;
const UNIT = "(?:g|gr|gramas?|kg|ml|l|un|und|unid|unidades?|fatias?|colher(?:es)?(?: de (?:sopa|cha|chá|sobremesa))?|col|xicaras?|xícaras?|copos?|conchas?|porcoes?|porções?|scoops?|doses?|potes?)";
const KCAL_END = new RegExp(String.raw`^(.*\b${UNIT}\.?|.*\))\s+(\d{1,2}\.\d{3}|\d{2,4})$`, "i");
const FIRST_ING = /^[A-ZÀ-Ý][^,;]*,\s*\d/;
const QTY = new RegExp(String.raw`^(\d+(?:[.,]\d+)?)\s*(${UNIT})?\.?\s*(.*)$`, "i");

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const clip = (s: string, n = 100) => s.replace(/\s+/g, " ").trim().slice(0, n);

interface RawRow { code: string; sep: string; text: string; page: number }
interface Meal { title: string; rows: RawRow[] }

/** Separa o texto depois do código em { nome do prato, ingredientes, kcal }. null = não é linha deste formato. */
export function parseCodeRow(code: string, body: string): { dish: string; ingredients: string; kcal: string | null } | null {
  let text = body.replace(/\s+/g, " ").trim();
  let kcal: string | null = null;
  const k = KCAL_END.exec(text);
  if (k) {
    const n = parseNumberBR(k[2], { integer: true });
    if (n != null && /,\s*\d[\d.,]*\s*[^;]*$/.test(k[1])) { kcal = String(n); text = k[1].trim(); }
  }
  const words = text.split(" ");
  for (let i = 1; i < words.length; i++) {
    if (!/^[A-ZÀ-Ý]/.test(words[i])) continue;
    const rest = words.slice(i).join(" ");
    if (!FIRST_ING.test(rest.split(";")[0])) continue;
    const dish = words.slice(0, i).join(" ").replace(/[,\s]+$/, "");
    if (!dish) return null;
    return { dish, ingredients: rest, kcal };
  }
  void code;
  return null;
}

export interface CodeItem { name: string; qty: string | null; uncertain: boolean; reason: string | null }

/** "Whey, 30 g com água" → { Whey, "30 g com água" }; "Ovos, 2 un." → "2 un"; sem número = incerto (nunca inventa). */
export function parseIngredient(seg: string): CodeItem | null {
  const s = seg.replace(/\s+/g, " ").trim().replace(/[;\s]+$/, "");
  if (s.length < 2) return null;
  const i = s.search(/,\s*\d/);
  if (i < 0) return { name: cap(s.replace(/[,\s]+$/, "")), qty: null, uncertain: true, reason: "O PDF não traz a quantidade." };
  const name = s.slice(0, i).trim();
  const m = QTY.exec(s.slice(i + 1).trim());
  if (!name || !m) return null;
  const n = parseNumberBR(m[1]);
  const num = n != null ? String(n).replace(".", ",") : m[1];
  const unit = m[2] ? m[2].toLowerCase().replace(/\.$/, "") : "";
  const extra = m[3].replace(/^[\s.]+|[\s.]+$/g, "");
  const qty = [num, unit, extra].filter(Boolean).join(" ");
  if (!unit) return { name: cap(name), qty, uncertain: true, reason: "O PDF não traz a unidade (g, ml, un): confirme." };
  return { name: cap(name), qty, uncertain: false, reason: null };
}

function collect(pages: string[]): Meal[] {
  const meals: Meal[] = [];
  let cur: Meal | null = null;
  let inTable = false;
  let row: RawRow | null = null;
  let rowDone = false;
  let lastPage = 0;
  const flush = () => { if (row && cur) cur.rows.push(row); row = null; rowDone = false; };
  pages.forEach((p, pi) => {
    for (const rawLine of p.split(/\r?\n/)) {
      const raw = rawLine.trim();
      if (!raw) continue;
      const fold = foldKeepLength(raw);
      if (pi + 1 !== lastPage) { flush(); inTable = false; cur = null; lastPage = pi + 1; }
      if (FOOTER.test(fold)) continue;
      if (MEAL_HEAD.test(fold)) {
        flush();
        cur = { title: cap(raw.toLowerCase()), rows: [] };
        meals.push(cur);
        inTable = false;
        continue;
      }
      if (cur && !inTable && isTableHeader(fold)) { inTable = true; continue; }
      if (!cur || !inTable) continue;
      if (isTableHeader(fold)) continue;
      const m = CODE_ROW.exec(raw);
      if (m) { flush(); row = { code: m[1].toUpperCase(), sep: m[2], text: m[3], page: pi + 1 }; rowDone = KCAL_END.test(m[3]); continue; }
      if (row && !rowDone) { row.text += ` ${raw}`; rowDone = KCAL_END.test(row.text); }
    }
  });
  flush();
  return meals;
}

/** Leitor da tabela com código. null = o documento não é deste formato (o leitor antigo decide). */
export function extractCodeTable(pages: string[]): { groups: ReadGroup[]; fields: ReadField[]; unrecognized: string[] } | null {
  const meals = collect(pages).filter((m) => m.rows.length > 0);
  const strong = meals.flatMap((m) => m.rows).filter((r) => r.sep === "·" || r.text.includes(";"));
  if (strong.length < 3) return null;

  const groups: ReadGroup[] = [];
  const fields: ReadField[] = [];
  let mi = 0;
  for (const meal of meals) {
    const seen = new Set<string>();
    const rows = meal.rows.flatMap((r) => {
      const p = parseCodeRow(r.code, r.text);
      if (!p || seen.has(r.code)) return [];
      const items = p.ingredients.split(/\s*;\s*/).map(parseIngredient).filter((x): x is CodeItem => x != null);
      if (items.length === 0) return [];
      seen.add(r.code);
      return [{ r, p, items }];
    });
    if (rows.length === 0) continue;
    const base = `m${mi++}`;
    groups.push({ id: base, title: meal.title, subtitle: null });
    fields.push({ key: `${base}.time`, group: base, label: "Horário", value: null, unit: null, required: false, uncertain: false, reason: null, options: null, source: null, page: null, confidence: 0 });
    rows.forEach(({ r, p, items }, n) => {
      const gid = n === 0 ? base : `${base}o${n + 1}`;
      const label = `${r.code} · ${p.dish}`;
      if (n === 0) Object.assign(groups[groups.length - 1], { subtitle: label, option: 1, code: r.code, dish: p.dish });
      else groups.push({ id: gid, title: meal.title, subtitle: label, parent: base, option: n + 1, code: r.code, dish: p.dish });
      if (p.kcal) fields.push({ key: `${gid}.kcal`, group: gid, label: "Calorias", value: p.kcal, unit: "kcal", required: false, uncertain: false, reason: null, options: null, source: clip(r.text), page: r.page, confidence: 0.95 });
      items.forEach((it, k) => fields.push({ key: `${gid}.i${k}`, group: gid, label: it.name, value: it.qty, unit: null, required: false, uncertain: it.uncertain, reason: it.reason, options: null, source: clip(`${r.code} ${r.text}`), page: r.page, confidence: it.uncertain ? 0.5 : 0.95 }));
    });
  }
  if (groups.length === 0) return null;
  return { groups, fields: applyRules("dieta", fields), unrecognized: [] };
}
