// Texto de cada módulo tirado da ficha (#3428 C15): só o que está registrado; módulo sem dado fica vazio.
import { formatNumber } from "../format";
import { isoDateBRText } from "../patientReminders";
import { energyLabel, mealKcal, planEnergy } from "../planEnergy";
import type { SupplementInput } from "../returnReport";
import { blockSummary, kindOf, weeklyText, BLOCK_KIND_LABEL, type WeekBlock } from "../trainingBlocks";
import { norm } from "./rules";
import type { ModuleKey, PlanContent, PlanSource } from "./types";

const num = (n: number, d = 1): string => formatNumber(Math.round(n * 10 ** d) / 10 ** d, d);
const clean = (s: string | null | undefined): string => (s ?? "").replace(/\s+/g, " ").trim();
const br = (iso: string | null): string => (iso ? isoDateBRText(iso.slice(0, 10)) : "");

/** Em uso hoje (dentro da vigência). */
export const inUse = (x: { startsOn: string | null; endsOn: string | null }, todayIso: string): boolean =>
  (!x.startsOn || x.startsOn <= todayIso) && (!x.endsOn || x.endsOn >= todayIso);

export function supplementText(x: Pick<SupplementInput, "name" | "dose" | "timeLabel" | "notes">): string {
  const how = [clean(x.dose), clean(x.timeLabel)].filter(Boolean).join(" · ");
  return `${clean(x.name)}${how ? `: ${how}` : ""}${clean(x.notes) ? ` (${clean(x.notes)})` : ""}`;
}

function composition(s: PlanSource): string[] {
  const out = [...s.body];
  const last = s.weights[s.weights.length - 1];
  const weighed = last && last.kg > 0 ? last : null;
  const kg = weighed ? weighed.kg : s.weightKg;
  if (kg && kg > 0) out.push(`Peso atual: ${num(kg)} kg (${weighed ? `pesagem de ${br(weighed.at)}` : "sem data de pesagem"})`);
  if (kg && kg > 0 && s.heightCm && s.heightCm > 0) out.push(`IMC: ${num(kg / (s.heightCm / 100) ** 2)} kg/m² (altura ${num(s.heightCm / 100, 2)} m)`);
  if (s.targetKg && s.targetKg > 0) out.push(`Meta de peso: ${num(s.targetKg)} kg`);
  if (s.weights.length >= 2) {
    const a = s.weights[0]!, b = s.weights[s.weights.length - 1]!;
    const d = Math.round((b.kg - a.kg) * 10) / 10;
    const delta = d < 0 ? `perda de ${num(-d)} kg` : d > 0 ? `ganho de ${num(d)} kg` : "sem variação";
    out.push(`Peso no período: ${num(a.kg)} kg em ${br(a.at)} e ${num(b.kg)} kg em ${br(b.at)} (${delta})`);
  }
  return out;
}

const EXAM_STATUS: Record<string, string> = { received: "resultado já entregue", pending: "ainda pendente" };

/** O mesmo exame pedido duas vezes e ainda pendente aparece uma vez, com o pedido mais novo. */
function openOnce(list: PlanSource["exams"]): PlanSource["exams"] {
  const newest = new Map<string, string>();
  for (const e of list) if (e.status === "pending") {
    const k = norm(clean(e.name));
    if ((e.orderDate ?? "") >= (newest.get(k) ?? "")) newest.set(k, e.orderDate ?? "");
  }
  const seen = new Set<string>();
  return list.filter((e) => {
    if (e.status !== "pending") return true;
    const k = norm(clean(e.name));
    if (seen.has(k) || (e.orderDate ?? "") !== newest.get(k)) return false;
    seen.add(k);
    return true;
  });
}

function exams(s: PlanSource): string[] {
  const out: string[] = [];
  for (const d of s.examDocs) {
    out.push(`${clean(d.title) || "Exame"}${d.date ? `, ${br(d.date)}` : ""}`);
    for (const r of s.readings) if (r.docId === d.id) out.push(...r.lines.map((l) => `Leitura: ${clean(l)}`));
  }
  for (const e of openOnce(s.exams)) if (EXAM_STATUS[e.status]) out.push(`${clean(e.name)}: ${EXAM_STATUS[e.status]}${e.orderDate ? ` (pedido de ${br(e.orderDate)})` : ""}`);
  out.push(...(s.facts.Achados ?? []).map(clean));
  return out;
}

export function mealLines(s: Pick<PlanSource, "nutrition">): string[] {
  if (!s.nutrition) return [];
  const energy = planEnergy(s.nutrition.meals);
  return [
    `Plano em uso: ${clean(s.nutrition.title)}.${energy.total != null ? ` Total: ${energyLabel(energy)}.` : ""}`,
    ...s.nutrition.meals.map((m) => {
      const head = [clean(m.name) || "Refeição", clean(m.time)].filter(Boolean).join(" · ");
      const body = m.items.map(clean).filter(Boolean).join(", ");
      const kcal = mealKcal(m);
      return `${head}${body ? `: ${body}` : ""}${kcal ? ` (${num(kcal, 0)} kcal${m.calories == null ? ", parcial" : ""})` : ""}`;
    }),
  ];
}

