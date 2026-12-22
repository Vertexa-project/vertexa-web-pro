// Pedido de exames (#2660 E3): monta os FATOS do atendimento (impressão clínica, hipóteses, queixa, peso e medidas). Puro e determinístico.
import type { ExamContext, ExamFact } from "./types.ts";

type FieldMap = Record<string, { value?: unknown } | string | null | undefined>;
interface SectionLike { id?: unknown; fields?: Array<{ id?: unknown; label?: unknown }> }
export interface EncounterFields { date: string | null; sections: SectionLike[]; fields: FieldMap }
export interface PatientBasics {
  goal: string | null;
  currentWeight: number | null;
  heightCm: number | null;
  birthDate?: string | null;
  /** Última pesagem VALIDADA (regra do guia; ver weight.ts). Quando existe, é o peso do pedido: vale mais que o do atendimento e o da ficha. */
  validatedWeight?: { kg: number; date: string } | null;
}

export const oneLine = (s: unknown): string => String(s ?? "").replace(/\s+/g, " ").trim();
const EMPTY = /^(n[aã]o informado|sem informa[cç][aã]o|nada a registrar|n\/a|-|—)\.?$/i;
const usable = (v: unknown): string | null => { const t = oneLine(v); return t && !EMPTY.test(t) ? t : null; };

export function clip(s: string, max: number): string {
  const one = oneLine(s);
  if (one.length <= max) return one;
  const cut = one.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  return `${(stop > max * 0.4 ? cut.slice(0, stop + 1) : cut.replace(/\s+\S*$/, "")).trim()}…`;
}

/** "2026-11-24T13:00:00Z" → "24/11/2026" (America/Sao_Paulo). */
export function dateBR(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
}

const decimalBR = (v: string): string => (/^-?\d+\.\d+$/.test(v) ? v.replace(".", ",") : v);
const num = (n: number): string => String(Math.round(n * 10) / 10).replace(".", ",");

const valueOf = (fields: FieldMap, key: string): string | null => {
  const f = fields[key];
  return usable(typeof f === "string" ? f : f?.value);
};

/** Tira pontuação final ("78,4 kg." → "78,4 kg") para o fato entrar no meio da frase sem ". kg" nem ".;". */
export const noTrailingPunct = (t: string): string => t.replace(/[\s.;,:]+$/u, "");

/** Campos do prontuário que viram fato, na ordem em que aparecem na justificativa. Procura por seção + campo (modelos padrão da Vertexa). */
const WANTED: Array<{ id: string; label: string; keys: string[]; max: number; unit?: string }> = [
  { id: "queixa", label: "Queixa principal", keys: ["historia.queixa_principal", "queixa_principal.queixa_principal"], max: 300 },
  { id: "objetivo", label: "Objetivo", keys: ["historia.objetivo_principal", "identificacao.objetivo", "objetivo.objetivo_principal"], max: 300 },
  { id: "peso", label: "Peso", keys: ["exame_fisico.peso"], max: 20, unit: "kg" },
  { id: "imc", label: "IMC", keys: ["exame_fisico.imc"], max: 20 },
  { id: "pa", label: "Pressão arterial", keys: ["exame_fisico.pressao_arterial"], max: 30 },
  { id: "fc", label: "Frequência cardíaca", keys: ["exame_fisico.frequencia_cardiaca"], max: 20, unit: "bpm" },
];

/** Procura o campo também só pelo id (modelo pessoal da clínica pode ter outra seção). */
function findValue(enc: EncounterFields, keys: string[]): string | null {
  for (const k of keys) { const v = valueOf(enc.fields, k); if (v) return v; }
  const ids = new Set(keys.map((k) => k.split(".")[1]));
  for (const s of enc.sections) {
    for (const f of s.fields ?? []) {
      if (!ids.has(String(f.id))) continue;
      const v = valueOf(enc.fields, `${String(s.id)}.${String(f.id)}`);
      if (v) return v;
    }
  }
  return null;
}

