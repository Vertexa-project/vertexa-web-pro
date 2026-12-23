// Consulta assistida — texto corrido em trechos. Puro (sem Deno).
import { DEMO_ORD_STRIDE } from "./demoScript.ts";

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
