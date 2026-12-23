// Consulta assistida — pedido de transcrição com a opção da clínica ligada. Puro (sem Deno; `fetch` injetável).
import { segmentsFromText } from "./segments.ts";
import { BASE_VOCABULARY, diarizedSegments, type VoiceSegment } from "./transcript.ts";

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