/** Idade em anos completos no dia de hoje (Brasília). */
function ageOn(birth: string | null | undefined, now: Date): number | null {
  const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(birth ?? "");
  if (!b) return null;
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now).split("-").map(Number) as [number, number, number];
  const age = y - Number(b[1]) - (m < Number(b[2]) || (m === Number(b[2]) && d < Number(b[3])) ? 1 : 0);
  return age >= 0 && age < 130 ? age : null;
}

/** O que falta para uma justificativa completa (#3428 C09). Só avisa: nada é preenchido no lugar. */
export function missingData(ctx: ExamContext, hasDiagnosis: boolean): string[] {
  const has = (ids: string[], words: RegExp) => (ctx.custom !== undefined ? words.test(ctx.custom) : ctx.facts.some((f) => ids.includes(f.id)));
  return [
    has(["peso"], /peso|\bkg\b/i) ? null : "peso",
    has(["idade"], /idade|\banos\b/i) ? null : "idade",
    has(["hipoteses", "queixa"], /impress|hip[oó]tese|diagn|queixa/i) || (ctx.custom === undefined && hasDiagnosis) ? null : "impressão clínica",
  ].filter((x): x is string => x !== null);
}

export function examContext(enc: EncounterFields | null, patient: PatientBasics | null, visibleHypotheses: string[] = [], now = new Date()): ExamContext {
  const facts: ExamFact[] = [];
  // O pedido vai para a mão do paciente: hipótese do prontuário não entra, só a marcada "visível ao paciente" (Quadro #3428).
  const visible = visibleHypotheses.map(oneLine).filter(Boolean).join("; ");
  if (visible) facts.push({ id: "hipoteses", label: "Hipóteses diagnósticas", text: noTrailingPunct(clip(visible, 600)) });
  if (enc) {
    for (const w of WANTED) {
      const raw = findValue(enc, w.keys);
      if (!raw) continue;
      const base = noTrailingPunct(clip(decimalBR(raw), w.max));
      facts.push({ id: w.id, label: w.label, text: w.unit && !new RegExp(`${w.unit}\\s*$`, "i").test(base) ? `${base} ${w.unit}` : base });
    }
  }
  // Peso do pedido = a última pesagem validada (pesagem fora da curva ou de um atendimento antigo não entra nem se repete na justificativa).
  if (patient?.validatedWeight && patient.validatedWeight.kg > 0) {
    const old = facts.findIndex((f) => f.id === "peso");
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(patient.validatedWeight.date);
    const when = m ? `${m[3]}/${m[2]}/${m[1]}` : null; // dia civil já em Brasília: não passa por fuso
    const fact: ExamFact = { id: "peso", label: "Peso (última pesagem validada)", text: `${num(patient.validatedWeight.kg)} kg${when ? ` em ${when}` : ""}` };
    if (old >= 0) facts[old] = fact;
    else {
      const imc = facts.findIndex((f) => f.id === "imc");
      facts.splice(imc >= 0 ? imc : facts.length, 0, fact);
    }
  }
  // Sem peso validado nem no atendimento: usa o peso e o objetivo da ficha do paciente.
  if (patient) {
    if (!facts.some((f) => f.id === "peso") && patient.currentWeight != null && patient.currentWeight > 0) facts.push({ id: "peso", label: "Peso (ficha)", text: `${num(patient.currentWeight)} kg` });
    if (!facts.some((f) => f.id === "objetivo") && usable(patient.goal)) facts.push({ id: "objetivo", label: "Objetivo (ficha)", text: noTrailingPunct(clip(oneLine(patient.goal), 300)) });
  }
  const age = ageOn(patient?.birthDate, now);
  if (age != null) facts.push({ id: "idade", label: "Idade", text: `${age} anos` });
  return { encounterDate: enc?.date ? dateBR(enc.date) : null, facts };
}
