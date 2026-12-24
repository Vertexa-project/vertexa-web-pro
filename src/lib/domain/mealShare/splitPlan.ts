// Separa o plano alimentar ATIVO (refeição com itens em texto + alternativas) em refeições, horários, opções A/B/C e itens ligados à base (Quadro #3181).
// Cada "Opção 2" vira uma opção de verdade; itens iguais em todas as opções viram "Em todas"; nome ambíguo na base vira SUGESTÃO a confirmar.
import { matchFood } from "./foodMatch";
import { mealEmojiFor } from "./library";
import { normalizeName } from "./normalize";
import { parseItemLine, type ParsedLine } from "./parseText";
import { MAX_OPTIONS, OPTION_LETTERS } from "./types";
import type { Food, ShareItem, ShareMeal, ShareOption } from "./types";

/** Refeição do plano ativo, como a aba Plano alimentar lê do banco (types/db Meal). */
export interface SourceMeal {
  id?: string;
  time: string | null;
  name: string | null;
  items: string[] | null;
  calories: number | null;
  partial_calories?: number | null;
  order_index?: number | null;
  options?: Array<{ items: string[]; calories: number | null }> | null;
  /** Observação da refeição e complemento diário (Quadro #3428, C07). */
  notes?: string | null;
  kind?: "refeicao" | "complemento";
  /** Itens estruturados (meal_option_items) por option_index (1 = a própria refeição; 2.. = options[0..]). Têm prioridade sobre o texto. */
  structured?: Record<number, StructuredItem[]> | null;
  /** Soma dos alimentos por opção na montagem do rascunho (ShareBaseMeal). */
  calc?: number[];
}

/** Linha de meal_option_items como o plano ativo grava (quantidade decimal, unidade e g por unidade quando conhecidos). */
export interface StructuredItem {
  name: string;
  quantity: number | null;
  unit: string | null;
  grams_per_unit: number | null;
  /** "calculadora: Batata inglesa cozida": o alimento da base que o editor usou na conta. */
  source?: string | null;
}

/** Item que o profissional precisa confirmar: o nome bate com mais de um alimento (ou só parece com algum). */
export interface PendingLink {
  mealId: string;
  itemId: string;
  texto: string;
  suggestions: Food[];
}

export interface SplitResult {
  refeicoes: ShareMeal[];
  pending: PendingLink[];
  stats: { items: number; linked: number; suggested: number; free: number };
}

export type IdFactory = () => string;

export function defaultIdFactory(): IdFactory {
  let n = 0;
  return () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `id-${Date.now().toString(36)}-${(n++).toString(36)}`);
}

/** "Opção 2", "Opção 2:", "Opção 2 - Whey - 30 g", "Opcao 3)". */
const OPTION_MARK = /^\s*(?:[-–•*·▪]\s*)?op[cç][aã]o\s*(\d{1,2})\b\s*[:.)\-–—]?\s*(.*)$/i;
const OR_LINE = /^\s*(?:[-–•*·▪]\s*)?ou\s*$/i;
const EXTRA_NAME = /\b(extra|livre|a vontade|à vontade)\b/i;

function cleanLines(items: string[] | null | undefined): string[] {
  return (items ?? []).filter((x): x is string => typeof x === "string" && x.trim() !== "");
}

/** Divide as linhas de uma refeição em grupos de opções: marcas "Opção N" e linhas "ou" abrem nova opção. */
export function groupOptionLines(lines: string[]): string[][] {
  const groups: string[][] = [[]];
  for (const raw of lines) {
    const m = OPTION_MARK.exec(raw);
    if (m) {
      if (groups[groups.length - 1].length > 0) groups.push([]);
      if (m[2].trim()) groups[groups.length - 1].push(m[2].trim());
      continue;
    }
    if (OR_LINE.test(raw)) {
      if (groups[groups.length - 1].length > 0) groups.push([]);
      continue;
    }
    groups[groups.length - 1].push(raw);
  }
  return groups.filter((g) => g.length > 0);
}

function itemKey(it: ShareItem): string {
  return [normalizeName(it.nome), it.quantidade ?? "", it.unidade, normalizeName(it.medida_caseira)].join("|");
}

