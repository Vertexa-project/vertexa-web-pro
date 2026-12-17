// Chamada ao provedor de IA do guia de IC (Quadro #3183): só roda com o secret OPENAI_API_KEY (conta da Dra.); sem ele a função cai no modo demonstração.
import type { ModelCall } from "./generate.ts";

/** Chamada ao provedor (chave da Dra. no secret OPENAI_API_KEY). Modelo em VERTEXA_AI_MODEL (padrão gpt-4.1-mini). */
export function openaiModelCall(apiKey: string): ModelCall {
  return async (system, user, schemaName, schema) => {
    const model = Deno.env.get("VERTEXA_AI_MODEL") ?? "gpt-4.1-mini";
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        response_format: { type: "json_schema", json_schema: { name: schemaName, strict: true, schema } },
      }),
    });
    if (!res.ok) throw new Error(`guia_provider_${res.status}`);
    const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return JSON.parse(body.choices?.[0]?.message?.content ?? "null");
  };
}



export const modelName = (): string => Deno.env.get("VERTEXA_AI_MODEL") ?? "gpt-4.1-mini";
