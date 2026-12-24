// Regras puras do desenho do plano (#3428 C15): momento do dia, semanas até o retorno, títulos e leitura das linhas.
// O PDF só escreve o que está nas linhas aprovadas; aqui elas são apenas arrumadas.
import { addDaysIso } from "../careSchedule";
import { isoDateBRText } from "../patientReminders";
import { dayLine } from "./sourceLines";
import { norm } from "./rules";
import type { Moment, PlanSource, Prescription, PrintedSection, RoutineKind } from "./types";

// ───────────────────────── momento do dia
/** Colunas em que o item entra, só pelo que o cadastro diz. Lista vazia = sem horário definido. */
export function momentsOf(when: string | null | undefined, time: string | null | undefined): Moment[] {
  const l = norm(when ?? "");
  if (/\b(longe|fora|sem)\b/.test(l)) return [];
  const out: Moment[] = [];
  if (/\b(manha|jejum|acordar)\b/.test(l)) out.push("manha");
  if (/\bpre treino\b|\bantes (do |de )?trein/.test(l)) out.push("pretreino");
  if (/\b(almoco|jantar|lanche|refeicao|refeicoes)\b/.test(l)) out.push("refeicoes");
  if (/\bnoite\b|\bdormir\b|\bao deitar\b/.test(l)) out.push("noite");
  if (/\bpos treino\b|\b(depois|apos) (do |de |o )?trein/.test(l)) out.push("outro");
  if (out.length) return out;
  const m = /^([01]?\d|2[0-3])[:h]([0-5]\d)/.exec((time ?? "").trim());
  if (!m) return [];
  const h = Number(m[1]);
  return h >= 4 && h < 11 ? ["manha"] : h >= 19 ? ["noite"] : ["outro"];
}

// ───────────────────────── marcações do que vai ao PDF
export function marksOf(s: PlanSource, key: PrintedSection["key"], lines: readonly string[]): Pick<PrintedSection, "focus" | "since" | "moments" | "kinds"> {
  if (key === "treino" && s.logged && s.workout) {
    const done = new Set(s.logged.workoutIds);
    const missing = new Set(s.workout.days.filter((d) => d.id && !done.has(d.id)).map(dayLine));
    return { focus: lines.flatMap((l, i) => (missing.has(l) ? [i] : [])), since: s.logged.since };
  }
  if (key === "suplementos" || key === "medicamentos") {
    return { moments: lines.map((l) => { const p = s.prescriptions.find((x) => x.text === l); return p ? momentsOf(p.when, p.time) : []; }) };
  }
  if (key === "rotina") return { kinds: lines.map((l) => routineKind(l, s.prescriptions)) };
  return {};
}

function routineKind(line: string, prescriptions: readonly Prescription[]): RoutineKind {
  if (/^(Treino do dia|Na semana) · /.test(line)) return "treino";
  const text = line.slice(line.indexOf(" · ") + 3);
  return prescriptions.some((p) => text === p.text || (p.time != null && text === p.text.replace(` · ${p.time}`, ""))) ? "medicamento" : "habito";
}

// ───────────────────────── leitura das linhas
export interface Highlight { key: "peso" | "gordura" | "musculo" | "visceral"; label: string; value: string | null; detail: string | null }
const HIGHLIGHTS: Array<[Highlight["key"], string, RegExp]> = [
  ["peso", "Peso", /^Peso atual: (.+?) \((.+)\)$/],
  ["gordura", "Gordura corporal", /^Gordura corporal: (.+?)(?: \((.+)\))?$/],
  ["musculo", "Músculo esquelético", /^Massa muscular: (.+?)(?: \((.+)\))?$/],
  ["visceral", "Gordura visceral", /^Gordura visceral: (.+?)(?: \((.+)\))?$/],
];

