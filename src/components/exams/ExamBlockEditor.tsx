// Passo 2 do pedido: um exame com a justificativa deste paciente, editável, e CID/orientações que ela pode ajustar.
import { Trash2 } from "lucide-react";

import { Field } from "@/components/fin/FinUi";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { effectiveCidsText, MAX_JUSTIFICATION } from "@/lib/domain/examRequest";

export interface EditableBlock {
  key: string; templateId: string | null; title: string; requests: string; justification: string; cidsText: string; orientationsText: string; notes: string[]; ai: boolean;
  /** ajuste só deste exame: CID próprio, no lugar do CID do pedido */
  cidOwn?: boolean;
  /** justificativa mexida à mão: não é reescrita sem confirmar */
  edited?: boolean;
}

export function ExamBlockEditor({ block, orderCids = "", index, error, cidError, canRemove, onChange, onRemove }: {
  orderCids?: string; block: EditableBlock; index: number; error?: string; cidError?: string; canRemove: boolean; onChange: (b: EditableBlock) => void; onRemove: () => void;
}) {
  const id = `exam-${index}`;
  return (
    <section aria-label={block.title} className="min-w-0 space-y-3 rounded-md border p-3" data-testid="exam-block">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="break-words text-sm font-semibold">{index + 1}. {block.title}</h3>
          <p className="line-clamp-2 break-words text-xs text-muted-foreground">{block.requests}</p>
        </div>
        {canRemove ? <Button type="button" size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" aria-label={`Tirar do pedido: ${block.title}`} onClick={onRemove}><Trash2 className="h-4 w-4" aria-hidden /> Tirar</Button> : null}
      </div>
      <Field label={block.ai ? "Justificativa clínica (escrita pela IA, revise)" : "Justificativa clínica"} htmlFor={`${id}-just`} error={error}
        hint={`${block.justification.length}/${MAX_JUSTIFICATION} letras. Você pode editar à vontade.`}>
        <Textarea id={`${id}-just`} rows={6} value={block.justification} maxLength={MAX_JUSTIFICATION} onChange={(e) => onChange({ ...block, justification: e.target.value, edited: true })} />
      </Field>
      {block.notes.map((n) => <p key={n} className="rounded-md border border-warning/40 bg-warning/15 px-3 py-2 text-xs text-warning-foreground dark:text-warning" role="status">{n}</p>)}
      <details className="min-w-0 rounded-md border bg-muted/20 px-3 py-2">
        <summary className="flex min-h-10 cursor-pointer items-center text-sm font-medium">CID-10 e orientações</summary>
        <div className="mt-3 space-y-3">
          <Field label="CID-10, um por linha" htmlFor={`${id}-cid`} error={cidError} hint={!block.cidOwn && orderCids.trim() ? "Usando o CID do pedido. Se mudar aqui, vale só para este exame." : undefined}>
            <Textarea id={`${id}-cid`} rows={3} value={effectiveCidsText(block, orderCids)} onChange={(e) => onChange({ ...block, cidsText: e.target.value, cidOwn: true })} />
          </Field>
          {block.cidOwn && orderCids.trim() ? <Button type="button" variant="outline" className="min-h-10" onClick={() => onChange({ ...block, cidOwn: false })}>Voltar ao CID do pedido</Button> : null}
          <Field label="Orientações para realização, uma por linha" htmlFor={`${id}-ori`}><Textarea id={`${id}-ori`} rows={5} value={block.orientationsText} onChange={(e) => onChange({ ...block, orientationsText: e.target.value })} /></Field>
        </div>
      </details>
    </section>
  );
}
