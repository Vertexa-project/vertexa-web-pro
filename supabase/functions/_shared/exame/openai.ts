// Pedido de exames (#2660 E3) — adaptador OpenAI. Só roda com o secret OPENAI_API_KEY; sem ele, a função fica em modo demonstração.
// Modelo: EXAME_IA_MODEL (padrão gpt-4.1-mini). Mesmo padrão de _shared/resumo/openai.ts.
import { JUSTIFICATION_JSON_SCHEMA } from "./prompt.ts";

export const EXAME_MODEL_DEFAULT = "gpt-4.1-mini";
export const exameModel = (): string => Deno.env.get("EXAME_IA_MODEL") ?? EXAME_MODEL_DEFAULT;

async function chat(apiKey: string, system: string, user: string, format: unknown): Promise<unknown> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: exameModel(),
      temperature: 0.2,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      response_format: format,
    }),
  });
  if (!res.ok) throw new Error(`exame_provider_${res.status}`);
  const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return JSON.parse(body.choices?.[0]?.message?.content ?? "null");
}

export const openaiJustification = (apiKey: string, system: string, user: string): Promise<unknown> =>
  chat(apiKey, system, user, { type: "json_schema", json_schema: { name: "justificativa_exame", strict: true, schema: JUSTIFICATION_JSON_SCHEMA } });

/** CID: o formato é conferido depois, e todo código é validado na tabela oficial (cid.ts). */
export const openaiCid = (apiKey: string, system: string, user: string): Promise<unknown> => chat(apiKey, system, user, { type: "json_object" });
