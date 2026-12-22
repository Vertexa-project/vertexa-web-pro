// Pedido de exames (#2660 E3) — MODO DEMONSTRAÇÃO (sem chave da OpenAI): justificativa base do modelo + o que está registrado no atendimento.
// Nada é interpretado nem inventado; a ordem e os recortes são fixos (mesma entrada → mesma saída).
import { clip } from "./facts.ts";
import { MAX_JUSTIFICATION, type ExamContext, type ExamFact, type ExamJustification, type ExamTemplateInput } from "./types.ts";

const byId = (facts: ExamFact[], id: string): string | null => facts.find((f) => f.id === id)?.text ?? null;
const sentence = (s: string): string => (/[.!?…]$/.test(s) ? s : `${s}.`);

export const NO_CONTEXT_NOTE = "Hipóteses do prontuário só entram quando marcadas como visíveis ao paciente. Complete a justificativa antes de emitir.";

/** Frase com os dados do atendimento (só o que existe). Vazia se não houver nenhum. */
export function contextSentence(ctx: ExamContext): string {
  if (ctx.custom !== undefined) {
    const lines = ctx.custom.split("\n").map((l) => l.replace(/[\s.;,:]+$/u, "")).filter(Boolean);
    return lines.length ? `Dados clínicos: ${lines.join("; ")}.` : "";
  }
  const parts: string[] = [];
  const hip = byId(ctx.facts, "hipoteses");
  if (hip) parts.push(`hipóteses diagnósticas: ${hip}`);
  const q = byId(ctx.facts, "queixa"); if (q) parts.push(`queixa principal: ${q}`);
  const obj = byId(ctx.facts, "objetivo"); if (obj) parts.push(`objetivo: ${obj}`);
  const med = ["idade", "peso", "imc", "pa", "fc"].map((id) => ({ id, t: byId(ctx.facts, id) })).filter((m) => m.t);
  if (med.length) parts.push(`medidas registradas: ${med.map((m) => `${ctx.facts.find((f) => f.id === m.id)!.label.replace(/ \((ficha|última pesagem validada)\)$/, "").toLowerCase()} ${m.t}`).join(", ")}`);
  if (!parts.length) return "";
  const when = ctx.encounterDate ? `Dados do atendimento de ${ctx.encounterDate}` : "Dados do atendimento";
  return `${when}: ${parts.join("; ")}.`;
}

export function buildDemoJustification(t: ExamTemplateInput, ctx: ExamContext): ExamJustification {
  const base = t.baseJustification.trim() ? sentence(t.baseJustification.trim()) : `Exame solicitado (${t.title}) no acompanhamento clínico do paciente.`;
  const clinical = Boolean(ctx.custom) || ctx.facts.some((f) => f.id === "hipoteses");
  const extra = contextSentence(ctx);
  const text = clip(extra ? `${base} ${extra}` : base, MAX_JUSTIFICATION - 1);
  return { templateId: t.id, text, mode: "demo", notes: clinical ? [] : [NO_CONTEXT_NOTE] };
}
