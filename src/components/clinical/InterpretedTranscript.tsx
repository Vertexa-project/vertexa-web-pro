// Quadro #3428 C10: transcrição com quem fala (escolhido pela pessoa) e com os buracos à vista.
import { useState } from "react";

import { cn } from "@/lib/utils";
import type { TranscriptSegment } from "@/lib/api/clinical";
import { buildTimeline, GAP_TEXT, SPEAKER_ROLES, type TimelineChunk } from "../../../supabase/functions/_shared/clinical/transcript";

export interface SpeakerEditor {
  chunks: TimelineChunk[];
  /** Ausente = só leitura (atendimento finalizado ou cancelado). */
  onSetSpeaker?: (segmentId: string, role: string | null, onlyOne: boolean) => Promise<void>;
}

export function InterpretedTranscript({ segments, chunks, onSetSpeaker, highlightOrd, itemRef }: SpeakerEditor & {
  segments: TranscriptSegment[];
  highlightOrd: number | null;
  itemRef: (ord: number, el: HTMLLIElement | null) => void;
}) {
  const [onlyOne, setOnlyOne] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  let n = 0;

  async function choose(id: string, value: string) {
    setBusy(true);
    setError(false);
    try {
      await onSetSpeaker?.(id, value || null, onlyOne);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {onSetSpeaker && segments.length ? (
        <label className="flex min-h-10 items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={onlyOne} onChange={(e) => setOnlyOne(e.target.checked)} />
          Corrigir só o trecho escolhido (sem isso, vale para a mesma voz naquele pedaço do áudio)
        </label>
      ) : null}
      {error ? <p role="alert" className="text-sm text-destructive">Não foi possível salvar quem fala. Tente de novo.</p> : null}
      <ol className="max-h-[420px] space-y-3 overflow-y-auto pr-1" data-testid="transcript-list">
        {buildTimeline(segments, chunks).map((entry) => {
          if (entry.kind === "gap") {
            return (
              <li key={`gap-${entry.chunkId}`} data-testid="transcript-gap" className="rounded-md border border-dashed border-warning/60 bg-warning/10 p-3 text-sm">
                <p className="mb-1 text-xs font-medium text-muted-foreground">Pedaço {entry.part} do áudio</p>
                <p className="break-words">{GAP_TEXT[entry.reason]}</p>
              </li>
            );
          }
          const s = entry.segment;
          const num = ++n;
          return (
            <li key={s.id} ref={(el) => itemRef(s.ord, el)} data-ord={s.ord}
              className={cn("rounded-md border p-3 text-sm transition-colors", highlightOrd === s.ord && "border-primary bg-primary/5")}>
              <div className="mb-1 flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                <span>Trecho {num} · {s.speaker ?? "Falante não identificado"}{!s.speaker && s.voice ? ` (voz ${s.voice})` : ""}</span>
                {onSetSpeaker ? (
                  <select aria-label={`Quem fala no trecho ${num}`} className="h-10 max-w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
                    value={SPEAKER_ROLES.find((r) => r === s.speaker) ?? ""} disabled={busy} onChange={(e) => void choose(s.id, e.target.value)}>
                    <option value="">Não identificado</option>
                    {SPEAKER_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                ) : null}
              </div>
              <p className="break-words">{s.text}</p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
