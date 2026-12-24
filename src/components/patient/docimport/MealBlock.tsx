// Bloco de uma refeição na Conferência do plano alimentar (Quadro #2680): botão "Conferir bloco" (só os itens sem alerta), contador
// "8 de 10 conferidos", bloco conferido recolhido e verde com "Desfazer" e o log "Conferido por … às 17:42".
import { CheckCircle2, Undo2 } from "lucide-react";

import { FieldBox, type FieldBoxProps } from "./ConferenceFields";
import { FoodLink } from "./FoodLink";
import { Button } from "@/components/ui/button";
import { blockStats, checkBlock, clockTime, undoBlock } from "@/lib/domain/docBlocks";
import type { ReadField } from "@/lib/domain/docImport";
import type { ReadGroup } from "../../../../supabase/functions/_shared/docread/types";
import { cn } from "@/lib/utils";

type Common = Pick<FieldBoxProps, "kind" | "result" | "state" | "today" | "disabled" | "onChange">;

export function MealBlock({ meal, options, common, reviewer, onFocusField }: {
  meal: ReadGroup;
  options: ReadGroup[];
  common: Common;
  /** Nome de quem está conferindo (aparece no log do bloco). */
  reviewer: string;
  onFocusField?: (f: ReadField) => void;
}) {
  const { result, state, today, disabled, onChange } = common;
  const s = blockStats(result, state, meal.id, today);
  const pressed = Boolean(s.log);
  const optCount = meal.option === 1 ? 1 + options.length : 0;

  const part = (g: ReadGroup, isOption: boolean) => (
    <div key={g.id} data-testid={isOption ? "conf-opcao" : undefined} aria-label={g.subtitle ? `${g.title} · ${g.subtitle}` : g.title} className={cn("space-y-2", isOption && "border-l-2 border-primary/30 pl-3")}>
      {isOption || g.subtitle ? (
        <h5 className="text-sm font-semibold text-foreground">
          {isOption ? g.title : null}
          {g.subtitle ? <span className={cn(isOption && "font-normal text-muted-foreground")}>{isOption ? " · " : ""}{g.subtitle}</span> : null}
        </h5>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-2">
        {result.fields.filter((f) => f.group === g.id).map((f) => (
          <div key={f.key} className={(state.values[f.key] ?? "").length > 22 ? "min-w-0 sm:col-span-2" : "min-w-0"}>
            <FieldBox {...common} field={f} label={f.label} onFocusField={onFocusField} />
            <FoodLink fieldKey={f.key} name={f.label} state={state} disabled={disabled} onChange={onChange} />
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <section
      aria-label={meal.subtitle ? `${meal.title} · ${meal.subtitle}` : meal.title}
      data-testid="conf-refeicao"
      data-bloco={s.checked ? "conferido" : "aberto"}
      className={cn("min-w-0 space-y-2 rounded-md border p-3", s.checked ? "border-success/50 bg-success/10" : "border-border")}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h4 className="min-w-0 text-sm font-semibold text-foreground">
          {s.checked ? <CheckCircle2 className="mr-1 inline h-4 w-4 text-success" aria-hidden /> : null}
          {meal.title}
        </h4>
        {state.typed ? null : <div className="flex flex-wrap items-center gap-2">
          <span data-testid={`bloco-contador-${meal.id}`} className={cn("text-xs", s.checked ? "font-medium text-success" : "text-muted-foreground")}>
            {s.done} de {s.total} conferidos
          </span>
          {s.checked ? (
            <Button type="button" variant="outline" disabled={disabled} aria-label={`Desfazer a conferência: ${meal.title}`} onClick={() => onChange(undoBlock(result, state, meal.id))}>
              <Undo2 className="h-3.5 w-3.5" aria-hidden />
              Desfazer
            </Button>
          ) : (
            <Button type="button" variant="outline" disabled={disabled || s.total === 0} aria-label={`Conferir bloco: ${meal.title}`}
              onClick={() => onChange(checkBlock(result, state, meal.id, reviewer, new Date().toISOString(), today))}>
              Conferir bloco
            </Button>
          )}
        </div>}
      </div>
      {s.checked && s.log ? (
        <p data-testid={`bloco-log-${meal.id}`} className="text-xs text-success">Conferido por {s.log.by} às {clockTime(s.log.at)}</p>
      ) : (
        <>
          {pressed && s.alerts > 0 ? (
            <p role="status" data-testid={`bloco-alertas-${meal.id}`} className="text-xs text-destructive">
              {s.alerts} {s.alerts === 1 ? "item em alerta ficou aberto" : "itens em alerta ficaram abertos"}: resolva {s.alerts === 1 ? "esse item" : "esses itens"} um a um para fechar o bloco.
            </p>
          ) : null}
          {optCount > 1 ? (
            <p className="text-xs text-muted-foreground">{optCount} opções nesta refeição: o paciente segue uma delas, e as calorias não se somam.</p>
          ) : null}
          {part(meal, false)}
          {options.map((o) => part(o, true))}
        </>
      )}
    </section>
  );
}
