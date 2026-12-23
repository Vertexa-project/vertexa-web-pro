// Quadro #3428 C10 — transcrição que interpreta: quem fala, trecho não identificado e vocabulário. Puro (sem Deno/DOM).
// Regra: o modelo só separa VOZES ("A", "B") dentro de um pedaço de áudio; quem é profissional ou paciente é a pessoa
// que diz. Sem essa escolha o falante é "Não identificado", nunca adivinhado, e a voz "A" de um pedaço não vale para outro.
import { DEMO_ORD_STRIDE } from "./demoScript.ts";

export const INTERPRETED_TRANSCRIPTION = "interpreted_transcription";
export const UNIDENTIFIED = "não identificado";
export const SPEAKER_ROLES = ["Profissional", "Paciente"] as const;
const MAX_SEGMENT = 420;

export interface VoiceSegment { ord: number; start_ms: number; speaker: string | null; voice: string | null; text: string }

/** Resposta `diarized_json`: junta falas seguidas da mesma voz; fala sem texto vira "[não identificado]", nunca some. */
export function diarizedSegments(seq: number, raw: Array<{ speaker?: string | null; start?: number; text?: string | null }>): VoiceSegment[] {
  const out: VoiceSegment[] = [];
  for (const s of raw) {
    const voice = (s.speaker ?? "").trim().slice(0, 40) || null;
    const text = (s.text ?? "").replace(/\s+/g, " ").trim() || `[${UNIDENTIFIED}]`;
    const last = out[out.length - 1];
    if (last && voice && last.voice === voice && last.text.length + text.length < MAX_SEGMENT) {
      last.text = `${last.text} ${text}`;
      continue;
    }
    out.push({ ord: seq * DEMO_ORD_STRIDE + out.length, start_ms: Math.max(0, Math.round((s.start ?? 0) * 1000)), speaker: null, voice, text });
  }
  return out;
}

export interface TimelineChunk { id: string; seq: number; status: string }
export interface TimelineSegment { ord: number; chunk_id?: string | null }
export type TimelineEntry<S> =
  | { kind: "segment"; segment: S }
  | { kind: "gap"; chunkId: string; part: number; reason: "failed" | "empty" | "pending" };

/** Trechos e buracos na ordem do áudio: todo pedaço sem texto (falhou, veio vazio ou ainda não voltou) aparece. */
export function buildTimeline<S extends TimelineSegment>(segments: readonly S[], chunks: readonly TimelineChunk[]): TimelineEntry<S>[] {
  const rows: Array<{ at: number; entry: TimelineEntry<S> }> = segments.map((segment) => ({ at: segment.ord, entry: { kind: "segment", segment } }));
  for (const c of chunks) {
    const start = c.seq * DEMO_ORD_STRIDE;
    const has = segments.some((s) => (s.chunk_id ? s.chunk_id === c.id : s.ord >= start && s.ord < start + DEMO_ORD_STRIDE));
    if (has && c.status !== "failed") continue;
    const reason = c.status === "failed" ? "failed" : c.status === "done" ? "empty" : "pending";
    rows.push({ at: start, entry: { kind: "gap", chunkId: c.id, part: c.seq + 1, reason } });
  }
  return rows.sort((a, b) => a.at - b.at).map((r) => r.entry);
}

export const GAP_TEXT: Record<"failed" | "empty" | "pending", string> = {
  failed: "Trecho não identificado: a transcrição deste pedaço do áudio falhou.",
  empty: "Trecho não identificado: nenhuma fala reconhecida neste pedaço do áudio.",
  pending: "Trecho ainda sem transcrição.",
};

/** Quantos pontos do áudio ficaram sem entender (para avisar no rascunho). Pedaço ainda na fila não conta. */
export function unidentifiedCount(segments: ReadonlyArray<TimelineSegment & { text: string }>, chunks: readonly TimelineChunk[]): number {
  const gaps = buildTimeline(segments, chunks).filter((e) => e.kind === "gap" && e.reason !== "pending").length;
  return gaps + segments.filter((s) => s.text.includes(`[${UNIDENTIFIED}]`)).length;
}

/** Nomes de remédios e suplementos, e nada mais: sem repetição, sem e-mail, número longo (CPF/telefone) ou o nome do paciente. */
export function vocabularyFromNames(names: ReadonlyArray<string | null | undefined>, patientName?: string | null): string[] {
  const own = (patientName ?? "").toLocaleLowerCase("pt-BR").split(/\s+/).filter((p) => p.length > 2 && !["dos", "das"].includes(p));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = (raw ?? "").replace(/[<>\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
    const low = name.toLocaleLowerCase("pt-BR");
    if (name.length < 2 || seen.has(low)) continue;
    if (/@/.test(name) || /\d[\d.\s()-]{7,}\d/.test(name)) continue;
    if (own.some((p) => low.split(/[^\p{L}]+/u).includes(p))) continue;
    seen.add(low);
    out.push(name);
    if (out.length === 80) break;
  }
  return out;
}

export const BASE_VOCABULARY = ["bioimpedância", "TSH", "T4 livre", "hemoglobina glicada", "insulina", "ferritina", "vitamina D", "creatina", "whey", "tirzepatida", "semaglutida", "levotiroxina", "metformina"];