/** Os quatro números da primeira página e o que sobra da composição. */
export function highlights(lines: readonly string[]): { numbers: Highlight[]; rest: string[] } {
  const used = new Set<string>();
  const imc = lines.find((l) => /^IMC: /.test(l));
  const numbers = HIGHLIGHTS.map(([key, label, re]): Highlight => {
    const line = lines.find((l) => re.test(l));
    if (!line) return { key, label, value: null, detail: null };
    used.add(line);
    const m = re.exec(line)!;
    let value = m[1]!;
    if (key === "visceral" && /^\d+(,\d+)?$/.test(value)) value = `nível ${value}`;
    const when = m[2]?.replace(/^avaliação de/, "bio de") ?? "sem data";
    if (key === "peso" && imc) used.add(imc);
    const extra = key === "peso" && imc ? imc.replace("IMC: ", "IMC ").replace(" (", " · ").replace(/\)$/, "") : null;
    return { key, label, value, detail: [extra, when].filter(Boolean).join(" · ") };
  });
  return { numbers, rest: lines.filter((l) => !used.has(l)) };
}

export interface WorkoutCard { letter: string; group: string; count: string | null; line: number }
export function workoutCards(lines: readonly string[]): { cards: WorkoutCard[]; plan: string | null; others: string[] } {
  const cards: WorkoutCard[] = [];
  const others: string[] = [];
  let plan: string | null = null;
  lines.forEach((l, i) => {
    const m = /^Treino(?: ([^:]{1,6}))?: (.+?)(?: · (\d+ exercícios?))?$/.exec(l);
    if (m) cards.push({ letter: m[1] ?? "", group: m[2]!, count: m[3] ?? null, line: i });
    else if (l.startsWith("Plano em uso: ")) plan = l;
    else others.push(l);
  });
  return { cards, plan, others };
}

export interface Meal { name: string; time: string | null; content: string; kcal: string | null }
export function meals(lines: readonly string[]): { plan: string | null; total: string | null; meals: Meal[] } {
  const head = lines[0]?.startsWith("Plano em uso: ") ? lines[0] : null;
  const [plan, total] = head ? head.split(" Total: ") : [null, undefined];
  return {
    plan: plan ?? null,
    total: total?.replace(/\.$/, "") ?? null,
    meals: lines.slice(head ? 1 : 0).map((l) => {
      const k = / \(([\d.,]+ kcal(?:, parcial)?)\)$/.exec(l);
      const text = k ? l.slice(0, k.index) : l;
      const at = text.indexOf(": ");
      const [name, ...time] = (at < 0 ? text : text.slice(0, at)).split(" · ");
      return { name: name!, time: time.join(" · ") || null, content: at < 0 ? "" : text.slice(at + 2), kcal: k?.[1] ?? null };
    }),
  };
}

// ───────────────────────── semana a semana
export interface Task { iso: string; text: string }
export interface WeekSlot { label: string; from: string; to: string; tasks: Task[]; isReturn: boolean }

const DAY = 86_400_000;
export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);

/** "dd/mm/aaaa: texto" vira tarefa com data; o resto é pendência sem data. */
export function splitTasks(lines: readonly string[]): { dated: Task[]; undated: string[] } {
  const dated: Task[] = [];
  const undated: string[] = [];
  for (const l of lines) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4}): (.+)$/.exec(l);
    if (m) dated.push({ iso: `${m[3]}-${m[2]}-${m[1]}`, text: m[4]! });
    else undated.push(l);
  }
  return { dated, undated };
}

