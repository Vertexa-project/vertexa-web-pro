// Travas do plano (#3428 C15), puras: hipótese oculta e dose sem prescrição. A de hipótese é repetida no banco
// (private.care_plan_norm na migração 20261224180000): mudou aqui, muda lá.
import type { ModuleKey, Prescription } from "./types";

/** Minúsculas, sem acento, só letras e números separados por um espaço. */
export const norm = (t: string): string =>
  t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Frases de cada hipótese oculta (o prontuário guarda parágrafos; qualquer frase dele conta). */
export const hiddenPhrases = (hidden: readonly string[]): string[] =>
  Array.from(new Set(hidden.flatMap((h) => h.split(/[\n;]|\.\s/)).map((p) => norm(p).replace(/^hipotese (diagnostica )?/, "")).filter((p) => p.length >= 3)));

export const mentionsHidden = (line: string, phrases: readonly string[]): boolean => {
  const l = ` ${norm(line)} `;
  return phrases.some((p) => l.includes(` ${p} `));
};

// ───────────────────────── doses
const NUMBER_WORD: Record<string, string> = { meio: "0.5", meia: "0.5", um: "1", uma: "1", dois: "2", duas: "2", tres: "3", quatro: "4", cinco: "5", seis: "6", dez: "10" };
const STRONG = "mg/ml|mcg/ml|mg|mcg|ui|iu|gotas?|comprimidos?|comp|cps|capsulas?|caps|ampolas?|sache(?:s)?|scoops?|puffs?|jatos?|borrifadas?|adesivos?";
const WEAK = "g|ml|doses?|unidades?|colher(?:es)?|medidas?";
const UNIT_ALIAS: Record<string, string> = { iu: "ui", comp: "comprimido", cps: "capsula", caps: "capsula", colheres: "colher" };

const plain = (t: string): string =>
  t.replace(/[µμu](?=g(?![a-zA-Z]))/g, "mc").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/\b([1-9]\d{0,2})\.(\d{3})(?!\d)/g, "$1$2") // milhar: "2.000 UI"
    .replace(/(\d),(\d)/g, "$1.$2")
    .replace(/\b(meio|meia|um|uma|dois|duas|tres|quatro|cinco|seis|dez)\b/g, (w) => NUMBER_WORD[w]!);

const unitName = (u: string): string => UNIT_ALIAS[u] ?? (u.includes("/") || u === "ml" || u === "g" ? u : u.replace(/s$/, ""));

export interface DoseToken { key: string; strong: boolean }

export function doseTokens(text: string): DoseToken[] {
  const re = new RegExp(`(?<![a-z0-9.])(\\d+(?:\\.\\d+)?)\\s*(?:(${STRONG})|(${WEAK}))(?![a-z0-9])`, "g");
  return Array.from(plain(text).matchAll(re), (m) => ({ key: `${Number(m[1])}${unitName((m[2] ?? m[3])!)}`, strong: Boolean(m[2]) }));
}

const numbers = (t: string): string[] => (plain(t).match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n)));

/** Prescrições citadas na linha: pelo nome inteiro ou pela primeira palavra (4 letras ou mais). */
function mentioned(line: string, prescriptions: readonly Prescription[]): Prescription[] {
  const l = ` ${norm(line)} `;
  return prescriptions.filter((p) => {
    const name = norm(p.name);
    const first = name.split(" ")[0] ?? "";
    return name !== "" && (l.includes(` ${name} `) || (first.length >= 4 && l.includes(` ${first} `)));
  });
}

/** Módulos de remédio: ali qualquer número escrito à mão precisa estar na prescrição citada. */
const DOSE_MODULES: readonly ModuleKey[] = ["suplementos", "medicamentos", "manipulados"];
/** Aqui grama e ml são comida, bebida ou valor de laudo, não dose. */
const FOOD_OR_LAB: readonly ModuleKey[] = ["alimentacao", "exames", "composicao"];

/** A linha traz dose que não está na prescrição registrada? */
export function unprescribedDose(line: string, module: ModuleKey, prescriptions: readonly Prescription[], typed: boolean): boolean {
  const inDose = DOSE_MODULES.includes(module);
  // resultado de laudo ("120 mg/dL") não é dose
  const text = module === "exames" ? line.replace(/\d+(?:[.,]\d+)?\s*[a-zµμ]+\s*\/\s*d?m?l\b/gi, " ") : line;
  const tokens = doseTokens(text).filter((t) => t.strong || !FOOD_OR_LAB.includes(module));
  const items = mentioned(line, prescriptions);
  const allowed = new Set(items.flatMap((p) => doseTokens(p.text).map((t) => t.key)));
  if (tokens.some((t) => !allowed.has(t.key))) return true;
  if (!inDose || !typed) return false;
  const known = new Set(items.flatMap((p) => numbers(p.text)));
  return numbers(line).some((n) => !known.has(n));
}

/** Marca curta do texto de origem (djb2). */
export function mark(lines: readonly string[]): string {
  let h = 5381;
  for (const c of lines.join("\n")) h = ((h * 33) ^ c.codePointAt(0)!) >>> 0;
  return h.toString(36);
}
