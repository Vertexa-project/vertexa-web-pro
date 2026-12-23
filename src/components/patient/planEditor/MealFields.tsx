import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MAX_ALTERNATIVES, kcalWarning } from "@/lib/domain/mealOptions";
import { macrosText, missingNote, type Totals } from "@/lib/domain/planNutrition";
import { caloriesText, optionTotals, toKcal, type CalcSource, type MealForm, type OptionForm } from "./model";

/** Ao sair do campo mostra o número que será gravado; o que não é número fica à vista para corrigir. */
const kcalText = (v: string) => toKcal(v)?.toString() ?? v.trim();
export const badKcal = (v: string) => Boolean(v.trim()) && toKcal(v) === null;
export const kcalId = (meal: number, option: number | null) => `np-kcal-${meal}-${option ?? "base"}`;

function TableLine({ totals, label }: { totals: Totals; label: string }) {
  if (totals.items === 0) return null;
  const miss = missingNote(totals);
  return (
    <p className="break-words text-xs text-muted-foreground" data-testid="calc-line" aria-label={label}>
      Pela tabela: <span className="font-medium text-foreground">{Math.round(totals.kcal).toLocaleString("pt-BR")} kcal{miss ? " (parcial)" : ""}</span> · {macrosText(totals)}
      {miss ? <span className="block text-warning-foreground dark:text-warning">{miss}</span> : null}
    </p>
  );
}

interface Props {
  meal: MealForm;
  index: number;
  /** Campo de calorias desta refeição que impediu o salvar: o aviso fica junto dele. */
  kcalError: { option: number | null; message: string } | null;
  src: CalcSource;
  canRemove: boolean;
  onChange: (patch: Partial<MealForm>) => void;
  onRemove: () => void;
}

export function MealFields({ meal: m, index, kcalError, src, canRemove, onChange, onRemove }: Props) {
  const [noteOpen, setNoteOpen] = useState(false);
  const totals = optionTotals(m, m.id, 1, src);
  const kcal = caloriesText(m, totals);
  const hasKcalError = (j: number | null, value: string) => kcalError?.option === j && badKcal(value);
  const kcalMessage = (j: number | null, value: string) =>
    hasKcalError(j, value) ? <p id={`${kcalId(index, j)}-erro`} className="text-sm text-destructive" role="alert">{kcalError?.message}</p> : null;
  const patchOption = (j: number, patch: Partial<OptionForm>) => onChange({ options: m.options.map((o, k) => (k === j ? { ...o, ...patch } : o)) });

  return (
    <div className="space-y-3 rounded-lg border p-4" data-testid={m.complement ? "complement-block" : "meal-block"}>
      <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
        {m.complement ? null : (
          <Input className="w-24" value={m.time} onChange={(e) => onChange({ time: e.target.value })} placeholder="07:00" aria-label="Horário" />
        )}
        <Input
          className="order-first min-w-0 basis-full sm:order-none sm:basis-auto sm:flex-1"
          value={m.name}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder="Nome da refeição (ex.: Café da manhã)"
          aria-label={m.complement ? "Nome do complemento" : "Nome da refeição"}
        />
        <Input
          id={kcalId(index, null)}
          aria-describedby={hasKcalError(null, kcal) ? `${kcalId(index, null)}-erro` : undefined}
          inputMode="decimal"
          className="w-28"
          value={kcal}
          aria-invalid={badKcal(kcal) || undefined}
          onBlur={(e) => { if (m.calories != null) onChange({ calories: kcalText(e.target.value) }); }}
          onChange={(e) => onChange({ calories: e.target.value })}
          placeholder="kcal"
          aria-label="Calorias"
        />
        <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 text-muted-foreground hover:text-destructive" aria-label="Remover refeição" disabled={!canRemove} onClick={onRemove}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      {kcalMessage(null, kcal)}
      {m.complement ? <p className="text-xs text-muted-foreground">Sem horário. Entra na conta do dia.</p> : null}
      <Textarea
        value={m.items}
        onChange={(e) => onChange({ items: e.target.value, calories: null })}
        placeholder={"Itens (um por linha)\n2 ovos\n1 fatia de pão integral"}
        aria-label="Itens da refeição"
      />
      <TableLine totals={totals} label="Conta da refeição" />

      {m.options.map((o, j) => {
        const t = optionTotals(o, m.id, o.source, src);
        const value = caloriesText(o, t);
        const warn = kcalWarning(toKcal(kcal), toKcal(value));
        return (
          <div key={j} className="space-y-2 rounded-md border border-dashed p-3" data-testid="meal-option">
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-xs font-semibold text-muted-foreground">Opção {j + 2}</span>
              <Input
                id={kcalId(index, j)}
                aria-describedby={hasKcalError(j, value) ? `${kcalId(index, j)}-erro` : undefined}
                inputMode="decimal"
                className="w-28"
                value={value}
                aria-invalid={badKcal(value) || undefined}
                onBlur={(e) => { if (o.calories != null) patchOption(j, { calories: kcalText(e.target.value) }); }}
                onChange={(e) => patchOption(j, { calories: e.target.value })}
                placeholder="kcal"
                aria-label={`Calorias da opção ${j + 2}`}
              />
              <Button variant="ghost" size="icon" className="ml-auto h-10 w-10 shrink-0 text-muted-foreground hover:text-destructive" aria-label={`Remover opção ${j + 2}`} onClick={() => onChange({ options: m.options.filter((_, k) => k !== j) })}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
            {kcalMessage(j, value)}
            <Textarea value={o.items} onChange={(e) => patchOption(j, { items: e.target.value, calories: null })} placeholder="Itens da opção (um por linha)" aria-label={`Itens da opção ${j + 2}`} />
            <TableLine totals={t} label={`Conta da opção ${j + 2}`} />
            {warn ? <p className="text-xs text-diet" role="note">{warn}</p> : null}
          </div>
        );
      })}
      {noteOpen || m.notes ? (
        <Textarea value={m.notes} maxLength={500} onChange={(e) => onChange({ notes: e.target.value })} placeholder="Observação desta refeição (o paciente lê)" aria-label="Observação da refeição" />
      ) : null}
      <div className="flex flex-wrap gap-2">
        {m.options.length < MAX_ALTERNATIVES ? (
          <Button variant="ghost" size="sm" className="h-10" onClick={() => onChange({ options: [...m.options, { items: "", calories: null }] })}>
            <Plus className="h-4 w-4" />
            Adicionar opção de troca
          </Button>
        ) : null}
        {noteOpen || m.notes ? null : (
          <Button variant="ghost" size="sm" className="h-10" onClick={() => setNoteOpen(true)}>
            <Plus className="h-4 w-4" />
            Observação
          </Button>
        )}
      </div>
    </div>
  );
}
