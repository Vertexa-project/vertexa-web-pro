// Lê uma linha de alimento do plano atual em nome limpo + quantidade + unidade + medida caseira (Quadro #3181).
// A quantidade pode vir antes ("150 g de arroz", "2 ovos"), depois ("Leite 200 mL", "Banana 65g", "banana - 65 g"),
// entre parênteses ("Banana (65 g)", "1 colher de sopa (15 g)") ou como medida caseira ("1/2 xícara", "4 colheres de sopa").
// Nunca inventa quantidade: sem número em g/ml/unidade a quantidade fica vazia e a medida (se houver) vai para a medida caseira.
import { foldChars } from "./normalize";
import type { ShareUnit } from "./types";

export interface ParsedLine {
  nome: string;
  quantidade: number | null;
  unidade: ShareUnit;
  medida_caseira: string;
}

const WORD_NUM: Record<string, number> = { um: 1, uma: 1, meia: 0.5, meio: 0.5, dois: 2, duas: 2, tres: 3 };
const NUM = String.raw`(\d+(?:[.,]\d+)?|\d+\/\d+|½|um|uma|meia|meio|dois|duas|tres)`;
const MASSU = String.raw`(kg|g|gr|gramas?|ml|l|litros?)`;
const HOUSEW = String.raw`(unidades?|un|fatias?|colher(?:es)?(?: de (?:sopa|cha|sobremesa|cafe))?(?: (?:cheia|rasa|cheias|rasas))?|col\.?(?: de (?:sopa|cha|sobremesa))?|xicaras?|copos?|conchas?|porcoes?|porcao|scoops?|potes?|latas?|pedacos?|ramos?|doses?|pratos?)`;
const SEP = String.raw`(?:\s+|\s*[-–—:,]\s*)`;

const LEAD_MASS = new RegExp(String.raw`^${NUM}\s*${MASSU}\b\.?\s*(?:de\s+)?(.+)$`);
const LEAD_HOUSE = new RegExp(String.raw`^${NUM}\s+${HOUSEW}\b\.?\s*(?:de\s+)?(.+)$`);
const LEAD_COUNT = new RegExp(String.raw`^${NUM}\s+([a-z].+)$`);
const TRAIL_MASS = new RegExp(String.raw`^(.*[a-z].*?)${SEP}${NUM}\s*${MASSU}\.?$`);
const TRAIL_HOUSE = new RegExp(String.raw`^(.*[a-z].*?)${SEP}(${NUM}\s+${HOUSEW}(?: (?:pequen[oa]s?|medi[oa]s?|grandes?))?)\.?$`);
// número solto no fim ("Ovos 2", "Ovo x2"): quantidade em unidades. Só dígitos, e nunca depois de "ômega"/"vitamina" (nome de produto).
const TRAIL_COUNT = new RegExp(String.raw`^(.*?[a-z].*?)(?:\s+|\s*[-–—:,]\s*)(?:x\s*)?(\d+(?:[.,]\d+)?)$`);
const NAME_WITH_NUMBER = /\b(omega|vitamina|vit|b|d|k|q)\s*$/;
/** Medidas que contam peças: viram quantidade em "un" (a medida caseira fica escrita). Colher, xícara, copo e concha só viram gramas se a base souber. */
const COUNT_HOUSE = /^(fatias?|pedacos?)$/;
const PAREN_MASS = new RegExp(String.raw`^(?:~|≈|aprox\.?\s*)?\s*${NUM}\s*${MASSU}\.?$`);
const UNIT_WORD = /^(unidades?|un)$/;