const blockLine = (b: WeekBlock): string => {
  const sum = blockSummary(b);
  return `${BLOCK_KIND_LABEL[kindOf(b)]}: ${clean(b.name)}${sum ? `, ${sum}` : ""}${b.times_per_week ? ` · ${weeklyText(b.times_per_week)}` : ""}`;
};

export const dayLine = (d: NonNullable<PlanSource["workout"]>["days"][number]): string =>
  `${d.letter ? `Treino ${d.letter}` : "Treino"}: ${clean(d.name)}${d.exercises ? ` · ${d.exercises} ${d.exercises === 1 ? "exercício" : "exercícios"}` : ""}`;

function training(s: PlanSource): string[] {
  if (!s.workout) return [];
  return [
    `Plano em uso: ${clean(s.workout.title)}.`,
    ...s.workout.days.map(dayLine),
    ...s.workout.weekBlocks.filter((b) => kindOf(b) !== "cardio").map(blockLine),
  ];
}

const cardio = (s: PlanSource): string[] => (s.workout?.weekBlocks ?? []).filter((b) => kindOf(b) === "cardio").map(blockLine);

function diagnoses(s: PlanSource, visibleDx: readonly string[]): string[] {
  return [
    ...s.diagnoses.filter((d) => visibleDx.includes(d.id)).map((d) => `Diagnóstico: ${clean(d.text)}${d.cid ? ` (CID ${d.cid})` : ""}`),
    // dita como hipótese para não parecer decisão (D280)
    ...(s.visibleHypotheses ?? []).map((h) => (/^hip[oó]tese/i.test(h.trim()) ? clean(h) : `Hipótese em avaliação: ${clean(h)}`)),
  ];
}

function timeline(s: PlanSource): string[] {
  return [
    ...[...s.applications].sort((a, b) => a.on.localeCompare(b.on)).slice(0, 8).map((a) => `${br(a.on)}: aplicação de ${clean(a.name)}${a.dose ? `, ${a.dose}` : ""}`),
    ...s.pendingExams.map(clean).filter((n, i, all) => all.findIndex((x) => norm(x) === norm(n)) === i).map((n) => `Pendente: fazer ${n}`),
    ...(s.body.length === 0 ? ["Pendente: nova avaliação corporal"] : []),
  ];
}

const HOUR = /\b([01]?\d|2[0-3])[:h]([0-5]\d)/;
const sortKey = (t: string): string => {
  const m = HOUR.exec(t);
  return m ? `${m[1]!.padStart(2, "0")}:${m[2]}` : "99";
};

/** A linha do dia sai dos módulos ligados. */
function routine(s: PlanSource, on: (k: ModuleKey) => boolean): string[] {
  const rows: Array<[time: string, text: string]> = [];
  if (on("alimentacao")) for (const m of s.nutrition?.meals ?? []) rows.push([clean(m.time), clean(m.name) || "Refeição"]);
  for (const p of s.prescriptions) if (on(p.kind === "medication" ? "medicamentos" : "suplementos")) rows.push([clean(p.time), p.time ? p.text.replace(` · ${p.time}`, "") : p.text]);
  const out = rows.sort((a, b) => sortKey(a[0]).localeCompare(sortKey(b[0]))).map(([time, text]) => `${time || "Ao longo do dia"} · ${text}`);
  if (on("treino") && s.workout?.days.length) out.push(`Treino do dia · ${clean(s.workout.title)}`);
  if (on("cardio")) out.push(...cardio(s).map((l) => `Na semana · ${l}`));
  return out;
}

export function sourceLines(s: PlanSource, content: Pick<PlanContent, "visibleDx">, on: (k: ModuleKey) => boolean): Record<ModuleKey, string[]> {
  return {
    capa: clean(s.goal) ? [`Objetivo: ${clean(s.goal)}`] : [],
    prioridades: Array.from(new Set([...(s.closingConducts ?? []), ...(s.facts["Plano e condutas"] ?? [])].map(clean))),
    diagnosticos: diagnoses(s, content.visibleDx),
    exames: exams(s),
    composicao: composition(s),
    alimentacao: mealLines(s),
    treino: training(s),
    cardio: cardio(s),
    suplementos: s.prescriptions.filter((p) => p.kind === "supplement").map((p) => p.text),
    manipulados: [],
    medicamentos: s.prescriptions.filter((p) => p.kind === "medication").map((p) => p.text),
    pele: [],
    cronograma: timeline(s),
    rotina: routine(s, on),
  };
}
