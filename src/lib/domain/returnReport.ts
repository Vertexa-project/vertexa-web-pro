// Relatório de retorno / plano para o paciente (Quadro #2660 · E5) — regras PURAS: montagem do rascunho a partir do que já está registrado
// (sem inventar), datas dos marcos "daqui a X semanas" e validação antes de emitir. Molde: "Plano Clínico Guiado" (ponto de partida,
// exames, condutas, treino, alimentação, suplementação, próximos passos). Sem OpenAI o texto sai todo por regras (modo demonstração).
import { energyLabel, mealKcal, planEnergy } from "./planEnergy";
import type { CareKind } from "./careSchedule";
import { addDaysIso } from "./careSchedule";
import { formatNumber } from "./format";
import { isoDateBRText } from "./patientReminders";
import { blockSummary, kindOf, weeklyText, BLOCK_KIND_LABEL, type WeekBlock } from "./trainingBlocks";

export type SectionKey = "partida" | "exames" | "condutas" | "treino" | "alimentacao" | "suplementos" | "proximos";

export interface ReportSection {
  key: SectionKey;
  title: string;
  /** Uma linha de apresentação fixa da seção (aparece sob o título no PDF). */
  lead: string;
  /** Texto livre (parágrafos separados por linha em branco). */
  text: string;
  /** Linhas curtas (uma por linha na tela; marcadores no PDF). */
  items: string[];
  /** Fora do PDF quando false. */
  include: boolean;
}

/** `dueOn` = prazo do fechamento da consulta: o marco cai nesse dia (não é salvo no rascunho; o banco lê do atendimento). */
export interface ReportMilestone { kind: CareKind; weeks: number; dueOn?: string }

export interface ReturnReportContent {
  version: 1;
  /** demo = montado por regras a partir do que está registrado. */
  mode: "demo" | "openai";
  /** Período coberto (AAAA-MM-DD); null = desde o início do acompanhamento. */
  periodFrom: string | null;
  sections: ReportSection[];
}

export const SECTION_META: Record<SectionKey, { title: string; lead: string; placeholder: string }> = {
  partida: { title: "Nosso ponto de partida", lead: "Onde você está agora e o que vamos acompanhar.", placeholder: "Objetivo, queixas, o que vamos trabalhar…" },
  exames: { title: "Exames e resultados", lead: "O que foi pedido, o que já chegou e o que os resultados mostram.", placeholder: "O que os exames mostraram, em palavras simples…" },
  condutas: { title: "O que ficou decidido", lead: "As condutas combinadas na consulta.", placeholder: "Condutas, ajustes de medicação, orientações…" },
  treino: { title: "Treino atual", lead: "Seu plano de treino em uso.", placeholder: "Orientações de treino e progressão de cardio…" },
  alimentacao: { title: "Alimentação", lead: "Seu plano alimentar em uso.", placeholder: "Orientações de alimentação…" },
  suplementos: { title: "Suplementação", lead: "O que você deve tomar, em que dose e quando.", placeholder: "Cuidados e observações sobre a suplementação…" },
  proximos: { title: "Seus próximos passos", lead: "O que fazer agora e o que vem pela frente.", placeholder: "O que o paciente deve fazer até o próximo marco…" },
};
export const SECTION_ORDER: SectionKey[] = ["partida", "exames", "condutas", "treino", "alimentacao", "suplementos", "proximos"];

/** Nomes dos marcos — ESPELHO do catálogo do servidor (private.return_report_marco_title): é o que a Recepção e o paciente enxergam. */
export const MARCO_TITLE: Record<CareKind, string> = {
  consult: "Consulta de retorno",
  exams: "Reavaliar exames",
  assessment: "Reavaliação de medidas",
  contact: "Conversa de acompanhamento",
};
export const MARCO_KINDS: CareKind[] = ["consult", "exams", "assessment", "contact"];
export const MAX_MILESTONES = 8;
export const MAX_WEEKS = 52;
export const DEFAULT_MILESTONES: ReportMilestone[] = [{ kind: "consult", weeks: 4 }, { kind: "exams", weeks: 6 }];

/** Data do marco = dia da emissão + semanas×7 (a conta que o servidor faz ao emitir). */
export const milestoneDueIso = (issuedIso: string, weeks: number): string => addDaysIso(issuedIso, Math.round(weeks) * 7);

export const weeksLabel = (w: number): string => (w === 1 ? "Em 1 semana" : `Em ${w} semanas`);

export const daysLabel = (fromIso: string, toIso: string): string => {
  const days = Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
  return days === 0 ? "Hoje" : days === 1 ? "Em 1 dia" : `Em ${days} dias`;
};

