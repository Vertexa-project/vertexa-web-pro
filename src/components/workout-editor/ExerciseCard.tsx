import { CopyPlus, GripVertical, Trash2 } from "lucide-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { ExerciseMedia } from "@/components/exercise/ExerciseMedia";
import { cn } from "@/lib/utils";
import { effortParts, effortValue, type EffortKind } from "@/lib/domain/effort";
import {
  EQUIPMENT_CHIPS, MUSCLE_GROUPS, SET_TYPE_LABEL, TECHNIQUE_LABEL, addSetRow, muscleKeyOfGroup, patchSetRow, removeSetRow, swapVariation, type EditorExercise, type EditorItem, type EquipmentPt, type MuscleGroupPt, type SetType, type Technique,
} from "@/lib/domain/workoutEditor";

const TONE: Record<SetType, string> = {
  warmup: "bg-water/10 text-water dark:text-water",
  working: "bg-muted text-foreground",
  last: "bg-destructive/10 text-destructive",
};
const SET_TYPES: SetType[] = ["warmup", "working", "last"];
const numberInput = "h-6 rounded bg-foreground/10 text-center text-xs font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring";

interface Props {
  ex: EditorExercise;
  item: EditorItem | null;
  /** Máquinas/variações do mesmo grupo na biblioteca. */
  variations?: EditorItem[];
  onChange: (next: EditorExercise) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  invalid?: boolean;
  nameRef?: (el: HTMLInputElement | null) => void;
}