function optionName(items: ShareItem[]): string {
  const names = items.slice(0, 2).map((i) => i.nome.replace(/\s+/g, " ").trim()).filter(Boolean);
  return names.join(" e ").slice(0, 60);
}

/** Item estruturado → campos do compartilhável. Quantidade/unidade vazias: cai no texto do nome. Unidade de medida caseira (colher...) vira medida e, com g por unidade, também gramas. */
export function structuredToLine(it: StructuredItem): ParsedLine | null {
  const text = parseItemLine(it.name);
  if (!text) return null;
  const q = it.quantity != null && Number(it.quantity) > 0 ? Number(it.quantity) : null;
  if (q == null) return text;
  const u = (it.unit ?? "").trim().toLowerCase();
  const fmt = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
  if (u === "g" || u === "gr" || u === "grama" || u === "gramas") return { ...text, quantidade: q, unidade: "g" };
  if (u === "kg") return { ...text, quantidade: q * 1000, unidade: "g" };
  if (u === "ml") return { ...text, quantidade: q, unidade: "ml" };
  if (u === "l") return { ...text, quantidade: q * 1000, unidade: "ml" };
  if (u === "" || u === "un" || u === "unidade" || u === "unidades") return { ...text, quantidade: q, unidade: "un" };
  const house = `${fmt(q)} ${u}`;
  const medida = [house, text.medida_caseira].filter(Boolean).join(", ");
  const gpu = it.grams_per_unit != null && Number(it.grams_per_unit) > 0 ? Number(it.grams_per_unit) : null;
  return gpu ? { ...text, quantidade: Math.round(q * gpu * 100) / 100, unidade: "g", medida_caseira: medida } : { ...text, quantidade: null, unidade: "g", medida_caseira: medida };
}

