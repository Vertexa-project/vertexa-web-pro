// O que o paciente receberia (#3428 C15): igual ao já aprovado = não há nova versão a criar.
import { normalizeMilestones, type ReportMilestone } from "../returnReport";
import type { PlanContent } from "./types";

/** O banco (jsonb) devolve as chaves em outra ordem: compara com elas ordenadas. */
const ordered = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(ordered);
  if (v && typeof v === "object") return Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, ordered(x)]);
  return v;
};

export const planSignature = (content: Pick<PlanContent, "printed">, ms: ReportMilestone[]): string =>
  JSON.stringify([ordered(content.printed ?? []), normalizeMilestones(ms).map((m) => [m.kind, m.weeks, m.on ?? null])]);
