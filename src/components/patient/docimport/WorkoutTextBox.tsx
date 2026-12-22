import { Loader2, Mic, Square, Wand2 } from "lucide-react";
import { useCallback, useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useSpeech } from "@/hooks/useSpeech";

const MAX = 4000;

/** Ditar ou escrever o treino (Quadro #3428, C08). Navegador sem ditado mostra só o campo de texto, com aviso. */
export function WorkoutTextBox({ disabled, busy, onSubmit }: { disabled: boolean; busy: boolean; onSubmit: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const append = useCallback((t: string) => setText((cur) => `${cur.trim()}${cur.trim() ? " " : ""}${t}`.slice(0, MAX)), []);
  const speech = useSpeech(append);

  if (!open) {
    return (
      <div className="flex justify-end">
        <Button type="button" variant="outline" className="h-auto min-h-10 whitespace-normal" disabled={disabled && !busy} onClick={() => setOpen(true)}>
          <Mic className="h-4 w-4" aria-hidden />
          Ditar ou escrever o treino
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border bg-card p-3" data-testid="treino-texto">
      <label htmlFor="treino-texto-campo" className="block text-sm font-semibold text-foreground">Fale ou escreva o treino</label>
      <Textarea id="treino-texto-campo" rows={4} maxLength={MAX} value={text} disabled={disabled} onChange={(e) => setText(e.target.value)}
        placeholder="Ex.: Treino A: quadríceps e posterior, 6 exercícios, leg press, cadeira extensora e flexora, 3x10-12, RIR 2, mais 20 min de caminhada leve" />
      {speech.supported ? null : <p className="text-xs text-muted-foreground">Este navegador não faz ditado. Escreva o treino no campo.</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {speech.supported ? (
          <Button type="button" variant="outline" className="mr-auto" disabled={disabled} aria-pressed={speech.listening} onClick={speech.toggle}>
            {speech.listening ? <Square className="h-4 w-4" aria-hidden /> : <Mic className="h-4 w-4" aria-hidden />}
            {speech.listening ? "Parar ditado" : "Ditar"}
          </Button>
        ) : null}
        <Button type="button" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Fechar</Button>
        <Button type="button" disabled={disabled || text.trim().length < 3} aria-busy={busy} onClick={() => onSubmit(text.trim())}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Wand2 className="h-4 w-4" aria-hidden />}
          {busy ? "Montando…" : "Montar treino"}
        </Button>
      </div>
    </div>
  );
}
