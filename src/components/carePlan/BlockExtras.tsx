// O que só alguns módulos pedem: "visível ao paciente" nos diagnósticos e "Conferir" na leitura de exame.
import { Button } from "@/components/ui/button";
import { checkReading, readingChecks, toggleDiagnosis } from "@/lib/domain/carePlan/model";
import { mentionsHidden, hiddenPhrases } from "@/lib/domain/carePlan/rules";
import type { PlanContent, PlanSource } from "@/lib/domain/carePlan/types";
import { isoDateBRText } from "@/lib/domain/patientReminders";

interface Props { source: PlanSource; content: PlanContent; onChange: (c: PlanContent) => void }

export function DiagnosisChoices({ source, content, onChange }: Props) {
  const visible = hiddenPhrases(source.visibleHypotheses ?? []);
  const hidden = Array.from(new Set(source.hidden)).filter((h) => !visible.some((p) => mentionsHidden(h, [p])));
  return (
    <div className="space-y-2">
      {source.diagnoses.map((d) => (
        <label key={d.id} className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-primary" checked={content.visibleDx.includes(d.id)} onChange={(e) => onChange(toggleDiagnosis(content, d.id, e.target.checked))} />
          <span className="min-w-0 break-words">Visível ao paciente: {d.text}{d.cid ? ` (CID ${d.cid})` : ""}</span>
        </label>
      ))}
      {hidden.length ? (
        <div className="rounded-md border border-dashed p-2 text-xs text-muted-foreground">
          <p className="font-medium">Só para a equipe, fora do PDF (a visibilidade é marcada no fechamento da consulta):</p>
          <ul className="list-disc pl-4">{hidden.map((h) => <li key={h} className="break-words">{h}</li>)}</ul>
        </div>
      ) : null}
    </div>
  );
}

export function ExamChecks({ source, content, onChange, by }: Props & { by: string | null }) {
  return (
    <ul className="space-y-2">
      {readingChecks(source, content).map((r) => (
        <li key={r.docId} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
          <span className="min-w-0 break-words">{r.title}: lido automaticamente</span>
          {r.check ? (
            <span className="text-xs text-muted-foreground">Conferido{r.check.by ? ` por ${r.check.by}` : ""} em {isoDateBRText(r.check.at.slice(0, 10))}</span>
          ) : (
            <Button type="button" size="sm" onClick={() => onChange(checkReading(content, r.docId, r.mark, by, new Date().toISOString()))} aria-label={`Conferir a leitura do exame ${r.title}`}>Conferir</Button>
          )}
        </li>
      ))}
    </ul>
  );
}
