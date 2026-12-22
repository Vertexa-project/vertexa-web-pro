// Rascunho de dieta (Quadro #3428, C07): o modelo escolhe alimento e porção; a conta é SEMPRE da base. E o que a ficha tem de
// antropometria e rotina entra no pedido; o que falta é dito, nunca inventado. Puro, sem I/O.
import { calc, type Index } from "../foodcalc/calc.ts";
import { lineItems } from "../foodcalc/lines.ts";

type Obj = Record<string, unknown>;

export interface DietContext { text: string; basis: string[]; warnings: string[] }

/** Medidas da última avaliação e respostas da última pré-consulta respondida. */
export function dietContext(assessment: Obj | null, preConsulta: Obj | null): DietContext {
  const basis: string[] = [], warnings: string[] = [], text: string[] = [];
  if (!assessment) warnings.push("Sem avaliação corporal (bioimpedância ou antropometria) na ficha.");
  const measures = Object.entries((assessment?.measurements as Obj | null) ?? {})
    .filter(([, v]) => (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v.trim() !== ""))
    .slice(0, 30).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`);
  if (measures.length) { text.push(`Medidas da última avaliação: ${measures.join("; ")}`); basis.push(`${measures.length} medida(s) da última avaliação corporal`); }
  else if (assessment) warnings.push("A última avaliação não traz medidas (antropometria).");
  const answers = (preConsulta?.answers as Obj | null) ?? {};
  const questions = Array.isArray(preConsulta?.questions) ? (preConsulta!.questions as Obj[]) : [];
  const routine = questions.flatMap((q) => {
    const a = String(answers[String(q.id)] ?? "").trim();
    return a ? [`${String(q.label ?? q.text ?? q.id)}: ${a.slice(0, 300)}`] : [];
  });
  if (routine.length) { text.push(`Rotina informada pelo paciente na pré-consulta:\n${routine.join("\n")}`); basis.push("Rotina da pré-consulta"); }
  else warnings.push("Sem pré-consulta respondida: a rotina do paciente não entrou no rascunho.");
  return { text: text.join("\n").slice(0, 3000), basis, warnings };
}

/** Troca as calorias do rascunho pelas da tabela. Opção com item sem par fica sem número. */
export function priceDraft(payload: Obj, ix: Index): Obj {
  const missing = new Set<string>();
  const kcalOf = (items: string[]): number | null => {
    const list = items.flatMap(lineItems);
    const out = calc(ix, list);
    out.items.filter((i) => !i.matched).forEach((i) => missing.add(i.name));
    return out.items.length > 0 && out.unmatched === 0 ? out.kcal : null;
  };
  const meals = ((payload.meals as Obj[]) ?? []).map((m) => ({
    ...m,
    calories: kcalOf((m.items as string[]) ?? []),
    options: ((m.options as Obj[]) ?? []).map((o) => ({ ...o, calories: kcalOf((o.items as string[]) ?? []) })),
  }));
  const complete = meals.every((m) => m.calories != null);
  const total = meals.reduce((a, m) => a + (m.calories ?? 0), 0);
  const base = String(payload.title ?? "Plano alimentar").replace(/\s*(?:de\s+)?[\d.]+\s*kcal/i, "");
  const title = complete && total > 0 ? base.replace(/^([^·]*?)(\s*·|$)/, `$1 ${total.toLocaleString("pt-BR")} kcal$2`) : base;
  const warnings = [...((payload.warnings as string[]) ?? [])];
  if (missing.size) warnings.push(`Sem dado na tabela: ${[...missing].slice(0, 8).join(", ")}${missing.size > 8 ? "…" : ""}. A refeição fica sem calorias até você ajustar.`);
  return { ...payload, title, meals, totalKcal: total, warnings };
}