const HOUSE_RE = /^(\d+(?:[.,]\d+)?|\d+\/\d+|½)\s+([^\s,(]+)/;
const stemWord = (w: string) => normalizeName(w).replace(/res$/, "r").replace(/s$/, "");

function houseParts(txt: string): { n: number; word: string } | null {
  const m = HOUSE_RE.exec(txt.trim());
  if (!m) return null;
  const n = m[1] === "½" ? 0.5 : m[1].includes("/") ? Number(m[1].split("/")[0]) / Number(m[1].split("/")[1]) : Number(m[1].replace(",", "."));
  return n > 0 && Number.isFinite(n) ? { n, word: stemWord(m[2]) } : null;
}

/**
 * Medida caseira lida do texto ("2 fatias", "1 xícara") + alimento da base com g por unidade: converte para gramas (ou ml) para o cálculo.
 * Só converte quando a medida do alimento é a mesma palavra (ou o alimento não diz qual é a medida): "2 fatias" de um alimento cuja unidade é "1 unidade" inteira não vira gramas, para não errar o total.
 * Item que ficou em "un" por causa da medida e não pôde ser convertido perde a quantidade (a medida caseira continua escrita).
 */
export function applyFoodHousehold(item: ShareItem, food: Food): ShareItem {
  const house = houseParts(item.medida_caseira);
  if (!house) return item;
  const fromHouse = item.unidade === "un" && item.quantidade != null; // veio de "2 fatias": quantidade = número da medida
  if (!fromHouse && item.quantidade != null) return item; // já tem peso/volume claro
  const gpu = food.grams_per_unit != null && food.grams_per_unit > 0 ? food.grams_per_unit : null;
  const def = houseParts(food.household_default ?? "");
  const same = gpu != null && (def ? def.word === house.word : COUNT_WORDS.has(house.word));
  if (same && gpu != null) {
    const perUnit = def ? gpu / def.n : gpu;
    return { ...item, quantidade: Math.round(house.n * perUnit * 100) / 100, unidade: food.base_unit };
  }
  return fromHouse && gpu != null ? { ...item, quantidade: null, unidade: food.base_unit } : item;
}

const COUNT_WORDS = new Set(["fatia", "pedaco", "unidade", "un"]);

export function splitMeals(meals: SourceMeal[], foods: Food[], newId: IdFactory = defaultIdFactory()): SplitResult {
  const pending: PendingLink[] = [];
  const stats = { items: 0, linked: 0, suggested: 0, free: 0 };
  const ordered = [...meals].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));

  const refeicoes: ShareMeal[] = ordered.map((src, idx) => {
    const mealId = newId();
    const groups = groupOptionLines(cleanLines(src.items));
    // alternativas já estruturadas (meal.options): cada uma é uma opção a mais
    for (const alt of src.options ?? []) {
      const lines = cleanLines(alt.items);
      if (lines.length) groups.push(lines);
    }
    const limited = groups.slice(0, MAX_OPTIONS);
    // meal_option_items: usa a linha estruturada quando o grupo tem o mesmo número de itens; senão lê o texto
    const structuredFor = (gi: number, lines: string[]): StructuredItem[] | null => {
      const rows = src.structured?.[gi + 1];
      return rows && rows.length === lines.length ? rows : null;
    };

    const toItem = (text: string, st: StructuredItem | null = null): ShareItem => {
      const p = st ? structuredToLine(st) ?? parseItemLine(text) : parseItemLine(text);
      const id = newId();
      stats.items += 1;
      const base: ShareItem = { id, nome: p?.nome ?? text.trim(), alimento_id: null, quantidade: p?.quantidade ?? null, unidade: p?.unidade ?? "g", medida_caseira: p?.medida_caseira ?? "" };
      // o alimento que o editor já usou na conta vale antes da busca por nome ("Batata cozida" → Batata inglesa cozida): PDF e tela somam igual
      const used = /^calculadora: (.+)$/.exec(st?.source ?? "")?.[1];
      const byCalc = used ? matchFood(used, foods) : null;
      const direct = matchFood(base.nome, foods);
      const m = direct.status !== "linked" && byCalc?.status === "linked" ? byCalc : direct;
      if (m.status === "linked" && m.food) {
        stats.linked += 1;
        return applyFoodHousehold({ ...base, alimento_id: m.food.id, nome: m.food.name }, m.food);
      }
      if (m.status === "suggest") {
        stats.suggested += 1;
        pending.push({ mealId, itemId: id, texto: base.nome, suggestions: m.suggestions });
      } else stats.free += 1;
      return base;
    };

    const parsed = limited.map((lines, gi) => {
      const st = structuredFor(gi, lines);
      return lines.map((l, k) => toItem(l, st ? st[k] : null));
    });
    let opcoes: ShareOption[] = parsed.map((itens, i) => ({ letra: OPTION_LETTERS[i], nome: optionName(itens), incluida: true, ordem: i, itens }));

    // itens iguais em TODAS as opções (com pelo menos 2) vão para "Em todas"; se alguma opção ficaria vazia, nada é separado
    let comuns: ShareItem[] = [];
    if (opcoes.length >= 2) {
      const keysEach = opcoes.map((o) => new Set(o.itens.map(itemKey)));
      const common = new Set([...keysEach[0]].filter((k) => keysEach.every((s) => s.has(k))));
      const rest = opcoes.map((o) => o.itens.filter((it) => !common.has(itemKey(it))));
      if (common.size > 0 && rest.every((r) => r.length > 0)) {
        const seen = new Set<string>();
        comuns = opcoes[0].itens.filter((it) => {
          const k = itemKey(it);
          if (!common.has(k) || seen.has(k)) return false;
          seen.add(k);
          return true;
        });
        opcoes = opcoes.map((o, i) => ({ ...o, nome: optionName(rest[i]), itens: rest[i] }));
      }
    }

    const nome = src.name?.trim() || `Refeição ${idx + 1}`;
    return {
      id: mealId,
      nome,
      horario: (src.time ?? "").trim().slice(0, 5),
      emoji: mealEmojiFor(nome),
      ordem: idx,
      itens_comuns: comuns,
      opcoes,
      ...(src.notes?.trim() ? { aviso: src.notes.trim() } : {}),
      // complemento diário: sem página própria, vai em "Na sua rotina" e entra no total do dia
      ...(EXTRA_NAME.test(nome) || src.kind === "complemento" ? { extra: true } : {}),
    };
  });

  return { refeicoes, pending, stats };
}
