// Campos da Conferência (um valor lido, com motivo, alternativas, "Conferido" e fonte) — usados pelo painel e pelo bloco de refeição.
import { Badge } from "@/components/ui/badge";
import { NativeSelect } from "@/components/fin/FinUi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  emptyDietItem, fieldError, markChecked, pickOption, setFieldValue,
  type ConferenceState, type DocKind, type DocReadResult, type ReadField,
} from "@/lib/domain/docImport";
import { cn } from "@/lib/utils";

export const SUB_LABEL: Record<string, string> = {
  sets: "Séries", reps: "Repetições", repsmax: "Repetições até", rir: "RIR", rirmax: "RIR até", restmax: "Descanso até (s)", load: "Carga (kg)", rest: "Descanso (s)", note: "Observação",
  tipo: "Tipo", min: "Tempo (min)", sec: "Tempo (s)", km: "Distância (km)", intensity: "Intensidade", hr: "Freq. cardíaca (bpm)", region: "Região do corpo",
  freq: "Vezes por semana", name: "Texto do documento",
};

export interface FieldBoxProps {
  kind: DocKind;
  result: DocReadResult;
  state: ConferenceState;
  field: ReadField;
  today: string;
  label: string;
  disabled: boolean;
  onChange: (n: ConferenceState) => void;
  compact?: boolean;
  /** Clicar ou entrar no campo leva o documento à página de onde ele foi lido (Quadro #2680). */
  onFocusField?: (f: ReadField) => void;
}

/** Detalhes de um campo: motivo, alternativas, "Conferido" e fonte (página/trecho). */
export function FieldExtras({ kind, result, state, field, today, label, disabled, onChange, showSource = true }: Omit<FieldBoxProps, "compact"> & { showSource?: boolean }) {
  const pending = (field.uncertain && !state.checked[field.key]) || emptyDietItem(kind, state, field.key);
  const err = fieldError(kind, field, state, today);
  const value = state.values[field.key] ?? "";
  const id = `conf-${field.key}`;
  return (
    <div id={`${id}-info`} className="mt-1.5 space-y-1">
      {pending ? <p className="text-xs text-primary-ink">{label ? `${label}: ` : ""}{field.reason ?? "Preencha a quantidade."}</p> : null}
      {err && value.trim() !== "" ? (
        <p className="text-xs text-destructive" role="alert">
          {err}
        </p>
      ) : null}
      {field.options && pending ? (
        <div className="flex flex-wrap gap-1.5" aria-label={`Valores lidos para ${label}`}>
          {field.options.map((o) => (
            <button
              key={o}
              type="button"
              disabled={disabled}
              onClick={() => onChange(pickOption(kind, result, state, field.key, o, today))}
              className="rounded-full border border-primary/50 px-2.5 py-0.5 text-xs font-medium text-primary-ink hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {o}
            </button>
          ))}
        </div>
      ) : null}
      {pending ? (
        <Button type="button" size="sm" variant="outline" aria-label={`Conferido, está certo: ${label}`} disabled={disabled || Boolean(err) || (field.required && value.trim() === "") || emptyDietItem(kind, state, field.key)} onClick={() => onChange(markChecked(kind, result, state, field.key, today))}>
          Conferido, está certo
        </Button>
      ) : null}
      {showSource ? (
        field.source ? (
          <p className="break-words text-xs text-muted-foreground">
            Fonte: {field.page ? `página ${field.page} · ` : ""}«{field.source}»
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">{field.value == null ? "Não encontrado no documento." : "Sem trecho de origem."}</p>
        )
      ) : null}
    </div>
  );
}


/** Campo de escolha fechada (tipo do item, região do corpo). Escolher já conta como conferido. */
export function ChoiceBox({ field, label, options, placeholder, common, today }: {
  field: ReadField; label: string; options: Array<[string, string]>; placeholder: string; today: string;
  common: Pick<FieldBoxProps, "kind" | "result" | "state" | "disabled" | "onChange">;
}) {
  const { kind, result, state, disabled, onChange } = common;
  const pending = field.uncertain && !state.checked[field.key];
  const value = state.values[field.key] ?? "";
  const id = `conf-${field.key}`;
  return (
    <div data-testid={`field-${field.key}`} data-uncertain={pending ? "true" : "false"} className={cn("min-w-0 rounded-md border p-2", pending ? "border-primary bg-primary/5" : "border-border")}>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <label htmlFor={id} className={cn("text-xs font-medium", pending ? "text-primary-ink" : "text-foreground")}>{label}</label>
        {pending ? <span className="text-xs font-semibold text-primary-ink">conferir</span> : null}
      </div>
      <NativeSelect id={id} className="mt-1.5 h-9 text-xs" disabled={disabled} value={value} onChange={(e) => onChange(pickOption(kind, result, state, field.key, e.target.value, today))}>
        {value === "" || !options.some(([v]) => v === value) ? <option value="">{placeholder}</option> : null}
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </NativeSelect>
      {pending && field.reason ? <p className="mt-1 text-xs text-primary-ink">{field.reason}</p> : null}
      {pending && value !== "" && options.some(([v]) => v === value) ? (
        <Button type="button" size="sm" variant="outline" className="mt-1.5" aria-label={`Conferido, está certo: ${label}`} disabled={disabled}
          onClick={() => onChange(markChecked(kind, result, state, field.key, today))}>
          Conferido, está certo
        </Button>
      ) : null}
    </div>
  );
}

/** Um campo: valor editável, fonte (página/trecho) e, se incerto, laranja + "conferir" até o profissional confirmar. */
export function FieldBox(props: FieldBoxProps) {
  const { kind, result, state, field, today, label, disabled, onChange, compact, onFocusField } = props;
  const pending = (field.uncertain && !state.checked[field.key]) || emptyDietItem(kind, state, field.key);
  const done = ((field.uncertain && state.checked[field.key]) || state.reviewed?.[field.key]) && !emptyDietItem(kind, state, field.key);
  const err = fieldError(kind, field, state, today);
  const id = `conf-${field.key}`;
  const value = state.values[field.key] ?? "";
  return (
    <div
      onFocusCapture={onFocusField ? () => onFocusField(field) : undefined}
      onClick={onFocusField ? () => onFocusField(field) : undefined}
      data-testid={`field-${field.key}`}
      data-uncertain={pending ? "true" : "false"}
      className={cn("min-w-0 rounded-md border p-3", compact && "p-2", pending ? "border-primary bg-primary/5" : "border-border")}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <label htmlFor={id} className={cn("text-sm font-medium", compact && "text-xs", pending ? "text-primary-ink" : "text-foreground")}>
          {label}
          {field.unit && !compact ? <span className="font-normal text-muted-foreground"> ({field.unit})</span> : null}
        </label>
        {pending ? <span className="text-xs font-semibold text-primary-ink">conferir</span> : null}
        {done ? <Badge tone="success">conferido</Badge> : null}
      </div>
      <Input
        id={id}
        value={value}
        disabled={disabled}
        inputMode={field.options || /(time|data|note)$/.test(field.key) ? "text" : "decimal"}
        aria-invalid={err ? true : undefined}
        aria-describedby={`${id}-info`}
        className={cn("mt-1.5 h-9", compact && "px-2", pending && "border-primary")}
        onChange={(e) => onChange(setFieldValue(result, state, field.key, e.target.value))}
      />
      {compact ? null : <FieldExtras {...props} />}
    </div>
  );
}

