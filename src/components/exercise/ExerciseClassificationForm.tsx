import { useState } from "react";

import { Button } from "@/components/ui/button";
import { classificationErrorMessage, type ClassificationInput } from "@/lib/api/exerciseLibrary";
import { useUpdateExerciseClassification } from "@/hooks/useExerciseClassification";
import type { ExerciseLibraryItem } from "@/lib/domain/exerciseLibrary";
import {
  EQUIPMENT, EQUIPMENT_LABEL, MOBILITY_REGIONS, MODALITIES, MODALITY_LABEL, MOVEMENT_PATTERNS, PATTERN_LABEL, REGION_LABEL,
  type Equipment, type MobilityRegion, type Modality, type MovementPattern,
} from "@/lib/domain/exerciseTaxonomy";
import { MUSCLE_KEYS, MUSCLE_LABEL, type MuscleKey } from "@/lib/domain/muscles";
import { cn } from "@/lib/utils";

const SELECT = "h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

function Chips<T extends string>({ legend, options, labels, value, onToggle, max }: { legend: string; options: readonly T[]; labels: Record<T, string>; value: T[]; onToggle: (k: T) => void; max?: number }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-xs font-medium text-muted-foreground">{legend}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((k) => {
          const on = value.includes(k);
          const blocked = !on && max != null && value.length >= max;
          return (
            <label key={k} className={cn("cursor-pointer rounded-full border px-2.5 py-1 text-xs", on ? "border-primary bg-primary/10 text-foreground" : "border-border bg-card text-muted-foreground", blocked && "cursor-not-allowed opacity-50")}>
              <input type="checkbox" className="sr-only" checked={on} disabled={blocked} onChange={() => onToggle(k)} />
              {labels[k]}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

const toggle = <T,>(list: T[], k: T) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);

/** Edita a classificação de UM exercício. Salvar sobe a versão; treinos e sessões já registrados não mudam. */
export function ExerciseClassificationForm({ item, onDone, onCancel }: { item: ExerciseLibraryItem; onDone: (message: string) => void; onCancel: () => void }) {
  const [modality, setModality] = useState<Modality | "">(item.modality ?? "");
  const [primary, setPrimary] = useState<MuscleKey | "">(item.primaryMuscle ?? "");
  const [secondary, setSecondary] = useState<MuscleKey[]>(item.secondaryMuscles);
  const [equipment, setEquipment] = useState<Equipment | "">(item.equipment ?? "");
  const [pattern, setPattern] = useState<MovementPattern | "">(item.movementPattern ?? "");
  const [regions, setRegions] = useState<MobilityRegion[]>(item.mobilityRegions);
  const save = useUpdateExerciseClassification();

  const submit = () => {
    const input: ClassificationInput = {
      id: item.id, modality: modality || null, primaryMuscle: primary || null, secondaryMuscles: secondary.filter((m) => m !== primary),
      equipment: equipment || null, movementPattern: pattern || null, mobilityRegions: regions,
    };
    save.mutate(input, {
      onSuccess: (r) => onDone(r.changed ? `Classificação salva. Versão ${r.version}${r.status === "pendente" ? " — ainda pendente de classificação." : "."}` : "Nada mudou; a versão continua a mesma."),
    });
  };

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }} aria-label={`Classificar ${item.name}`}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Modalidade
          <select className={SELECT} value={modality} onChange={(e) => setModality(e.target.value as Modality | "")}>
            <option value="">Pendente de classificação</option>
            {MODALITIES.map((m) => <option key={m} value={m}>{MODALITY_LABEL[m]}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Músculo primário
          <select className={SELECT} value={primary} onChange={(e) => setPrimary(e.target.value as MuscleKey | "")}>
            <option value="">Nenhum</option>
            {MUSCLE_KEYS.map((m) => <option key={m} value={m}>{MUSCLE_LABEL[m]}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Equipamento
          <select className={SELECT} value={equipment} onChange={(e) => setEquipment(e.target.value as Equipment | "")}>
            <option value="">Pendente de classificação</option>
            {EQUIPMENT.map((m) => <option key={m} value={m}>{EQUIPMENT_LABEL[m]}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Padrão de movimento
          <select className={SELECT} value={pattern} onChange={(e) => setPattern(e.target.value as MovementPattern | "")}>
            <option value="">Pendente de classificação</option>
            {MOVEMENT_PATTERNS.map((m) => <option key={m} value={m}>{PATTERN_LABEL[m]}</option>)}
          </select>
        </label>
      </div>
      <Chips legend="Músculos secundários (até 5)" options={MUSCLE_KEYS.filter((m) => m !== primary)} labels={MUSCLE_LABEL} value={secondary} onToggle={(k) => setSecondary(toggle(secondary, k))} max={5} />
      <Chips legend="Região de mobilidade (até 3)" options={MOBILITY_REGIONS} labels={REGION_LABEL} value={regions} onToggle={(k) => setRegions(toggle(regions, k))} max={3} />
      <p className="text-xs text-muted-foreground">Editar sobe a versão do exercício. Treinos e sessões já registrados continuam com a versão que o paciente viu.</p>
      {save.isError ? <p role="alert" className="text-sm text-destructive">{classificationErrorMessage(save.error)}</p> : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={save.isPending}>Cancelar</Button>
        <Button type="submit" disabled={save.isPending}>{save.isPending ? "Salvando…" : "Salvar classificação"}</Button>
      </div>
    </form>
  );
}
