// Quadro #3428 C10: sugestões da transcrição dentro do fechamento da consulta, para o profissional revisar.
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ClosingData } from "@/lib/domain/closing";
import { closingSuggestions } from "@/lib/domain/closingSuggestions";
import type { RecordFields } from "../../../supabase/functions/_shared/clinical/record";

export function ClosingSuggestions({ fields, closing, onChange }: { fields: RecordFields; closing: ClosingData; onChange: (patch: Partial<ClosingData>) => void }) {
  const s = closingSuggestions(fields, closing);
  if (!s.hypotheses.length && !s.conducts.length && !s.exams.length && !s.returnDays) return null;
  const item = (key: string, kind: string, text: string, use: () => void, disabled = false) => (
    <li key={key} className="flex min-w-0 flex-wrap items-center justify-between gap-2">
      <span className="min-w-0 flex-1 basis-48 break-words">{kind}: {text}</span>
      <Button type="button" variant="outline" size="sm" className="h-10" disabled={disabled} aria-label={`Usar ${kind.toLowerCase()}: ${text}`} onClick={use}>
        <Plus className="h-4 w-4" aria-hidden /> Usar
      </Button>
    </li>
  );
  return (
    <section data-testid="closing-suggestions" aria-label="Sugestões da transcrição" className="min-w-0 space-y-2 rounded-md border border-dashed bg-muted/40 p-3 text-sm">
      <p className="font-medium">Sugestões da transcrição</p>
      <p className="text-xs text-muted-foreground">Nada entra no fechamento sem você escolher. Revise o texto depois de usar.</p>
      <ul className="space-y-2">
        {s.hypotheses.map((t) => item(`h-${t}`, "Hipótese", t, () => onChange({ hypotheses: [...closing.hypotheses, { text: t, visible: false }] }), closing.hypotheses.length >= 30))}
        {s.conducts.map((t) => item(`c-${t}`, "Conduta", t, () => onChange({ conducts: [...closing.conducts, { text: t }] }), closing.conducts.length >= 30))}
        {s.returnDays ? item("retorno", "Retorno", `${s.returnDays} dias`, () => onChange({ returnDays: s.returnDays, returnOn: null })) : null}
      </ul>
      {s.exams.length ? <p className="break-words">Exames citados na consulta (faça o pedido abaixo): {s.exams.join("; ")}</p> : null}
    </section>
  );
}
