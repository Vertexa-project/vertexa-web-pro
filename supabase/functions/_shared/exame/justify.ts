// Pedido de exames (#2660 E3): decide, para cada modelo, entre a IA (se houver chave) e o texto por regras. Sem Deno: testável.
import { buildDemoJustification } from "./demo.ts";
import { buildSystemPrompt, buildUserPrompt } from "./prompt.ts";
import type { ExamContext, ExamJustification, ExamTemplateInput } from "./types.ts";
import { validateJustification } from "./validate.ts";

export type AskModel = (system: string, user: string) => Promise<unknown>;

/** Com `ask` (chave configurada): tenta a IA 1 vez; se falhar ou inventar número, cai no texto por regras com o selo certo. Sem `ask`: demonstração. */
export async function justifyOne(t: ExamTemplateInput, ctx: ExamContext, ask: AskModel | null): Promise<ExamJustification> {
  const demo = buildDemoJustification(t, ctx);
  if (!ask) return demo;
  try {
    const text = validateJustification(await ask(buildSystemPrompt(), buildUserPrompt(t, ctx)), t, ctx);
    if (text) return { templateId: t.id, text, mode: "openai", notes: demo.notes };
  } catch (_e) { /* falha do provedor não se repete */ }
  return { ...demo, notes: [...demo.notes, "A IA não respondeu agora; montei o texto com a justificativa do modelo e o que está registrado."] };
}

export const justifyAll = (ts: ExamTemplateInput[], ctx: ExamContext, ask: AskModel | null): Promise<ExamJustification[]> => Promise.all(ts.map((t) => justifyOne(t, ctx, ask)));
