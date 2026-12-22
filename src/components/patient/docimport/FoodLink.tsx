// Alimento fora da biblioteca: mostra o mais parecido e espera a resposta do profissional (nunca troca sozinho).
import { NativeSelect } from "@/components/fin/FinUi";
import { LINK_NONE, type ConferenceState } from "@/lib/domain/docImport";
import { foodPending, setFoodLink } from "@/lib/domain/docFoodLinks";
import { cn } from "@/lib/utils";

export function FoodLink({ fieldKey, name, state, disabled, onChange }: {
  fieldKey: string; name: string; state: ConferenceState; disabled: boolean; onChange: (n: ConferenceState) => void;
}) {
  const options = state.foods?.outside[fieldKey];
  if (!options) return null;
  if (!options.length) return <p data-testid={`food-${fieldKey}`} className="mt-1 text-xs text-muted-foreground">Não achei «{name}» na biblioteca. Fica como no documento, sem calorias calculadas.</p>;
  const pending = foodPending(state, fieldKey);
  const id = `food-${fieldKey}`;
  return (
    <div data-testid={id} data-state={pending ? "pending" : "answered"} className="mt-1 min-w-0 space-y-1">
      <label htmlFor={id} className={cn("block break-words text-xs", pending ? "font-semibold text-primary-ink" : "text-muted-foreground")}>
        «{name}» não está na biblioteca. Parecido: {options[0].name}.
      </label>
      <NativeSelect id={id} className={cn("text-xs", pending && "border-primary")} disabled={disabled} value={state.foodLinks?.[fieldKey] ?? ""} onChange={(e) => onChange(setFoodLink(state, fieldKey, e.target.value))}>
        <option value="">Escolha…</option>
        <option value={LINK_NONE}>Manter como no documento</option>
        {options.map((o) => <option key={o.id} value={o.id}>Usar {o.name}</option>)}
      </NativeSelect>
    </div>
  );
}
