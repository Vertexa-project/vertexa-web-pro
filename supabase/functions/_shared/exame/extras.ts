// Exames sem modelo salvo no pedido (#3428 C09): avulsos e o conjunto de laboratoriais. Valida o que vem do navegador. Sem Deno: testável.
import type { ExamTemplateInput } from "./types.ts";

const MAX_EXTRAS = 15;
const str = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** null = pedido inválido; ausente = nenhum. `key` nunca pode parecer id de modelo (não se confunde na resposta). */
export function parseExtras(raw: unknown): ExamTemplateInput[] | null {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_EXTRAS) return null;
  const out: ExamTemplateInput[] = [];
  for (const e of raw as Array<Record<string, unknown> | null>) {
    const id = str(e?.key), title = str(e?.title), requests = str(e?.requests), base = str(e?.base);
    if (!(id === "lab" || id.startsWith("avulso:")) || id.length > 100 || !title || title.length > 80 || !requests || requests.length > 2000 || base.length > 2000) return null;
    if (out.some((x) => x.id === id)) return null;
    out.push({ id, title, requests, baseJustification: base });
  }
  return out;
}
