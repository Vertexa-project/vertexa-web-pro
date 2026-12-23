// Consulta assistida — adaptador OpenAI (só roda com o secret OPENAI_API_KEY; sem ele, modo demonstração).
// Secrets: OPENAI_API_KEY (obrigatório p/ ligar), CLINICAL_TRANSCRIBE_MODEL (padrão gpt-4o-transcribe;
// aceita whisper-1), CLINICAL_STRUCTURE_MODEL (padrão gpt-4.1-mini).
import { DEMO_ORD_STRIDE } from "./demoScript.ts";
import { BASE_VOCABULARY, diarizedSegments, type VoiceSegment } from "./transcript.ts";

export interface TranscribedSegment {
  ord: number;
  start_ms: number;
  speaker: string | null;
  text: string;
}

/** Divide um texto corrido em trechos de até `max` caracteres, cortando em fim de frase. */
export function splitIntoSegments(text: string, max = 420): string[] {
  const sentences = text.replace(/\s+/g, " ").trim().match(/[^.!?]+[.!?]*\s*/g) ?? [];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (cur && (cur + s).length > max) {
      out.push(cur.trim());
      cur = "";
    }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export function segmentsFromText(seq: number, text: string, durationMs: number | null): TranscribedSegment[] {
  const parts = splitIntoSegments(text);
  const total = parts.reduce((n, p) => n + p.length, 0) || 1;
  let acc = 0;
  return parts.map((p, i) => {
    const start = durationMs ? Math.round((acc / total) * durationMs) : i * 15_000;
    acc += p.length;
    return { ord: seq * DEMO_ORD_STRIDE + i, start_ms: start, speaker: null, text: p };
  });
}

export async function openaiTranscribe(
  apiKey: string,
  audio: Blob,
  filename: string,
  seq: number,
  durationMs: number | null,
): Promise<TranscribedSegment[]> {
  const model = Deno.env.get("CLINICAL_TRANSCRIBE_MODEL") ?? "gpt-4o-transcribe";
  const form = new FormData();
  form.append("file", audio, filename);
  form.append("model", model);
  form.append("language", "pt");
  form.append("response_format", model === "whisper-1" ? "verbose_json" : "json");
  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });
  if (!res.ok) throw new Error(`transcribe_provider_${res.status}`);
  const body = (await res.json()) as { text?: string; segments?: Array<{ start: number; text: string }> };
  if (model === "whisper-1" && Array.isArray(body.segments) && body.segments.length > 0) {
    return body.segments
      .filter((s) => s.text.trim())
      .map((s, i) => ({ ord: seq * DEMO_ORD_STRIDE + i, start_ms: Math.round(s.start * 1000), speaker: null, text: s.text.trim() }));
  }
  return segmentsFromText(seq, body.text ?? "", durationMs);
}

// Quadro #3428 C10. Conferido na documentação oficial em 23/12/2026 (developers.openai.com/api/docs/guides/speech-to-text):
// gpt-4o-transcribe-diarize é o único que separa vozes (response_format=diarized_json, chunking_strategy=auto, até 25 MB),
// NÃO aceita `prompt` nem `keywords`, e sai do ar em 26/02/2027, como gpt-4o-transcribe e whisper-1.
// gpt-transcribe aceita vocabulário (`keywords[]`, `prompt`, `languages[]`) e não separa vozes.
// Por isso o vocabulário vai também à organização do prontuário, que vale para os dois.
export const DIARIZE_MODEL = "gpt-4o-transcribe-diarize";
export const FALLBACK_MODEL = "gpt-transcribe";

export function interpretedForm(model: string, audio: Blob, filename: string, vocabulary: string[]): FormData {
  const form = new FormData();
  form.append("file", audio, filename);
  form.append("model", model);
  if (model.includes("diarize")) {
    form.append("language", "pt");
    form.append("response_format", "diarized_json");
    form.append("chunking_strategy", "auto");
    return form;
  }
  form.append("languages[]", "pt");
  form.append("response_format", "json");
  form.append("prompt", "Consulta clínica em português do Brasil entre profissional e paciente.");
  for (const word of [...new Set([...vocabulary, ...BASE_VOCABULARY])].slice(0, 100)) form.append("keywords[]", word);
  return form;
}

export async function openaiTranscribeInterpreted(
  apiKey: string,
  audio: Blob,
  filename: string,
  seq: number,
  durationMs: number | null,
  vocabulary: string[],
  opts: { model?: string | null; fetchImpl?: typeof fetch } = {},
): Promise<VoiceSegment[]> {
  const call = (model: string) =>
    (opts.fetchImpl ?? fetch)("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: interpretedForm(model, audio, filename, vocabulary),
    });
  let model = opts.model || DIARIZE_MODEL;
  let res = await call(model);
  // Modelo retirado pela OpenAI (404): segue sem separar vozes, em vez de perder o trecho.
  if (res.status === 404 && model !== FALLBACK_MODEL) res = await call((model = FALLBACK_MODEL));
  if (!res.ok) throw new Error(`transcribe_provider_${res.status}`);
  const body = (await res.json()) as { text?: string; segments?: Array<{ speaker?: string; start?: number; text?: string }> };
  if (model.includes("diarize") && body.segments?.length) return diarizedSegments(seq, body.segments);
  return segmentsFromText(seq, body.text ?? "", durationMs).map((s) => ({ ...s, voice: null }));
}

export async function openaiStructure(
  apiKey: string,
  system: string,
  user: string,
  jsonSchema: Record<string, unknown>,
): Promise<unknown> {
  const model = Deno.env.get("CLINICAL_STRUCTURE_MODEL") ?? "gpt-4.1-mini";
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      response_format: { type: "json_schema", json_schema: { name: "prontuario", strict: true, schema: jsonSchema } },
    }),
  });
  if (!res.ok) throw new Error(`structure_provider_${res.status}`);
  const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const content = body.choices?.[0]?.message?.content ?? "";
  return JSON.parse(content);
}