function toNumber(s: string): number | null {
  if (s === "½") return 0.5;
  if (s in WORD_NUM) return WORD_NUM[s];
  if (s.includes("/")) {
    const [a, b] = s.split("/").map(Number);
    return b ? a / b : null;
  }
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function cap(s: string): string {
  const t = s.trim().replace(/\s+/g, " ").replace(/[-–—:,]\s*$/, "").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
}

/** Quantidade + unidade de massa/volume ("kg" e "l" viram g e ml). */
function massOf(numTxt: string, u: string): { quantidade: number; unidade: ShareUnit } | null {
  const n = toNumber(numTxt);
  if (n == null || n <= 0) return null;
  const ml = u === "ml" || u === "l" || u.startsWith("litro");
  const big = u === "kg" || u === "l" || u.startsWith("litro");
  return { quantidade: Math.round(n * (big ? 1000 : 1) * 1000) / 1000, unidade: ml ? "ml" : "g" };
}

interface Core {
  nome: string;
  quantidade: number | null;
  unidade: ShareUnit;
  /** Medida caseira lida do texto ("4 colheres de sopa", "1/2 xícara"). */
  house: string;
  /** Quantidade escrita com "unidade/un" ("1 unidade"): se houver peso entre parênteses, o peso vira a quantidade e isto vira medida caseira. */
  unitText: string;
}

const core = (nome: string, over: Partial<Core> = {}): Core => ({ nome, quantidade: null, unidade: "g", house: "", unitText: "", ...over });

function parseCore(text: string, f: string): Core {
  let m = LEAD_MASS.exec(f);
  if (m) {
    const q = massOf(m[1], m[2]);
    const rest = cap(text.slice(text.length - m[3].length));
    if (q && rest) return core(rest, q);
  }
  m = LEAD_HOUSE.exec(f);
  if (m) {
    const n = toNumber(m[1]);
    const rest = cap(text.slice(text.length - m[3].length));
    if (n != null && rest) {
      const unitWord = text.slice(m[1].length, text.length - m[3].length).replace(/\s+de\s*$/i, "").trim();
      const label = `${text.slice(0, m[1].length)} ${unitWord}`.trim();
      if (UNIT_WORD.test(m[2])) return core(rest, { quantidade: n, unidade: "un", unitText: label });
      return COUNT_HOUSE.test(m[2]) ? core(rest, { quantidade: n, unidade: "un", house: label }) : core(rest, { house: label });
    }
  }
  m = TRAIL_MASS.exec(f);
  if (m) {
    const q = massOf(m[2], m[3]);
    const name = cap(text.slice(0, m[1].length));
    if (q && name) return core(name, q);
  }
  m = TRAIL_HOUSE.exec(f);
  if (m) {
    const name = cap(text.slice(0, m[1].length));
    const label = text.slice(text.length - m[2].length).trim();
    const n = toNumber(m[3]);
    if (name && n != null) {
      if (UNIT_WORD.test(m[4])) return core(name, { quantidade: n, unidade: "un", unitText: label });
      return COUNT_HOUSE.test(m[4]) ? core(name, { quantidade: n, unidade: "un", house: label }) : core(name, { house: label });
    }
  }
  m = TRAIL_COUNT.exec(f);
  if (m && !NAME_WITH_NUMBER.test(m[1])) {
    const n = toNumber(m[2]);
    const name = cap(text.slice(0, m[1].length));
    if (name && n != null && n > 0 && n <= 20) return core(name, { quantidade: n, unidade: "un" });
  }
  m = LEAD_COUNT.exec(f);
  if (m) {
    const n = toNumber(m[1]);
    const rest = cap(text.slice(text.length - m[2].length));
    if (n != null && rest) return core(rest, { quantidade: n, unidade: "un" });
  }
  return core(cap(text));
}

export function parseItemLine(raw: string): ParsedLine | null {
  let text = raw.replace(/^[-–•*·▪]\s*/, "").replace(/^\d+[.)]\s+/, "").trim();
  if (text.length < 2) return null;
  // troca com "ou": "1 pão francês ou 2 fatias de pão integral" → item principal + medida "ou 2 fatias de pão integral"
  let swap = "";
  const sw = /^(\d.*?)\s+ou\s+(\d.*)$/i.exec(text);
  if (sw) {
    text = sw[1].trim();
    swap = `ou ${sw[2].trim()}`;
  }
  // parênteses no fim: peso/volume ("Banana (65 g)") vira quantidade; o resto ("cozidos") vira medida
  let paren = "";
  const pm = /\(([^)]*)\)\s*$/.exec(text);
  if (pm) {
    paren = pm[1].trim();
    text = text.slice(0, pm.index).trim();
  }
  const c = parseCore(text, foldChars(text));
  const join = (...p: string[]) => p.filter(Boolean).join(", ");
  const pmass = paren ? PAREN_MASS.exec(foldChars(paren)) : null;
  const pq = pmass ? massOf(pmass[1], pmass[2]) : null;

  // o peso entre parênteses vale quando a linha não trouxe peso: só medida caseira, ou "N unidade" por extenso
  if (pq && (c.quantidade == null || c.unitText || (c.house && c.unidade === "un"))) {
    return { nome: c.nome, quantidade: pq.quantidade, unidade: pq.unidade, medida_caseira: join(c.house, c.unitText, swap) };
  }
  // parênteses que não são peso ("cozidos") ou concorrem com outra quantidade: ficam como medida caseira
  return { nome: c.nome, quantidade: c.quantidade, unidade: c.unidade, medida_caseira: join(c.house, paren, swap) };
}
