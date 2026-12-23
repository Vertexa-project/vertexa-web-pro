import { useEffect, useRef, useState } from "react";
import { Check, FileText, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { DraftAction, DraftView } from "@/lib/domain/vertexaAi";
import { draftText, draftUseLabel } from "@/lib/domain/vertexaAi";
import { cn } from "@/lib/utils";

const STATUS_TEXT: Record<DraftView["status"], string> = {
  rascunho: "Rascunho · nada foi salvo",
  em_revisao: "Em revisão · nada foi salvo",
  usado: "Entregue a você · nada foi salvo pela IA",
  descartado: "Descartado · nada foi salvo",
};

/**
 * CartaoRascunho: todo resultado da IA vem aqui, como RASCUNHO. Revisar / Usar / Descartar.
 * "Usar" entrega o texto (campo de resposta ou área de transferência); quem salva ou envia é o profissional.
 * Cada campo traz a fonte; dado incerto vai em laranja.
 */
export function DraftCard({
  view,
  onAction,
}: {
  view: DraftView;
  onAction: (action: DraftAction, editedText?: string) => void;
}) {
  const { draft, status } = view;
  const [text, setText] = useState(view.text);
  const closed = status === "usado" || status === "descartado";
  const isMessage = draft.kind === "mensagem";
  const editing = status === "em_revisao";
  // Resumo e lista mostram os campos com a fonte; em revisão, ou depois de mudar o texto, mostram o texto que será copiado.
  const showText = isMessage || editing || view.text !== draftText(draft);
  const copiedRef = useRef<HTMLParagraphElement>(null);
  const copied = status === "usado" && draft.kind !== "mensagem";
  useEffect(() => {
    // A confirmação fica onde estava o botão e entra na área visível do chat (achado D114).
    if (copied) copiedRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [copied]);

  return (
    <div className={cn("mt-2 rounded-lg border bg-card p-3 text-sm", status === "descartado" ? "opacity-60" : "border-warning/50")}>
      {/* Título inteiro numa linha própria; o selo desce (achado D270). */}
      <div className="flex items-start gap-2">
        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <p className="min-w-0 flex-1 break-words font-semibold text-foreground">{draft.title}</p>
      </div>
      <span className="mt-1 inline-block max-w-full rounded-full bg-warning/15 px-2 py-0.5 text-xs font-medium text-primary-ink">
        {STATUS_TEXT[status]}
      </span>

      {draft.fields.length > 0 && !showText ? (
        <dl className="mt-2 space-y-1.5">
          {draft.fields.map((f) => (
            <div key={`${f.label}:${f.value}`} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{f.label}</dt>
              <dd className="break-words">
                <span className={cn("font-medium", f.uncertain ? "text-primary-ink" : "text-foreground")}>
                  {f.value}
                </span>
                {f.uncertain ? <span className="ml-1 text-xs text-primary-ink">· conferir</span> : null}
                <span className="ml-1 text-xs text-muted-foreground">fonte: {f.source}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {showText ? (
        editing ? (
          <Textarea className={cn("mt-2", isMessage ? "min-h-24" : "min-h-48")} value={text} onChange={(e) => setText(e.target.value)} aria-label="Texto do rascunho" />
        ) : (
          <p className="mt-2 whitespace-pre-line break-words rounded-md bg-muted p-2 text-foreground">{isMessage ? `“${view.text}”` : view.text}</p>
        )
      ) : null}

      {copied ? (
        <p
          ref={copiedRef}
          role="status"
          data-testid="draft-copiado"
          className="mt-3 flex items-center gap-1.5 rounded-md bg-success/10 px-2 py-1.5 text-sm font-medium text-success"
        >
          <Check className="h-4 w-4 shrink-0" aria-hidden />
          Copiado para a área de transferência. Cole onde quiser.
        </p>
      ) : null}

      {!closed ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {status === "rascunho" ? (
            <Button size="sm" variant="outline" onClick={() => onAction("revisar")}>
              Revisar
            </Button>
          ) : null}
          <Button size="sm" onClick={() => onAction("usar", status === "em_revisao" ? text : undefined)}>
            <Check className="h-4 w-4" aria-hidden />
            {draftUseLabel(draft)}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onAction("descartar")}>
            <Trash2 className="h-4 w-4" aria-hidden />
            Descartar
          </Button>
        </div>
      ) : null}
    </div>
  );
}