export function ExerciseCard({ ex, item, variations = [], onChange, onDuplicate, onRemove, invalid, nameRef }: Props) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: ex.key });
  const free = ex.libraryId == null;
  const label = ex.name.trim() || "exercício";
  const effort = effortParts(ex.rir);
  return (
    <div
      ref={setNodeRef}
      data-testid="exercise-card"
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("flex flex-col gap-2.5 rounded-xl border bg-card p-3", free && "border-dashed border-warning/60", isDragging && "relative z-10 opacity-80 shadow-lg")}
    >
      <div className="flex flex-wrap items-center gap-2">
        <button ref={setActivatorNodeRef} type="button" aria-label={`Reordenar ${label} (arraste, ou use espaço e as setas)`} className="cursor-grab touch-none rounded p-1 text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" {...attributes} {...listeners}>
          <GripVertical className="h-4 w-4" aria-hidden />
        </button>
        {item ? <ExerciseMedia item={item} zoom className="h-9 w-9 shrink-0 rounded-md" /> : <span className="h-9 w-9 shrink-0 rounded-md border border-dashed border-border" aria-hidden />}
        {free ? (
          <input
            ref={nameRef}
            value={ex.name}
            onChange={(e) => onChange({ ...ex, name: e.target.value })}
            placeholder="Nome do exercício"
            aria-label="Nome do exercício"
            aria-invalid={invalid || undefined}
            className="h-9 min-w-[10rem] flex-1 rounded-md border border-input bg-background px-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        ) : (
          <span className="min-w-0 flex-1 truncate text-[14.5px] font-semibold text-foreground">{ex.name}</span>
        )}
        {free ? (
          <>
            <span data-testid="typed-badge" className="shrink-0 rounded bg-warning/15 px-2 py-0.5 text-[11.5px] font-medium text-warning-foreground">Digitado</span>
            <select
              aria-label="Grupo muscular"
              value={ex.group ?? ""}
              onChange={(e) => { const g = (e.target.value || null) as MuscleGroupPt | null; onChange({ ...ex, group: g, muscleKeys: muscleKeyOfGroup(g) }); }}
              className="h-8 shrink-0 rounded-md border border-input bg-background px-1 text-xs"
            >
              <option value="">Grupo…</option>
              {MUSCLE_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <select
              aria-label="Equipamento"
              value={ex.equipment ?? ""}
              onChange={(e) => onChange({ ...ex, equipment: (e.target.value || null) as EquipmentPt | null })}
              className="h-8 shrink-0 rounded-md border border-input bg-background px-1 text-xs"
            >
              <option value="">Equipamento…</option>
              {EQUIPMENT_CHIPS.map((q) => <option key={q} value={q}>{q}</option>)}
            </select>
          </>
        ) : (
          <span className="hidden shrink-0 rounded bg-muted px-2 py-0.5 text-[11.5px] text-muted-foreground sm:inline">{[ex.group, ex.equipment].filter(Boolean).join(" · ")}</span>
        )}
        <div className="ml-auto flex shrink-0 gap-1">
          <button type="button" title="Duplicar" aria-label={`Duplicar ${label}`} onClick={onDuplicate} className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"><CopyPlus className="h-4 w-4" aria-hidden /></button>
          <button type="button" title="Remover" aria-label={`Remover ${label}`} onClick={onRemove} className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-destructive"><Trash2 className="h-4 w-4" aria-hidden /></button>
        </div>
      </div>

      {free ? (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={Boolean(ex.saveToLibrary)} onChange={(e) => onChange({ ...ex, saveToLibrary: e.target.checked })} className="h-4 w-4 accent-primary" aria-label="Salvar na biblioteca da clínica" />
          Salvar na biblioteca da clínica (aparece na busca para toda a equipe)
        </label>
      ) : null}

      {!free && variations.length > 1 ? (
        <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">Máquina ou variação
          <select aria-label={`Máquina ou variação de ${label}`} value={ex.libraryId ?? ""} onChange={(e) => { const it = variations.find((v) => v.id === e.target.value); if (it) onChange(swapVariation(ex, it)); }} className="h-10 min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground sm:max-w-sm">
            {variations.some((v) => v.id === ex.libraryId) ? null : <option value={ex.libraryId ?? ""}>{ex.name}</option>}
            {variations.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </label>
      ) : null}

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Séries por tipo">
        {ex.setPlan.map((s) => (
          <span key={s.type} data-testid={`set-${s.type}`} className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg pl-2.5 pr-1 text-xs", TONE[s.type])}>
            {SET_TYPE_LABEL[s.type]}
            <input type="number" min={1} max={20} value={s.count} aria-label={`${SET_TYPE_LABEL[s.type]}: séries`} onChange={(e) => onChange(patchSetRow(ex, s.type, { count: Math.max(1, Math.min(20, Math.round(Number(e.target.value) || 1))) }))} className={cn(numberInput, "w-9")} />
            ×
            <input value={s.reps} aria-label={`${SET_TYPE_LABEL[s.type]}: repetições`} placeholder="8-12" onChange={(e) => onChange(patchSetRow(ex, s.type, { reps: e.target.value }))} className={cn(numberInput, "w-14")} />
            {s.type === "last" ? (
              <select aria-label="Técnica da última série" value={s.technique ?? ""} onChange={(e) => onChange(patchSetRow(ex, "last", { technique: (e.target.value || null) as Technique | null }))} className="bg-transparent text-xs outline-none">
                <option value="">sem técnica</option>
                {(Object.keys(TECHNIQUE_LABEL) as Technique[]).map((t) => <option key={t} value={t}>+ {TECHNIQUE_LABEL[t]}</option>)}
              </select>
            ) : null}
            <button type="button" aria-label={`Remover ${SET_TYPE_LABEL[s.type]}`} onClick={() => onChange(removeSetRow(ex, s.type))} className="rounded px-1 text-muted-foreground hover:text-destructive">×</button>
          </span>
        ))}
        {SET_TYPES.filter((t) => !ex.setPlan.some((s) => s.type === t)).map((t) => (
          <button key={t} type="button" onClick={() => onChange(addSetRow(ex, t))} className="h-8 rounded-lg border border-dashed px-2.5 text-xs text-muted-foreground hover:bg-accent">
            + {SET_TYPE_LABEL[t]}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-[6rem_10rem_6.5rem_minmax(0,1fr)]">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Carga (kg)
          <input inputMode="decimal" value={ex.load} onChange={(e) => onChange({ ...ex, load: e.target.value })} placeholder="ex.: 40" aria-label="Carga (kg)" className="h-10 min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
        <div className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">Esforço
          <div className="flex min-w-0 gap-1">
            <select aria-label="Medida de esforço" value={effort.kind} onChange={(e) => onChange({ ...ex, rir: effortValue(e.target.value as EffortKind, effort.value) })} className="h-10 rounded-md border border-input bg-background px-1 text-sm text-foreground">
              <option value="rir">RIR</option>
              <option value="pse">PSE</option>
            </select>
            <input value={effort.value} maxLength={8} onChange={(e) => onChange({ ...ex, rir: effortValue(effort.kind, e.target.value) })} placeholder={effort.kind === "pse" ? "7" : "1-2"} aria-label={effort.kind === "pse" ? "PSE" : "RIR"} className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          </div>
        </div>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Intervalo (s)
          <input type="number" min={0} max={1800} value={ex.rest} onChange={(e) => onChange({ ...ex, rest: e.target.value })} placeholder="90" aria-label="Intervalo em segundos" className="h-10 min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
        <label className="col-span-2 flex flex-col gap-1 text-xs text-muted-foreground sm:col-span-1">Instrução para o paciente
          <input value={ex.notes} maxLength={500} onChange={(e) => onChange({ ...ex, notes: e.target.value })} placeholder="Opcional" aria-label="Instrução do exercício" className="h-10 min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
      </div>
    </div>
  );
}
