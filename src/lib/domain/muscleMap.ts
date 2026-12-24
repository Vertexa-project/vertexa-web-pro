// Mapa muscular (cartão 2055, Entrega 3). PURO: tipos da RPC e textos em português simples. As contas (primário 1, secundário separado e ponderado 0,5,
// previsto x registrado, não classificado, mobilidade por região) vêm prontas do SERVIDOR; aqui só se escolhe a faixa de intensidade e o texto.
// Regra (especificacao-v2.txt, 13/P2/PERF e "Mapa muscular"): volume de séries registradas; NÃO é ativação, hipertrofia, lesão nem recuperação.
import { regionLabel } from "./exerciseTaxonomy";
export { muscleLabel } from "./muscles";
export const regionName = regionLabel;

export type MusclePeriod = "week" | "prev_week" | "4weeks";
export const MUSCLE_PERIODS: readonly MusclePeriod[] = ["week", "prev_week", "4weeks"];
/** Rótulos curtos (cabem em 3 colunas a 390 px sem quebrar palavra) e o texto completo para leitor de tela. */
export const PERIOD_SHORT: Record<MusclePeriod, string> = { week: "Esta semana", prev_week: "Anterior", "4weeks": "4 semanas" };
export const PERIOD_LONG: Record<MusclePeriod, string> = { week: "Esta semana (de segunda até hoje)", prev_week: "Semana anterior (inteira)", "4weeks": "Últimas 4 semanas" };
export const PERIOD_COMPARE: Record<MusclePeriod, string> = { week: "semana anterior", prev_week: "semana retrasada", "4weeks": "4 semanas anteriores" };

export interface MuscleRow {
  key: string; primary: number; secondary: number; weighted: number;
  primary_logged: number; primary_planned: number; secondary_logged: number; secondary_planned: number;
}
export interface MobilityRegionRow { region: string; sessions: number; minutes: number }
export interface MusclePeriodData {
  days: number; from: string; to: string; has_strength: boolean; sessions: number; sessions_without_sets: number;
  sets_logged: number; sets_planned: number; sets_total: number; unclassified_sets: number; other_sets: number;
  source: "registrada" | "prevista" | "mista" | "nenhuma";
  muscles: MuscleRow[];
  mobility: { sessions: number; minutes: number; has_data: boolean; regions: MobilityRegionRow[] };
}
export interface MuscleMap {
  period: MusclePeriod; today: string; partial: boolean; secondary_weight: number; notice: string;
  current: MusclePeriodData; previous: MusclePeriodData;
}

/** Faixas por semana (a mesma régua em qualquer período: nas 4 semanas vira a média por semana). */
export type Band = 0 | 1 | 2 | 3 | 4;
export const BANDS: readonly Band[] = [0, 1, 2, 3, 4];
/** Faixas do mapa oficial (Quadro #3428, C14): hipertrofia, 10 a 20 séries por semana; abaixo de 4 é menos que o mínimo. */
export const WEEK_MIN = 4;
export const WEEK_GOAL_FROM = 10;
export const WEEK_GOAL_TO = 20;
export const BAND_LABEL: Record<Band, string> = { 0: "Sem treino", 1: "Abaixo do mínimo", 2: "Abaixo da meta", 3: "Na meta", 4: "Acima da meta" };
export const BAND_RANGE: Record<Band, string> = { 0: "0 séries", 1: "menos de 4 séries por semana", 2: "de 4 a menos de 10 por semana", 3: "10 a 20 por semana", 4: "mais de 20 por semana" };
/** Só tons de laranja, do claro ao escuro: nunca vermelho e verde. A mesma cor na tela e no PDF. */
export const BAND_COLOR: Record<Band, string> = { 0: "#E7E5E4", 1: "#FED7AA", 2: "#FDA55D", 3: "#F97316", 4: "#9A3412" };

export function perWeek(sets: number, days: number, period: MusclePeriod): number {
  return period === "4weeks" && days > 0 ? (sets * 7) / days : sets;
}
export function bandOf(sets: number, days: number, period: MusclePeriod): Band {
  return bandOfWeek(perWeek(sets, days, period));
}
/** Faixa a partir de séries por semana (principal conta 1; apoio, 0,5). */
export function bandOfWeek(week: number): Band {
  if (week <= 0) return 0;
  if (week < WEEK_MIN) return 1;
  if (week < WEEK_GOAL_FROM) return 2;
  return week <= WEEK_GOAL_TO ? 3 : 4;
}
/** Largura da barra: relativa ao teto da meta (20 séries por semana), travada em 100. */
export function barPct(sets: number, days: number, period: MusclePeriod): number {
  return Math.min(100, Math.round((perWeek(sets, days, period) / WEEK_GOAL_TO) * 100));
}

