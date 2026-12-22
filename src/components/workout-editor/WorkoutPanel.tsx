import { useEffect, useRef, type ReactNode } from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Dumbbell, Trash2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { workoutDayLabel } from "@/lib/domain/dayName";
import {
  isBlock, workoutGroups, workoutSummary, type EditorExercise, type EditorItem, type EditorWorkout, variationsFor } from "@/lib/domain/workoutEditor";
import { BlockRow } from "./BlockRow";
import { ExerciseCard } from "./ExerciseCard";

interface Props {
  workouts: EditorWorkout[];
  active: number;
  onActive: (i: number) => void;
  onPatchWorkout: (patch: Partial<EditorWorkout>) => void;
  onAddWorkout: () => void;
  onRemoveWorkout: () => void;
  onPatchExercise: (next: EditorExercise) => void;
  onDuplicate: (key: string) => void;
  onRemoveExercise: (key: string) => void;
  onMove: (from: number, to: number) => void;
  byId: Map<string, EditorItem>;
  /** Mensagem de "treino vazio" quando o salvar foi barrado. */
  emptyMessage?: string | null;
  /** Caixa de sugestão (Fase 1.5), logo abaixo do nome do treino. */
  suggestion?: ReactNode;
  disabled?: boolean;
  nameRef?: (key: string, el: HTMLInputElement | null) => void;
}

const field = "h-10 min-w-0 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function WorkoutPanel({ workouts, active, onActive, onPatchWorkout, onAddWorkout, onRemoveWorkout, onPatchExercise, onDuplicate, onRemoveExercise, onMove, byId, emptyMessage, suggestion, disabled, nameRef }: Props) {
  const w = workouts[active];
  const alertRef = useRef<HTMLParagraphElement>(null);
  // Treino vazio barrado: leva o alerta ao meio da área visível (no celular também).
  useEffect(() => { if (emptyMessage) alertRef.current?.scrollIntoView?.({ behavior: "auto", block: "center" }); }, [emptyMessage]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  if (!w) return null;
  const sum = workoutSummary(w);
  const groups = workoutGroups(w);
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = w.exercises.findIndex((x) => x.key === e.active.id);
    const to = w.exercises.findIndex((x) => x.key === e.over!.id);
    if (from >= 0 && to >= 0) onMove(from, to);
  };
  return (
    <section aria-label="Treino" className="flex min-w-0 flex-col gap-3 p-4 lg:p-5">
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Treinos do plano">
        {workouts.map((t, i) => (
          <button key={t.key} type="button" role="tab" aria-selected={i === active} onClick={() => onActive(i)}
            className={cn("h-9 max-w-[16rem] truncate rounded-full border px-3.5 text-sm transition-colors", i === active ? "border-foreground bg-foreground font-semibold text-background" : "border-border text-muted-foreground hover:bg-accent")}>
            {workoutDayLabel(t.letter, t.name) || "Novo treino"}
            <span className="ml-1.5 text-xs opacity-70" aria-label={`${t.exercises.filter((e) => e.name.trim() || e.libraryId).length} exercícios`}>{t.exercises.filter((e) => e.name.trim() || e.libraryId).length}</span>
          </button>
        ))}
        <button type="button" onClick={onAddWorkout} disabled={disabled} className="h-9 rounded-full border border-dashed px-3.5 text-sm text-muted-foreground hover:bg-accent disabled:opacity-60">+ Treino</button>
      </div>

      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2.5 sm:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)_6.5rem_auto] sm:items-end">
        <label className="flex flex-col gap-1 text-[13px] font-semibold">Letra
          <input value={w.letter} maxLength={3} onChange={(e) => onPatchWorkout({ letter: e.target.value })} aria-label="Letra do treino" className={cn(field, "font-normal")} />
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-semibold">Nome do treino
          <input value={w.name} onChange={(e) => onPatchWorkout({ name: e.target.value })} placeholder="Ex.: Costas e bíceps" aria-label="Nome do treino" className={cn(field, "font-normal")} />
        </label>
        <div className="col-span-2 flex flex-col gap-1 text-[13px] font-semibold sm:col-span-1">Grupos (automático)
          <div data-testid="workout-groups" aria-label="Grupos do treino" className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-input px-2 py-1">
            {groups.length ? groups.map((g) => <span key={g} className="inline-flex h-6 items-center rounded-full bg-muted px-2.5 text-xs font-normal">{g}</span>) : <span className="text-xs font-normal text-muted-foreground">Preenche sozinho ao adicionar</span>}
          </div>
        </div>
        <label className="flex flex-col gap-1 text-[13px] font-semibold">Duração (min)
          <input type="number" min={1} max={600} value={w.minutes} onChange={(e) => onPatchWorkout({ minutes: e.target.value })} aria-label="Duração estimada (min)" placeholder="60" className={cn(field, "font-normal")} />
        </label>
        <button type="button" aria-label="Remover treino" title="Remover treino" onClick={onRemoveWorkout} disabled={workouts.length === 1 || disabled} className="h-10 rounded-md px-2 text-muted-foreground hover:bg-accent hover:text-destructive disabled:opacity-40">
          <Trash2 className="mx-auto h-4 w-4" aria-hidden />
        </button>
      </div>

      {suggestion}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted-foreground" aria-live="polite" data-testid="workout-summary">
        <span><b className="text-foreground">{sum.exercises}</b> {sum.exercises === 1 ? "exercício" : "exercícios"}</span>
        <span><b className="text-foreground">{sum.validSets}</b> {sum.validSets === 1 ? "série válida" : "séries válidas"}</span>
        {sum.blocks > 0 ? <span>+ {sum.blocks} {sum.blocks === 1 ? "bloco" : "blocos"} (aquecimento, cardio ou mobilidade) fora da conta de séries</span> : null}
        <span className="hidden sm:inline">Arraste ⋮⋮ para reordenar · a ordem é a que o paciente vê</span>
      </div>

      {emptyMessage ? <p ref={alertRef} role="alert" className="rounded-lg border border-destructive bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">{emptyMessage}</p> : null}

      {w.exercises.length === 0 ? (
        <div data-testid="treino-vazio" className="rounded-xl border border-dashed p-8 text-center text-muted-foreground">
          <Dumbbell className="mx-auto mb-2 h-6 w-6" aria-hidden />
          <b className="mb-1 block text-[15px] text-foreground">Nenhum exercício neste treino</b>
          Clique nos exercícios da biblioteca. Eles entram aqui já com séries sugeridas.
        </div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={w.exercises.map((e) => e.key)} strategy={verticalListSortingStrategy}>
            <div className="flex flex-col gap-2.5">
              {w.exercises.map((e) =>
                isBlock(e) ? (
                  <BlockRow key={e.key} ex={e} items={[...byId.values()]} onChange={onPatchExercise} onRemove={() => onRemoveExercise(e.key)} />
                ) : (
                  <ExerciseCard key={e.key} ex={e} variations={e.libraryId ? variationsFor("forca", e, [...byId.values()]) : []} item={e.libraryId ? byId.get(e.libraryId) ?? null : null} onChange={onPatchExercise} onDuplicate={() => onDuplicate(e.key)} onRemove={() => onRemoveExercise(e.key)} invalid={Boolean(emptyMessage) && !e.name.trim()} nameRef={nameRef ? (el) => nameRef(e.key, el) : undefined} />
                ),
              )}
            </div>
          </SortableContext>
        </DndContext>
      )}
    </section>
  );
}
