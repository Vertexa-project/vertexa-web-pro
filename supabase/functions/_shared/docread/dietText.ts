// Plano alimentar escrito em texto livre (Quadro #3428, C07): arruma o texto em "horário - refeição" + um item por linha e usa o
// MESMO leitor de regras do documento. Sai como rascunho para a Conferência; nada é estimado (sem quantidade = pede conferência).
import { extractDiet } from "./diet.ts";
import { foldKeepLength } from "./numbers.ts";
import type { DocReadResult } from "./types.ts";

const NAMES: Array<[string, string]> = [
  ["cafe da manha", "Café da manhã"], ["desjejum", "Café da manhã"], ["lanche da manha", "Lanche da manhã"], ["colacao", "Colação"],
  ["almoco", "Almoço"], ["lanche da tarde", "Lanche da tarde"], ["lanche da noite", "Lanche da noite"], ["pre[- ]?treino", "Pré-treino"],
  ["pos[- ]?treino", "Pós-treino"], ["lanche", "Lanche"], ["jantar", "Jantar"], ["janta", "Jantar"], ["ceia", "Ceia"], ["cafe(?= *(?:[:\\-–]|as \\d|\\d{1,2} ?h))", "Café da manhã"],
];
// o nome da refeição vale no começo do texto, da linha ou da frase, com ou sem "no"/"na" e horário antes
const MEAL = new RegExp(String.raw`(^|[\n.;]\s*)(?:(?:no|na)\s+)?(?:(\d{1,2})\s*[:h]\s*(\d{2})?\s*[-–—]?\s*)?(${NAMES.map(([n]) => n).join("|")})\b`, "g");
const AT = /^\s*[,(]?\s*(?:as\s+)?(\d{1,2})\s*(?:[:h]\s*(\d{2})?|horas)\s*\)?/;
const WORDS: Record<string, string> = { um: "1", uma: "1", dois: "2", duas: "2", tres: "3", quatro: "4", meio: "0,5", meia: "0,5" };

const nameOf = (found: string) => NAMES.find(([n]) => new RegExp(`^(?:${n.replace(/\(\?=.*\)$/, "")})$`).test(found))?.[1] ?? found;
const time = (h?: string, m?: string) => (h && Number(h) < 24 ? `${h.padStart(2, "0")}:${m ?? "00"}` : null);

function items(body: string): string[] {
  return body
    .replace(/\s*[-–—(]?\s*\d+(?:[.,]\d+)?\s*k?cal(?:orias)?\b\)?/gi, "") // a conta é da base: caloria escrita não vira alimento
    .split(/\s*(?:\n|;|\+|,(?!\d)|\.(?!\d)|\s+e\s+|\s+mais\s+)\s*/i)
    .map((x) => x.replace(/^[\s:\-–•*]+|[\s:\-–]+$/g, ""))
    .map((x) => x.replace(/^(um|uma|dois|duas|tr[eê]s|quatro|meio|meia)\s+/i, (_m, w: string) => `${WORDS[foldKeepLength(w)]} `))
    .filter((x) => x.length > 1);
}

/** "no almoço 100 g de arroz e um bife. Jantar: sopa" → "Almoço\n100 g de arroz\n1 bife\nJantar\nsopa". */
export function freeTextToPlan(text: string): string {
  const fold = foldKeepLength(text);
  const found = [...fold.matchAll(MEAL)];
  if (found.length === 0) return "";
  return found.map((m, i) => {
    let from = (m.index ?? 0) + m[0].length;
    const to = found[i + 1]?.index ?? text.length;
    const after = AT.exec(fold.slice(from, to));
    if (after) from += after[0].length;
    const at = time(m[2], m[3]) ?? time(after?.[1], after?.[2]);
    return [`${at ? `${at} - ` : ""}${nameOf(m[4])}`, ...items(text.slice(from, to))].join("\n");
  }).join("\n");
}

export const NOTICE_TEXT_NO_MEAL = "Não encontrei refeições. Escreva o nome de cada uma (café da manhã, almoço, jantar...) antes dos alimentos.";

export function readDietText(text: string): DocReadResult {
  const r = extractDiet([freeTextToPlan(text)]);
  if (r.fields.length === 0) return { kind: "dieta", mode: "demo", groups: [], fields: [], notice: NOTICE_TEXT_NO_MEAL, warnings: [], unrecognized: [], legible: false };
  return { kind: "dieta", mode: "demo", groups: r.groups, fields: r.fields, notice: null, warnings: [], unrecognized: r.unrecognized, legible: true };
}
