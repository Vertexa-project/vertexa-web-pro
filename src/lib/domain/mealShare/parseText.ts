// Lê uma linha de alimento do plano atual ("2 ovos", "150 g de arroz", "4 colheres de sopa de feijão") em nome + quantidade + unidade + medida caseira.
// Nunca inventa quantidade: sem número em g/ml/unidade, a quantidade fica vazia e a medida (se houver) vai para a medida caseira.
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
const MASS = new RegExp(String.raw`^${NUM}\s*(kg|g|gr|gramas?|ml|l|litros?)\b\s*(?:de\s+)?(.+)$`);
const HOUSE = new RegExp(
  String.raw`^${NUM}\s+(unidades?|un|fatias?|colher(?:es)?(?: de (?:sopa|cha|sobremesa))?(?: (?:cheia|rasa|cheias|rasas))?|col\.?(?: de (?:sopa|cha|sobremesa))?|xicaras?|copos?|conchas?|porcoes?|porcao|scoops?|potes?|latas?|pedacos?|ramos?|dose|doses|pratos?)\b\s*(?:de\s+)?(.+)$`,
);
const COUNT = new RegExp(String.raw`^${NUM}\s+([a-z].+)$`);
const TAIL = new RegExp(String.raw`^(.+?)\s*[-–—:]\s*${NUM}\s*(kg|g|gr|gramas?|ml|l)\b\s*(.*)$`);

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
  const t = s.trim().replace(/\s+/g, " ");
  return t ? t[0].toUpperCase() + t.slice(1) : t;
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
  // parênteses viram medida: "Arroz (4 colheres de sopa)"
  let paren = "";
  const pm = /\(([^)]*)\)\s*$/.exec(text);
  if (pm) {
    paren = pm[1].trim();
    text = text.slice(0, pm.index).trim();
  }
  const f = foldChars(text);
  const join = (...p: string[]) => p.filter(Boolean).join(", ");

  let m = MASS.exec(f);
  if (m) {
    const n = toNumber(m[1]);
    const u = m[2];
    const rest = cap(text.slice(text.length - m[3].length));
    if (n != null && rest) {
      const ml = u === "ml" || u === "l" || u.startsWith("litro");
      const mult = u === "kg" || u === "l" || u.startsWith("litro") ? 1000 : 1;
      return { nome: rest, quantidade: n * mult, unidade: ml ? "ml" : "g", medida_caseira: join(paren, swap) };
    }
  }
  m = HOUSE.exec(f);
  if (m) {
    const n = toNumber(m[1]);
    const rest = cap(text.slice(text.length - m[3].length));
    if (n != null && rest) {
      const unitWord = text.slice(m[1].length, text.length - m[3].length).replace(/\s+de\s*$/i, "").trim();
      const isUnit = /^(unidades?|un)$/.test(m[2]);
      const qty = `${m[1]} ${unitWord}`.trim();
      return isUnit
        ? { nome: rest, quantidade: n, unidade: "un", medida_caseira: join(paren, swap) }
        : { nome: rest, quantidade: null, unidade: "g", medida_caseira: join(paren || qty, swap) };
    }
  }
  m = TAIL.exec(f);
  if (m) {
    const n = toNumber(m[2]);
    const name = cap(text.slice(0, m[1].length));
    if (n != null && name) {
      const u = m[3];
      const ml = u === "ml" || u === "l";
      return { nome: name, quantidade: n * (u === "kg" || u === "l" ? 1000 : 1), unidade: ml ? "ml" : "g", medida_caseira: join(paren, swap) };
    }
  }
  m = COUNT.exec(f);
  if (m) {
    const n = toNumber(m[1]);
    const rest = cap(text.slice(text.length - m[2].length));
    if (n != null && rest) return { nome: rest, quantidade: n, unidade: "un", medida_caseira: join(paren, swap) };
  }
  return { nome: cap(text), quantidade: null, unidade: "g", medida_caseira: join(paren, swap) };
}
