// Aquecimento, cardio e mobilidade dentro do plano de treino (Quadro #2660, Entrega 1). PURO: tipos, textos e o resumo de cada bloco.
// O mesmo formato é gravado em workout_exercises (kind, duration_seconds, distance_m, intensity, hr_min, hr_max, mobility_region, library_id)
// e, para blocos da semana toda, em workout_plans.week_blocks (com times_per_week).
import { REGION_LABEL, type MobilityRegion } from "@/lib/domain/exerciseTaxonomy";

export const BLOCK_KINDS = ["forca", "aquecimento", "cardio", "mobilidade"] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];
export const BLOCK_KIND_LABEL: Record<BlockKind, string> = { forca: "Musculação", aquecimento: "Aquecimento", cardio: "Cardio", mobilidade: "Mobilidade" };
export const isBlockKind = (v: unknown): v is BlockKind => typeof v === "string" && (BLOCK_KINDS as readonly string[]).includes(v);
/** Cardio, mobilidade e aquecimento (tudo que não é musculação). */
export const isExtraBlock = (kind: string | null | undefined): boolean => kind === "aquecimento" || kind === "cardio" || kind === "mobilidade";

/** Campos de um bloco como o banco guarda (todos opcionais). */
export interface BlockFields {
  kind?: string | null;
  sets?: number | null;
  reps?: number | null;
  duration_seconds?: number | null;
  distance_m?: number | null;
  intensity?: string | null;
  hr_min?: number | null;
  hr_max?: number | null;
  mobility_region?: string | null;
  /** Quadro #3428 (C08): dias da semana do bloco ("seg".."dom"). */
  days?: string[] | null;
}
export const DAY_KEYS = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"] as const;
export const DAY_LABEL: Record<string, string> = { seg: "Seg", ter: "Ter", qua: "Qua", qui: "Qui", sex: "Sex", sab: "Sáb", dom: "Dom" };
export type IntensityMode = "nenhuma" | "pse" | "zona" | "fala" | "texto";
export const INTENSITY_MODES: ReadonlyArray<[IntensityMode, string]> = [["nenhuma", "Não definir"], ["pse", "PSE"], ["zona", "Zona de FC"], ["fala", "Teste da fala"], ["texto", "Texto livre"]];
export const TALK_OPTIONS = ["Fala: conversa normal", "Fala: frases curtas", "Fala: poucas palavras"] as const;
export const intensityMode = (v: string | null | undefined): IntensityMode =>
  v == null ? "nenhuma" : /^PSE\s*\d*$/.test(v) ? "pse" : /^Zona\s*\d*$/.test(v) ? "zona" : (TALK_OPTIONS as readonly string[]).includes(v) ? "fala" : "texto";

/** "Zona 9" ou "PSE 14" (texto antigo, antes da escolha fechada) está fora da escala. "Zona" sem número também não vale. */
export function intensityOutOfScale(v: string | null | undefined): boolean {
  const m = /^\s*(PSE|Zona)\s*(\d*)\s*$/i.exec(v ?? "");
  if (!m) return false;
  const n = Number(m[2]);
  return !m[2] || (/zona/i.test(m[1]) ? n < 1 || n > 5 : n > 10);
}
/** O que pode ser gravado e mostrado: fora da escala vira nulo; o resto fica como está. */
export const validIntensity = (v: string | null | undefined): string | null => (v && !intensityOutOfScale(v) ? v : null);
/** Menor valor primeiro: "de 180 até 100" vira 100–180. */
export function orderedHr<T extends { hr_min?: number | null; hr_max?: number | null }>(b: T): T {
  return b.hr_min != null && b.hr_max != null && b.hr_min > b.hr_max ? { ...b, hr_min: b.hr_max, hr_max: b.hr_min } : b;
}

export interface WeekBlock extends BlockFields {
  name: string;
  times_per_week?: number | null;
  notes?: string | null;
  library_id?: string | null;
}

export const kindOf = (b: { kind?: string | null }): BlockKind => (isBlockKind(b.kind) ? b.kind : "forca");

/** 1200 → "20 min"; 30 → "30 s"; 90 → "1 min 30 s"; 3600 → "1 h". */
export function durationText(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  return s > 0 ? `${m} min ${s} s` : `${m} min`;
}
const km = (m: number) => `${String(Math.round((m / 1000) * 100) / 100).replace(".", ",")} km`;
export const regionName = (r: string | null | undefined): string | null => (r ? (REGION_LABEL as Record<string, string>)[r as MobilityRegion] ?? null : null);

/** Partes curtas do bloco, na ordem que a pessoa lê: "2 × 30 s", "20 min", "5 km", "Zona 2", "FC 120–140 bpm", "Quadril". */
export function blockParts(b: BlockFields): string[] {
  const out: string[] = [];
  const sets = b.sets && b.sets > 0 ? b.sets : null;
  if (sets && b.duration_seconds) out.push(`${sets} × ${durationText(b.duration_seconds)}`);
  else if (sets && b.reps) out.push(`${sets} × ${b.reps} ${b.reps === 1 ? "repetição" : "repetições"}`);
  else {
    if (b.duration_seconds) out.push(durationText(b.duration_seconds));
    if (b.reps) out.push(`${b.reps} ${b.reps === 1 ? "repetição" : "repetições"}`);
  }
  if (b.distance_m) out.push(km(b.distance_m));
  const intensity = validIntensity(b.intensity);
  if (intensity) out.push(intensity);
  if (b.hr_min != null && b.hr_max != null) out.push(b.hr_min === b.hr_max ? `FC ${b.hr_min} bpm` : `FC ${b.hr_min}–${b.hr_max} bpm`);
  const region = regionName(b.mobility_region);
  if (region) out.push(region);
  const days = DAY_KEYS.filter((d) => b.days?.includes(d));
  if (days.length) out.push(days.map((d) => DAY_LABEL[d]).join(", "));
  return out;
}
export const blockSummary = (b: BlockFields): string => blockParts(b).join(" · ");

/** "3 vezes por semana" para um bloco da semana. */
export function weeklyText(times: number | null | undefined): string {
  if (!times) return "Na semana";
  if (times === 7) return "Todos os dias";
  return `${times} ${times === 1 ? "vez" : "vezes"} por semana`;
}
