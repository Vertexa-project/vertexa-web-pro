// Adaptador OpenAI da estimativa de alimentos (só roda com o secret OPENAI_API_KEY). Modelo: VERTEXA_FOOD_MODEL (padrão gpt-4.1-mini, aceita foto).
import { buildUserPrompt, FOOD_JSON_SCHEMA, SYSTEM_PROMPT } from "./model.ts";

export interface PhotoPayload { mime: string; base64: string }

export async function openaiEstimate(apiKey: string, text: string | null, photo: PhotoPayload | null): Promise<unknown> {
  const model = Deno.env.get("VERTEXA_FOOD_MODEL") ?? "gpt-4.1-mini";
  const photoPart = photo ? [{ type: "image_url", image_url: { url: `data:${photo.mime};base64,${photo.base64}`, detail: "low" } }] : [];
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 900,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: [{ type: "text", text: buildUserPrompt(text, photo != null) }, ...photoPart] },
      ],
      response_format: { type: "json_schema", json_schema: { name: "vertexa_food_estimate", strict: true, schema: FOOD_JSON_SCHEMA } },
    }),
  });
  if (!res.ok) throw new Error(`vertexa_provider_${res.status}`);
  const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return JSON.parse(body.choices?.[0]?.message?.content ?? "null");
}
