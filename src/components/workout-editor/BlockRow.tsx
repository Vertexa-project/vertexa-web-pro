import { GripVertical, Trash2 } from "lucide-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { BLOCK_KIND_LABEL, blockSummary, kindOf } from "@/lib/domain/trainingBlocks";
import type { EditorExercise } from "@/lib/domain/workoutEditor";

/** Aquecimento, cardio ou mobilidade do treino (Quadro #2660). Conta em minutos/sessões; nunca entra na soma de séries de força. */
export function BlockRow({ ex, onChange, onRemove }: { ex: EditorExercise; onChange: (next: EditorExercise) => void; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: ex.key });
  const block = ex.block;
  if (!block) return null;
  const minutes = block.duration_seconds != null ? Math.round(block.duration_seconds / 60) : "";
  return (
    <div ref={setNodeRef} data-testid="block-row" style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2", isDragging && "relative z-10 opacity-80 shadow-lg")}>
      <button ref={setActivatorNodeRef} type="button" aria-label={`Reordenar ${ex.name}`} className="cursor-grab touch-none rounded p-1 text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" {...attributes} {...listeners}>
        <GripVertical className="h-4 w-4" aria-hidden />
      </button>
      <Badge tone="muted">{BLOCK_KIND_LABEL[kindOf(block)]}</Badge>
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground" title={blockSummary(block)}>{ex.name}</span>
      <span className="hidden text-xs text-muted-foreground sm:inline">{blockSummary(block)}</span>
      <label className="flex items-center gap-1 text-xs text-muted-foreground">
        <input type="number" min={1} max={360} value={minutes} aria-label={`Duração de ${ex.name} (min)`} onChange={(e) => onChange({ ...ex, block: { ...block, duration_seconds: e.target.value ? Math.max(1, Math.min(360, Number(e.target.value))) * 60 : null } })} className="h-8 w-16 rounded-md border border-input bg-background px-2 text-sm text-foreground" />
        min
      </label>
      <button type="button" aria-label={`Remover ${ex.name}`} title="Remover" onClick={onRemove} className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-destructive"><Trash2 className="h-4 w-4" aria-hidden /></button>
    </div>
  );
}
