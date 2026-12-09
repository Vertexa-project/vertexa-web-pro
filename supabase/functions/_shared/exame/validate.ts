// Pedido de exames (#2660 E3): a saída do modelo só vale se cumprir o formato e não trouxer número que não esteja nos dados enviados.
import { contextSentence } from "./demo.ts";
import { MAX_JUSTIFICATION, type ExamContext, type ExamTemplateInput } from "./types.ts";

const NUMBER_RE = /\d+(?:[.,]\d+)?/g;
const norm = (n: string) => n.replace(",", ".");

/** Números que a IA pode repetir: os do modelo (justificativa base, título, pedido) e os do atendimento. */
export function allowedNumbers(t: ExamTemplateInput, ctx: ExamContext): Set<string> {
  const text = [t.title, t.requests, t.baseJustification, contextSentence(ctx), ctx.encounterDate ?? ""].join(" ");
  return new Set((text.match(NUMBER_RE) ?? []).map(norm));
}

export function validateJustification(raw: unknown, t: ExamTemplateInput, ctx: ExamContext): string | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const j = (raw as Record<string, unknown>).justification;
  if (typeof j !== "string") return null;
  const text = j.replace(/\s+/g, " ").trim();
  if (text.length < 10 || text.length > MAX_JUSTIFICATION) return null;
  const allowed = allowedNumbers(t, ctx);
  if ((text.match(NUMBER_RE) ?? []).some((n) => !allowed.has(norm(n)))) return null;
  return text;
}
