// As 2 sugestões de mobilidade do dia, tiradas da tabela fixa (Quadro #3428, C08). Quem decide é o profissional.
import { Plus } from "lucide-react";

import { ExerciseMedia } from "@/components/exercise/ExerciseMedia";
import { Button } from "@/components/ui/button";
import { NOT_REVIEWED, type MobilitySuggestion } from "@/lib/domain/mobilitySuggest";
import { isoDateBRText } from "@/lib/domain/patientReminders";
import { todayIsoBR } from "@/lib/domain/stockMoves";

export function MobilityBox({ items, disabled, onAdd, onApprove, approving, approveError }: {
  items: MobilitySuggestion[]; disabled: boolean; onAdd: (s: MobilitySuggestion) => void;
  /** Só para médico(a): marca a tabela destes músculos como revisada. */
  onApprove?: (muscles: string[]) => void; approving?: boolean; approveError?: boolean;
}) {
  if (items.length === 0) return null;
  const pending = [...new Set(items.filter((s) => !s.review).map((s) => s.muscle))];
  const review = items.find((s) => s.review)?.review;
  return (
    <section data-testid="mobilidade-sugerida" aria-label="Mobilidade sugerida" className="space-y-2 rounded-xl border bg-muted/30 p-3">
      <h4 className="text-sm font-semibold text-foreground">Mobilidade sugerida</h4>
      <p className="text-xs text-muted-foreground">
        {pending.length ? NOT_REVIEWED : review ? `Revisada por ${review.reviewed_by_name} em ${isoDateBRText(todayIsoBR(new Date(review.reviewed_at)))}.` : ""}
      </p>
      <ul className="space-y-2">
        {items.map((s) => (
          <li key={s.item.id} className="flex min-w-0 items-center gap-2">
            <ExerciseMedia item={s.item} zoom className="h-10 w-12 shrink-0 rounded-md" />
            <span className="min-w-0 flex-1 break-words text-sm text-foreground">{s.item.name}<span className="block text-xs text-muted-foreground">{s.muscle}</span></span>
            <Button type="button" variant="outline" className="shrink-0" disabled={disabled} aria-label={`Adicionar ${s.item.name}`} onClick={() => onAdd(s)}>
              <Plus className="h-4 w-4" aria-hidden />
              Adicionar
            </Button>
          </li>
        ))}
      </ul>
      {onApprove && pending.length ? (
        <Button type="button" variant="ghost" className="h-auto min-h-10 whitespace-normal" disabled={approving} onClick={() => onApprove(pending)}>
          Revisei e aprovo para {pending.join(" e ")}
        </Button>
      ) : null}
      {approveError ? <p role="alert" className="text-xs text-destructive">Não foi possível registrar a revisão. Tente de novo.</p> : null}
    </section>
  );
}