/** Até três blocos de semana e o do retorno, dentro do intervalo real. Sem retorno, três semanas. */
export function planWeeks(today: string, returnIso: string | null, tasks: readonly Task[]): { slots: WeekSlot[]; later: Task[] } {
  const slots: WeekSlot[] = [];
  const add = (label: string, a: number, b: number, isReturn = false) =>
    slots.push({ label, from: addDaysIso(today, a), to: addDaysIso(today, b), tasks: [], isReturn });
  if (returnIso && returnIso > today) {
    const days = daysBetween(today, returnIso);
    const weeks = Math.ceil(days / 7);
    const before = Math.min(3, Math.max(1, weeks - 1));
    const lastStart = Math.max(before * 7, (weeks - 1) * 7);
    for (let i = 0; i < before; i++) {
      // num intervalo longo, o terceiro bloco junta as semanas do meio
      const end = i === before - 1 ? Math.min(days, lastStart) - 1 : i * 7 + 6;
      const last = Math.floor(end / 7) + 1;
      add(last > i + 1 ? `Semanas ${i + 1} a ${last}` : `Semana ${i + 1}`, i * 7, end);
    }
    add("Retorno", Math.min(days, lastStart), days, true);
  } else {
    for (let i = 0; i < 3; i++) add(`Semana ${i + 1}`, i * 7, i * 7 + 6);
  }
  const later: Task[] = [];
  for (const t of [...tasks].sort((a, b) => a.iso.localeCompare(b.iso))) {
    const slot = slots.find((s) => t.iso <= s.to);
    if (slot) slot.tasks.push(t);
    else later.push(t);
  }
  return { slots, later };
}

// ───────────────────────── títulos: a conclusão tirada do dado
const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const list = (xs: readonly string[]): string => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`);

export function startTitle(weight: string | null, priorities: number): string {
  const p = priorities ? count(priorities, "prioridade", "prioridades") : null;
  if (weight) return p ? `Partimos de ${weight}, com ${p} até o retorno` : `Partimos de ${weight}; prioridades não registradas`;
  return p ? `${p} até o retorno` : "Ponto de partida ainda não registrado";
}

export function workoutTitle(cards: readonly WorkoutCard[], focus: readonly number[] | undefined, since: string | undefined): string {
  if (!cards.length) return "Treino de musculação não registrado";
  if (!focus || !since) return `Sua divisão tem ${count(cards.length, "treino", "treinos")}`;
  const missing = cards.filter((c) => focus.includes(c.line));
  const from = `desde ${isoDateBRText(since).slice(0, 5)}`;
  if (!missing.length) return cards.length === 1 ? `O treino tem registro ${from}` : `Os ${cards.length} treinos têm registro ${from}`;
  if (missing.length === cards.length) return `Nenhum treino tem registro ${from}`;
  const letters = missing.map((c) => c.letter || c.group);
  return missing.length === 1 ? `O treino ${letters[0]} não tem registro ${from}` : `Os treinos ${list(letters)} não têm registro ${from}`;
}

export function foodTitle(items: readonly Meal[], total: string | null): string {
  if (!items.length) return "Plano alimentar não registrado";
  const n = count(items.length, "refeição", "refeições");
  if (total && /^[\d.,]+ kcal\/dia$/.test(total)) return `${n}, ${total.replace("/dia", " por dia")}`;
  return `${n} no plano, com calorias incompletas`;
}

export function prescriptionTitle(total: number, undated: number): string {
  if (!total) return "Nenhuma prescrição registrada";
  const n = count(total, "item prescrito", "itens prescritos");
  return undated ? `${n}, ${undated} sem horário definido` : `${n}, organizados por momento do dia`;
}

export const returnTitle = (returnBR: string | null, when: string | null): string =>
  returnBR ? `Retorno em ${returnBR}${when ? `, ${when.toLowerCase()}` : ""}` : "Retorno ainda sem data";

export function dayTitle(timed: number): string {
  return timed ? `Seu dia tem ${count(timed, "horário marcado", "horários marcados")}` : "Seu dia ainda sem horários marcados";
}

export function examsTitle(lines: readonly string[]): string {
  const pending = lines.filter((l) => /: ainda pendente/.test(l)).length;
  return pending ? `${count(pending, "exame ainda pendente", "exames ainda pendentes")}` : "O que há registrado dos seus exames";
}