const n1 = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ","));
export const setsText = (n: number) => `${n1(n)} ${n === 1 ? "série" : "séries"}`;
export const minutesText = (n: number) => `${n1(n)} min`;
export const sessionsText = (n: number) => `${n} ${n === 1 ? "sessão" : "sessões"}`;

/** Sem nada de força e sem mobilidade no período: nunca mapa zerado como se fosse resultado. */
export const EMPTY_TEXT = "Sem treino registrado no período";
export const isEmptyPeriod = (p: MusclePeriodData) => !p.has_strength && !p.mobility.has_data;

export function unclassifiedText(n: number): string { return `Não classificado: ${n} ${n === 1 ? "série" : "séries"}`; }
export function sourceText(p: MusclePeriodData): string {
  const { sets_logged: l, sets_planned: pl } = p;
  if (p.source === "registrada") return `Fonte: ${setsText(l)} registradas durante o treino.`;
  if (p.source === "prevista") return `Fonte: ${setsText(pl)} previstas nos treinos concluídos (nenhuma série foi registrada uma a uma).`;
  if (p.source === "mista") return `Fonte: ${setsText(l)} registradas + ${setsText(pl)} previstas nos treinos concluídos sem registro de séries.`;
  return "";
}
export function withoutSetsText(p: MusclePeriodData): string | null {
  return p.sessions_without_sets > 0 ? `${sessionsText(p.sessions_without_sets)} de treino concluídas sem séries para contar (o treino foi apagado ou não tem exercícios).` : null;
}

export type DeltaKind = "up" | "down" | "same";
export interface Delta { kind: DeltaKind; text: string }
/** Comparativo de séries de primário com o período anterior (já com os dias de cada período). */
export function deltaOf(cur: number, prev: number): Delta {
  const d = Math.round((cur - prev) * 10) / 10;
  if (d === 0) return { kind: "same", text: "igual ao anterior" };
  return d > 0 ? { kind: "up", text: `${n1(d)} a mais que o anterior` } : { kind: "down", text: `${n1(-d)} a menos que o anterior` };
}
export function compareNote(m: MuscleMap): string {
  const c = m.current.days; const p = m.previous.days;
  const base = `Comparado com ${m.period === "4weeks" ? "as" : "a"} ${PERIOD_COMPARE[m.period]}`;
  return c !== p ? `${base}: ${c} dias contra ${p} dias, então olhe a tendência, não a diferença exata.` : `${base}.`;
}

export interface MuscleView {
  key: string; label: string; primary: number; secondary: number; weighted: number; band: Band; bar: number; delta: Delta | null;
  supportOnly: boolean; prevPrimary: number;
}
/** Linhas por músculo (os 13, na ordem do servidor) já com faixa, barra e comparativo. */
export function muscleViews(m: MuscleMap, label: (k: string) => string): MuscleView[] {
  const prev = new Map(m.previous.muscles.map((r) => [r.key, r.primary] as const));
  const hasPrev = !isEmptyPeriod(m.previous);
  return m.current.muscles.map((r) => ({
    key: r.key, label: label(r.key), primary: r.primary, secondary: r.secondary, weighted: r.weighted,
    band: bandOf(r.weighted, m.current.days, m.period), bar: barPct(r.weighted, m.current.days, m.period),
    delta: hasPrev ? deltaOf(r.primary, prev.get(r.key) ?? 0) : null, supportOnly: r.primary === 0 && r.secondary > 0, prevPrimary: prev.get(r.key) ?? 0,
  }));
}

/** Frente e costas do corpo (a lista é a mesma 13 do banco; aqui só se agrupa para a leitura "frente / costas" da especificação). */
export const BODY_FRONT = ["chest", "shoulders", "biceps", "forearms", "abs", "quadriceps"] as const;
export const BODY_BACK = ["traps", "lats", "triceps", "lower_back", "glutes", "hamstrings", "calves"] as const;

export function mobilityRowText(r: MobilityRegionRow): string { return `${sessionsText(r.sessions)} · ${minutesText(r.minutes)}`; }
export const MOBILITY_NOTE = "Mobilidade fica à parte da força: minutos e sessões, nunca somados às séries. Sessão com mais de uma região divide os minutos entre elas.";
export const ONLY_SUPPORT_TEXT = "Só como apoio";