/** A primeira "Consulta de retorno" é a do fechamento: parte do prazo dele, se ainda não passou. */
export function applyClosingReturn(ms: ReportMilestone[], dueOn: string | null | undefined, todayIso: string): ReportMilestone[] {
  const at = dueOn && dueOn >= todayIso ? ms.findIndex((m) => m.kind === "consult") : -1;
  return ms.map(({ kind, weeks }, i) => {
    if (i !== at) return { kind, weeks };
    const approx = Math.round((Date.parse(`${dueOn}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / (7 * 86_400_000));
    return { kind, weeks: Math.min(MAX_WEEKS, Math.max(1, approx)), dueOn: dueOn! };
  });
}

export interface MilestoneRow { when: string; date: string; what: string; dueIso: string }
/** Linhas do cronograma do PDF/tela, em ordem de data. */
export function milestoneRows(ms: ReportMilestone[], issuedIso: string): MilestoneRow[] {
  return [...ms]
    .map((m) => ({ m, due: m.dueOn ?? milestoneDueIso(issuedIso, m.weeks) }))
    .sort((a, b) => a.due.localeCompare(b.due) || a.m.kind.localeCompare(b.m.kind))
    .map(({ m, due }) => ({ when: m.dueOn ? daysLabel(issuedIso, m.dueOn) : weeksLabel(m.weeks), date: isoDateBRText(due), what: MARCO_TITLE[m.kind], dueIso: due }));
}

// ───────────────────────── fonte dos dados (o que já está registrado)
export interface ExamItemInput { name: string; status: string; orderDate: string | null }
export interface ExamDocInput { title: string; date: string | null }
export interface SupplementInput { name: string; dose: string | null; timeLabel: string | null; kind: "supplement" | "medication" | null; startsOn: string | null; endsOn: string | null; notes: string | null }
export interface MealInput { name: string | null; time: string | null; items: string[]; calories: number | null; partial_calories?: number | null }
export interface WorkoutDayInput { letter: string | null; name: string; exercises: number }

export interface ReturnReportSource {
  patientName: string;
  goal: string | null;
  weightKg: number | null;
  targetKg: number | null;
  heightCm: number | null;
  /** Mais antigo → mais novo, só dentro do período. */
  weights: Array<{ kg: number; at: string }>;
  exams: ExamItemInput[];
  examDocs: ExamDocInput[];
  /** Fatos do prontuário por tema (mesmo recorte do resumo por IA): Achados, Hipóteses, Plano e condutas, Medicações. */
  facts: Partial<Record<"Achados" | "Hipóteses" | "Plano e condutas" | "Medicações" | "Exames pedidos", string[]>>;
  workout: { title: string; days: WorkoutDayInput[]; weekBlocks: WeekBlock[] } | null;
  nutrition: { title: string; meals: MealInput[] } | null;
  supplements: SupplementInput[];
  periodFrom: string | null;
  /** Só as hipóteses do fechamento marcadas "visível ao paciente" (Quadro #3428). */
  visibleHypotheses?: string[];
  /** Atendimento de demonstração: a anotação simulada não entra; o fechamento preenchido à mão, sim. */
  demoEncounter?: boolean;
  /** Condutas do fechamento estruturado. */
  closingConducts?: string[];
  /** Prazo de retorno do fechamento do atendimento usado. */
  closingReturn?: { encounterId: string; dueOn: string } | null;
  /** Linhas de hipótese do prontuário que rascunhos antigos traziam: saem do rascunho salvo. */
  hiddenHypotheses?: string[];
}

const num = (n: number, d = 1): string => formatNumber(Math.round(n * 10 ** d) / 10 ** d, d);
const clean = (s: string | null | undefined): string => (s ?? "").replace(/\s+/g, " ").trim();
const brDate = (iso: string | null): string => (iso ? isoDateBRText(iso.slice(0, 10)) : "");

function partida(s: ReturnReportSource): Pick<ReportSection, "text" | "items"> {
  const items: string[] = [];
  // Peso atual = a pesagem mais recente da série (fonte única do peso, como as telas e os outros PDFs); o peso do cadastro só sem série.
  const lastKg = s.weights.length ? s.weights[s.weights.length - 1]!.kg : null;
  const nowKg = lastKg != null && lastKg > 0 ? lastKg : s.weightKg;
  if (nowKg && nowKg > 0) items.push(`Peso registrado: ${num(nowKg)} kg`);
  if (s.targetKg && s.targetKg > 0) items.push(`Meta de peso: ${num(s.targetKg)} kg`);
  if (s.heightCm && s.heightCm > 0) items.push(`Altura: ${num(s.heightCm / 100, 2)} m`);
  if (nowKg && s.heightCm && nowKg > 0 && s.heightCm > 0) items.push(`IMC: ${num(nowKg / (s.heightCm / 100) ** 2)} kg/m²`);
  if (s.weights.length >= 2) {
    const a = s.weights[0], b = s.weights[s.weights.length - 1];
    const diff = Math.round((b.kg - a.kg) * 10) / 10;
    const delta = diff < 0 ? `perda de ${num(Math.abs(diff))} kg` : diff > 0 ? `ganho de ${num(diff)} kg` : "sem variação";
    items.push(`Peso no período: ${num(a.kg)} kg em ${brDate(a.at)} e ${num(b.kg)} kg em ${brDate(b.at)} (${delta})`);
  }
  return { text: clean(s.goal) ? `Objetivo: ${clean(s.goal)}` : "", items };
}

const STATUS_WORD: Record<string, string> = { received: "Resultado já entregue", pending: "Ainda pendente" };

function exames(s: ReturnReportSource): Pick<ReportSection, "text" | "items"> {
  const items: string[] = [];
  for (const e of s.exams) {
    const w = STATUS_WORD[e.status];
    if (!w) continue; // dispensado não entra
    items.push(`${clean(e.name)} — ${w.toLowerCase()}${e.orderDate ? ` (pedido de ${brDate(e.orderDate)})` : ""}`);
  }
  for (const d of s.examDocs) items.push(`${clean(d.title) || "Exame"} — arquivo anexado${d.date ? ` em ${brDate(d.date)}` : ""}`);
  return { text: (s.facts.Achados ?? []).join("\n\n"), items };
}

function condutas(s: ReturnReportSource): Pick<ReportSection, "text" | "items"> {
  const items = Array.from(new Set([...(s.closingConducts ?? []), ...(s.facts["Plano e condutas"] ?? []), ...(s.facts.Medicações ?? [])]));
  // Hipótese do prontuário não vai para o paciente; só a marcada como visível (Quadro #3428).
  // Dita como hipótese: sob "condutas combinadas" ela parecia uma decisão (D280).
  return { text: (s.visibleHypotheses ?? []).map((h) => (/^hip[oó]tese/i.test(h.trim()) ? h : `Hipótese em avaliação: ${h.trim()}`)).join("\n\n"), items };
}

function treino(s: ReturnReportSource): Pick<ReportSection, "text" | "items"> {
  if (!s.workout) return { text: "", items: [] };
  const items = s.workout.days.map((d) => `${d.letter ? `Treino ${d.letter}` : "Treino"} — ${clean(d.name)}${d.exercises ? ` · ${d.exercises} ${d.exercises === 1 ? "exercício" : "exercícios"}` : ""}`);
  for (const b of s.workout.weekBlocks) {
    const sum = blockSummary(b);
    items.push(`${BLOCK_KIND_LABEL[kindOf(b)]}: ${clean(b.name)}${sum ? ` — ${sum}` : ""}${b.times_per_week ? ` · ${weeklyText(b.times_per_week)}` : ""}`);
  }
  return { text: `Plano em uso: ${clean(s.workout.title)}.`, items };
}

function alimentacao(s: ReturnReportSource): Pick<ReportSection, "text" | "items"> {
  if (!s.nutrition) return { text: "", items: [] };
  const items = s.nutrition.meals.map((m) => {
    const head = [clean(m.name) || "Refeição", clean(m.time)].filter(Boolean).join(" · ");
    const body = m.items.map(clean).filter(Boolean).join(", ");
    return `${head}${body ? `: ${body}` : ""}${mealKcal(m) ? ` (${num(mealKcal(m) as number, 0)} kcal${m.calories == null ? ", parcial" : ""})` : ""}`;
  });
  // mesma conta e mesmo aviso do painel e do PDF do plano
  const energy = planEnergy(s.nutrition.meals);
  return { text: `Plano em uso: ${clean(s.nutrition.title)}.${energy.total != null ? ` Total: ${energyLabel(energy)}.` : ""}`, items };
}

/** Suplemento em uso hoje (dentro da vigência). Medicação não entra aqui: vai nas condutas, escrita pelo profissional. */
export const supplementInUse = (x: SupplementInput, todayIso: string): boolean =>
  x.kind !== "medication" && (!x.startsOn || x.startsOn <= todayIso) && (!x.endsOn || x.endsOn >= todayIso);

function suplementos(s: ReturnReportSource, todayIso: string): Pick<ReportSection, "text" | "items"> {
  const items = s.supplements.filter((x) => supplementInUse(x, todayIso)).map((x) => {
    const how = [clean(x.dose), clean(x.timeLabel)].filter(Boolean).join(" · ");
    return `${clean(x.name)}${how ? ` — ${how}` : ""}${clean(x.notes) ? ` (${clean(x.notes)})` : ""}`;
  });
  return { text: "", items };
}

/** Rascunho por regras: só o que está registrado; seção sem dado fica vazia para o profissional escrever (nada é inventado). */
export function buildReturnReportDraft(s: ReturnReportSource, todayIso: string): ReturnReportContent {
  const parts: Record<SectionKey, Pick<ReportSection, "text" | "items">> = {
    partida: partida(s), exames: exames(s), condutas: condutas(s), treino: treino(s), alimentacao: alimentacao(s), suplementos: suplementos(s, todayIso),
    proximos: { text: "", items: [] },
  };
  const sections = SECTION_ORDER.map((key): ReportSection => {
    const p = parts[key];
    return { key, title: SECTION_META[key].title, lead: SECTION_META[key].lead, text: p.text, items: p.items, include: key === "proximos" || p.text !== "" || p.items.length > 0 };
  });
  return { version: 1, mode: "demo", periodFrom: s.periodFrom, sections };
}

export const sectionIsEmpty = (x: ReportSection): boolean => clean(x.text) === "" && x.items.every((i) => clean(i) === "");

/** O que impede (ou avisa) antes de emitir. `errors` bloqueiam; `warnings` só avisam. */
export function validateForIssue(c: ReturnReportContent, ms: ReportMilestone[]): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const on = c.sections.filter((x) => x.include);
  const filled = on.filter((x) => !sectionIsEmpty(x));
  if (filled.length === 0 && ms.length === 0) errors.push("O relatório está vazio. Escreva ao menos uma seção ou adicione um marco de acompanhamento.");
  for (const x of on) if (sectionIsEmpty(x) && x.key !== "proximos") warnings.push(`A seção "${x.title}" está vazia: preencha ou desmarque "Incluir no PDF".`);
  if (ms.length > MAX_MILESTONES) errors.push(`No máximo ${MAX_MILESTONES} marcos.`);
  for (const m of ms) if (!Number.isInteger(m.weeks) || m.weeks < 1 || m.weeks > MAX_WEEKS) errors.push(`Semanas do marco "${MARCO_TITLE[m.kind]}": use de 1 a ${MAX_WEEKS}.`);
  return { errors, warnings };
}

export const normalizeMilestones = (ms: ReportMilestone[]): ReportMilestone[] =>
  ms.map((m) => ({ kind: m.kind, weeks: Math.round(m.weeks), ...(m.dueOn ? { dueOn: m.dueOn } : {}) })).sort((a, b) => a.weeks - b.weeks);

export function returnReportTitle(issuedIso: string): string {
  return `Relatório de retorno · ${isoDateBRText(issuedIso)}`;
}
export function returnReportFileName(patientName: string, issuedIso: string): string {
  const slug = patientName.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/(^-|-$)/g, "").toLowerCase() || "paciente";
  return `relatorio-retorno-${slug}-${issuedIso}.pdf`;
}

/** Lê o JSON salvo (pode ter vindo de versão antiga ou editado à mão): só aceita seções conhecidas, sempre na ordem do molde. */
export function normalizeContent(raw: unknown, fallback: ReturnReportContent): ReturnReportContent {
  const r = (raw && typeof raw === "object" ? raw : {}) as { sections?: unknown; periodFrom?: unknown; mode?: unknown };
  const list = Array.isArray(r.sections) ? (r.sections as Array<Partial<ReportSection>>) : [];
  if (list.length === 0) return fallback;
  const byKey = new Map(list.filter((x) => x && typeof x.key === "string").map((x) => [x.key as string, x] as const));
  const sections = SECTION_ORDER.map((key): ReportSection => {
    const x = byKey.get(key);
    const base = fallback.sections.find((f) => f.key === key) as ReportSection;
    if (!x) return { ...base, text: "", items: [], include: false };
    return {
      key, title: SECTION_META[key].title, lead: SECTION_META[key].lead,
      text: typeof x.text === "string" ? x.text : "",
      items: Array.isArray(x.items) ? x.items.filter((i): i is string => typeof i === "string") : [],
      include: x.include !== false,
    };
  });
  return { version: 1, mode: r.mode === "openai" ? "openai" : "demo", periodFrom: typeof r.periodFrom === "string" ? r.periodFrom : fallback.periodFrom, sections };
}

export function normalizeSavedMilestones(raw: unknown): ReportMilestone[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m): m is { kind: CareKind; weeks: number } => !!m && MARCO_KINDS.includes((m as { kind: CareKind }).kind) && Number.isFinite(Number((m as { weeks: unknown }).weeks)))
    .map((m) => ({ kind: m.kind, weeks: Number(m.weeks) }))
    .slice(0, MAX_MILESTONES);
}

/** Tira linhas e espaços sobrando antes de salvar ou gerar o PDF (a tela deixa linhas em branco enquanto a pessoa digita). */
export function tidyContent(c: ReturnReportContent): ReturnReportContent {
  return { ...c, sections: c.sections.map((s) => ({ ...s, text: s.text.replace(/[ \t]+\n/g, "\n").trim(), items: s.items.map((i) => i.replace(/\s+/g, " ").trim()).filter(Boolean) })) };
}

/** Mensagem para quem emite quando o banco recusa. */
export function returnReportErrorMessage(err: unknown): string {
  const m = (err as { message?: string; code?: string } | null) ?? {};
  if (m.code === "42501" || /forbidden/i.test(m.message ?? "")) return "Só quem acompanha o paciente emite o relatório.";
  if (/already issued/i.test(m.message ?? "")) return "Este relatório já foi emitido com outro arquivo. Abra o relatório de novo para começar outro.";
  return "Não foi possível concluir. Tente novamente.";
}

/** Pesagem mais recente de uma série em ordem de data (asc); null sem peso válido. O "Peso atual" do retorno usa a série inteira (D236). */
export function latestWeightKg(series: ReadonlyArray<{ weight: number | string | null }>): number | null {
  for (let i = series.length - 1; i >= 0; i--) {
    const kg = Number(series[i]!.weight);
    if (Number.isFinite(kg) && kg > 0) return kg;
  }
  return null;
}

/** Itens de medida que o sistema escreve sozinho no "Ponto de partida" (peso, IMC, altura, peso no período). */
const MEASURE_PREFIXES = ["Peso registrado:", "IMC:", "Altura:", "Peso no período:"] as const;
const measurePrefix = (item: string): string | null => MEASURE_PREFIXES.find((p) => item.trim().startsWith(p)) ?? null;

/**
 * Rascunho salvo antes de uma pesagem nova (ou de uma correção do cálculo) ficava com o peso antigo (D238).
 * Troca só os itens de medida do "Ponto de partida" pelos números de agora; o resto do que o profissional escreveu fica igual.
 * Devolve o mesmo objeto quando nada muda.
 */
export function refreshDraftMeasures(draft: ReturnReportContent, fresh: ReturnReportContent): ReturnReportContent {
  const freshPartida = fresh.sections.find((x) => x.key === "partida");
  if (!freshPartida) return draft;
  const freshByPrefix = new Map<string, string>();
  for (const it of freshPartida.items) {
    const p = measurePrefix(it);
    if (p) freshByPrefix.set(p, it);
  }
  let changed = false;
  const sections = draft.sections.map((sec) => {
    if (sec.key !== "partida") return sec;
    const used = new Set<string>();
    const items = sec.items.map((it) => {
      const p = measurePrefix(it);
      if (!p || !freshByPrefix.has(p)) return it;
      used.add(p);
      const next = freshByPrefix.get(p)!;
      if (next !== it) changed = true;
      return next;
    });
    // Medida que o rascunho não tinha (ex.: IMC) entra no fim, sem mexer no resto.
    for (const [p, it] of freshByPrefix) {
      if (!used.has(p) && !sec.items.some((x) => measurePrefix(x) === p)) { items.push(it); changed = true; }
    }
    return { ...sec, items };
  });
  return changed ? { ...draft, sections } : draft;
}

/** Rascunho salvo antes do Quadro #3428 trazia as hipóteses no texto de "O que ficou decidido": tira os parágrafos iguais aos do prontuário. */
export function stripHiddenHypotheses(draft: ReturnReportContent, hidden: readonly string[]): ReturnReportContent {
  const norm = (t: string) => t.replace(/\s+/g, " ").trim();
  const block = new Set(hidden.map(norm).filter(Boolean));
  let changed = false;
  const sections = draft.sections.map((sec) => {
    const parts = sec.text.split(/\n\s*\n/);
    const kept = parts.filter((p) => !block.has(norm(p)));
    if (kept.length === parts.length) return sec;
    changed = true;
    return { ...sec, text: kept.join("\n\n") };
  });
  return changed ? { ...draft, sections } : draft;
}
