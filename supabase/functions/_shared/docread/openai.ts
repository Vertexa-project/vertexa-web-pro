// Adaptador OpenAI da leitura de documentos (só roda com o secret OPENAI_API_KEY). Modelo: VERTEXA_DOC_MODEL (padrão gpt-4.1-mini).
import { buildSystemPrompt, buildUserPrompt, DOC_JSON_SCHEMA } from "./model.ts";
import { buildSuppUserPrompt, SUPP_JSON_SCHEMA, SUPP_SYSTEM_PROMPT } from "./supplementsModel.ts";
import type { DocKind } from "./types.ts";

export interface FilePayload { mime: string; base64: string; name: string }

/** Sem resposta nesse tempo, a leitura cai nas regras em vez de deixar a tela esperando. */
const TIMEOUT_MS = 75_000;
/** Segunda leitura da bioimpedância (só os campos que faltaram): se demorar, fica a primeira. */
const SECOND_PASS_TIMEOUT_MS = 25_000;

/** Chamada comum ao provedor: prompt do sistema + usuário (texto e, se houver, o arquivo) → JSON no esquema pedido. */
async function chatJson(apiKey: string, system: string, userText: string, file: FilePayload | null, schemaName: string, schema: unknown, timeoutMs = TIMEOUT_MS): Promise<unknown> {
  const model = Deno.env.get("VERTEXA_DOC_MODEL") ?? "gpt-4.1-mini";
  const filePart = !file ? [] : file.mime === "application/pdf"
    ? [{ type: "file", file: { filename: "documento.pdf", file_data: `data:application/pdf;base64,${file.base64}` } }]
    : [{ type: "image_url", image_url: { url: `data:${file.mime};base64,${file.base64}`, detail: "high" } }];
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        { role: "system", content: system },
        { role: "user", content: [{ type: "text", text: userText }, ...filePart] },
      ],
      response_format: { type: "json_schema", json_schema: { name: schemaName, strict: true, schema } },
    }),
  });
  if (!res.ok) throw new Error(`vertexa_provider_${res.status}`);
  const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return JSON.parse(body.choices?.[0]?.message?.content ?? "null");
}

export const openaiRead = (apiKey: string, kind: DocKind, file: FilePayload | null, text: string | null, only?: string[]): Promise<unknown> =>
  chatJson(apiKey, buildSystemPrompt(), buildUserPrompt(kind, text, only), file, "vertexa_doc_read", DOC_JSON_SCHEMA, only ? SECOND_PASS_TIMEOUT_MS : TIMEOUT_MS);

/** Suplementos e manipulados: PDF/foto (file) e/ou texto (colado ou extraído do PDF). */
export const openaiReadSupplements = (apiKey: string, file: FilePayload | null, text: string | null): Promise<unknown> =>
  chatJson(apiKey, SUPP_SYSTEM_PROMPT, buildSuppUserPrompt(text), file, "vertexa_supplements_read", SUPP_JSON_SCHEMA);

/** Treino ditado ou escrito (Quadro #3428): o texto e a biblioteca (só nomes) → dias e exercícios. */
export const openaiReadWorkoutText = (apiKey: string, system: string, text: string, names: string[], schema: unknown): Promise<unknown> =>
  chatJson(apiKey, system, JSON.stringify({ texto: text, biblioteca_de_exercicios: names }), null, "vertexa_workout_text", schema);
