// Coluna 2: o conteúdo de um módulo, a fonte dele e a edição marcada.
import { useState } from "react";
import { Check, Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { Block } from "@/lib/domain/carePlan/model";
import { isoDateBRText } from "@/lib/domain/patientReminders";

interface Props {
  block: Block;
  /** null volta para o texto da fonte. */
  onText: (text: string | null) => void;
  onKeep: () => void;
  onOpenSource: (() => void) | null;
  children?: React.ReactNode;
}

export function BlockCard({ block, onText, onKeep, onOpenSource, children }: Props) {
  const [editing, setEditing] = useState(false);
  // o que está sendo digitado: linha nova ainda vazia é "igual à fonte" e, sem isto, o Enter sumia
  const [typing, setTyping] = useState<string | null>(null);
  const stop = () => { setEditing(false); setTyping(null); };
  const { def, edited } = block;
  const id = `plano-txt-${def.key}`;
  const problems = [
    ...block.doseHits.map((l) => `Confira a dose: "${l}". Ela não está na prescrição registrada. Corrija o texto ou cadastre a prescrição.`),
    ...block.hiddenHits.map((l) => `Fora do PDF, por citar hipótese oculta: "${l}".`),
  ];
  return (
    <Card data-testid={`plano-bloco-${def.key}`}>
      <CardHeader className="space-y-1 pb-2">
        <CardTitle className="text-base">{def.title}</CardTitle>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>Fonte: {def.source}</span>
          {onOpenSource ? <button type="button" className="min-h-6 underline underline-offset-2" onClick={onOpenSource} aria-label={`Editar na origem: ${def.title}`}>Editar na origem</button> : null}
          {edited ? (
            <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">
              Editado à mão{edited.by ? ` por ${edited.by}` : ""}{edited.at ? ` em ${isoDateBRText(edited.at.slice(0, 10))}` : ""}
            </span>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {block.stale ? (
          <div role="status" className="space-y-2 rounded-md border border-warning/40 bg-warning/15 p-2 text-sm">
            <p>A fonte mudou depois da sua edição. O seu texto foi mantido.</p>
            {block.auto.length ? <p className="whitespace-pre-line break-words text-xs">Agora a fonte diz:{"\n"}{block.auto.join("\n")}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={onKeep} aria-label={`Manter meu texto em ${def.title}`}>Manter meu texto</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => { onText(null); stop(); }} aria-label={`Usar o texto da fonte em ${def.title}`}>Usar o da fonte</Button>
            </div>
          </div>
        ) : null}
        {problems.map((p) => <p key={p} role="alert" className="break-words text-sm text-destructive">{p}</p>)}
        {editing ? (
          <div className="space-y-1">
            <Label htmlFor={id} className="text-xs text-muted-foreground">Texto de {def.title} (uma linha por item)</Label>
            <Textarea id={id} autoFocus rows={Math.min(12, Math.max(4, block.lines.length + 2))} value={typing ?? edited?.text ?? block.auto.join("\n")} onChange={(e) => { setTyping(e.target.value); onText(e.target.value); }} />
          </div>
        ) : block.lines.length ? (
          <ul className="list-disc space-y-1 pl-5 text-sm">{block.lines.map((l, i) => <li key={i} className="break-words">{l}</li>)}</ul>
        ) : (
          <p className="text-sm text-muted-foreground">{def.tab === null && def.key !== "rotina" ? "Sem texto. Escreva o que deve ir no plano." : "Nada registrado. No PDF sai só a linha 'não registrado'."}</p>
        )}
        {children}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => (editing ? stop() : setEditing(true))} aria-label={`${editing ? "Concluir a edição de" : "Editar o texto de"} ${def.title}`}>
            {editing ? <Check className="h-4 w-4" aria-hidden /> : <Pencil className="h-4 w-4" aria-hidden />}
            {editing ? "Concluir" : "Editar texto"}
          </Button>
          {edited && !block.stale ? (
            <Button type="button" size="sm" variant="ghost" onClick={() => { onText(null); stop(); }} aria-label={`Voltar ao texto da fonte em ${def.title}`}>Voltar ao texto da fonte</Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
