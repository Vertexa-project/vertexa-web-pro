// Resumo por IA (#2576) — adaptador OpenAI. Só roda com o secret OPENAI_API_KEY; sem ele, a função fica em modo demonstração.
// Modelo: RESUMO_IA_MODEL (padrão gpt-4.1-mini). Mesmo padrão de _shared/vertexa/openai.ts.
import { SUMMARY_JSON_SCHEMA } from "./prompt.ts";

export const SUMMARY_MODEL_DEFAULT = "gpt-4.1-mini";
export const summaryModel = (): string => Deno.env.get("RESUMO_IA_MODEL") ?? SUMMARY_MODEL_DEFAULT;

export async function openaiSummary(apiKey: string, system: string, user: string): Promise<unknown> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: summaryModel(),
      temperature: 0.1,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      response_format: { type: "json_schema", json_schema: { name: "resumo_clinico", strict: true, schema: SUMMARY_JSON_SCHEMA } },
    }),
  });
  if (!res.ok) throw new Error(`resumo_provider_${res.status}`);
  const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return JSON.parse(body.choices?.[0]?.message?.content ?? "null");
}
