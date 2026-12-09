// Resumo por IA (#2576): mostra o resumo guardado (tópicos, fontes, quem gerou e quando) e o botão Gerar/Atualizar. Usado na pré-consulta e no retorno.
import { RefreshCw, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { generatedLine, groupByDate, modeLabel, usedSourceLabels, type AiSummaryRow } from "@/lib/domain/aiSummary";

interface Props {
  title: string;
  summary: AiSummaryRow;
  generating: boolean;
  onRefresh: () => void;
  withDates?: boolean;
}

export function AiSummaryView({ title, summary, generating, onRefresh, withDates = false }: Props) {
  const groups = withDates ? groupByDate(summary.content.bullets) : [{ date: null, items: summary.content.bullets }];
  const sources = usedSourceLabels(summary);
  const notes = summary.content.notes ?? [];
  return (
    <section aria-label={title} className="min-w-0 rounded-lg border border-primary/30 bg-primary/5 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Sparkles className="h-4 w-4 shrink-0 text-primary-ink" aria-hidden />
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <Badge tone={summary.mode === "openai" ? "primary" : "muted"}>{modeLabel(summary.mode)}</Badge>
        <Button size="sm" variant="outline" className="ml-auto" onClick={onRefresh} disabled={generating}>
          <RefreshCw className={`h-4 w-4 ${generating ? "animate-spin" : ""}`} aria-hidden />
          {generating ? "Atualizando…" : "Atualizar resumo"}
        </Button>
      </div>
      <p className="mb-2 text-xs text-muted-foreground">{generatedLine(summary)}</p>
      {summary.stale ? (
        <p role="status" className="mb-2 rounded-md border border-warning/40 bg-warning/15 px-2 py-1 text-xs font-medium text-warning-foreground dark:text-warning">
          Há informação nova desde que este resumo foi gerado. Atualize para incluir.
        </p>
      ) : null}
      <div className="space-y-2">
        {groups.map((g, i) => (
          <div key={`${g.date ?? "sem-data"}-${i}`}>
            {withDates && g.date ? <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.date}</h4> : null}
            <ul className="space-y-1 text-sm text-foreground">
              {g.items.map((b, j) => (
                <li key={`${b.topic}-${j}`} className="break-words">
                  <span className="font-semibold">{b.topic}:</span> {b.text}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {notes.length > 0 ? (
        <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
          {notes.map((n) => <li key={n} className="break-words">{n}</li>)}
        </ul>
      ) : null}
      {sources.length > 0 ? <p className="mt-2 break-words text-xs text-muted-foreground">Fontes usadas: {sources.join(" · ")}</p> : null}
      <p className="mt-1 text-xs text-muted-foreground">
        {summary.mode === "openai"
          ? "Resumo de apoio feito por IA só com o que está registrado. Confira nas informações originais; não é diagnóstico."
          : "Modo demonstração: montado só com o que está registrado, sem interpretação de IA. Não é diagnóstico."}
      </p>
    </section>
  );
}
