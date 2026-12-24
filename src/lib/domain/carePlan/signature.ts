// O que o paciente receberia (#3428 C15): igual ao já aprovado = não há nova versão a criar.
import { milestoneDueIso, type ReportMilestone } from "../returnReport";
import type { PlanContent } from "./types";

/** O banco (jsonb) devolve as chaves em outra ordem: compara com elas ordenadas. */
const ordered = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(ordered);
  if (v && typeof v === "object") return Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, ordered(x)]);
  return v;
};

/** Marcos comparados pela data que o paciente recebe: "em 6 semanas" e a mesma data escolhida à mão são iguais. */
export const planSignature = (content: Pick<PlanContent, "printed">, ms: ReportMilestone[], issuedIso: string): string =>
  JSON.stringify([ordered(content.printed ?? []), ms.map((m) => `${m.kind} ${m.on ?? milestoneDueIso(issuedIso, m.weeks)}`).sort()]);
