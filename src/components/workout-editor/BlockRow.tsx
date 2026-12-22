import { GripVertical, Trash2 } from "lucide-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { BLOCK_KIND_LABEL, blockSummary, kindOf } from "@/lib/domain/trainingBlocks";
import { variationsFor, type EditorExercise, type EditorItem } from "@/lib/domain/workoutEditor";
import { BlockFields } from "./BlockFields";

/** Aquecimento, cardio ou mobilidade do treino (Quadro #2660). Conta em minutos/sessões; nunca entra na soma de séries de força. */
export function BlockRow({ ex, items = [], onChange, onRemove }: { ex: EditorExercise; items?: EditorItem[]; onChange: (next: EditorExercise) => void; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: ex.key });
  const block = ex.block;
  if (!block) return null;
  const set = (patch: Partial<NonNullable<EditorExercise["block"]>>) => onChange({ ...ex, block: { ...block, ...patch } });
  return (
    <div ref={setNodeRef} data-testid="block-row" style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2", isDragging && "relative z-10 opacity-80 shadow-lg")}>
      <button ref={setActivatorNodeRef} type="button" aria-label={`Reordenar ${ex.name}`} className="h-10 w-8 cursor-grab touch-none rounded text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" {...attributes} {...listeners}>
        <GripVertical className="mx-auto h-4 w-4" aria-hidden />
      </button>
      <Badge tone="muted">{BLOCK_KIND_LABEL[kindOf(block)]}</Badge>
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground" title={blockSummary(block)}>{ex.name}</span>
      <span className="hidden text-xs text-muted-foreground sm:inline">{blockSummary(block)}</span>
      <button type="button" aria-label={`Remover ${ex.name}`} title="Remover" onClick={onRemove} className="h-10 w-10 rounded-md text-muted-foreground hover:bg-accent hover:text-destructive"><Trash2 className="mx-auto h-4 w-4" aria-hidden /></button>
      <BlockFields name={ex.name} value={block} onChange={set} options={variationsFor(kindOf(block), null, items)} libraryId={ex.libraryId}
        onPick={(it) => onChange({ ...ex, name: it.name, libraryId: it.id, group: it.group, equipment: it.equipmentPt, block: { ...block, library_id: it.id, mobility_region: kindOf(block) === "mobilidade" ? it.mobilityRegions[0] ?? null : null } })} />
      <input value={ex.notes} maxLength={500} onChange={(e) => onChange({ ...ex, notes: e.target.value })} placeholder="Observação para o paciente (opcional)" aria-label={`Observação de ${ex.name}`} className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground" />
    </div>
  );
}
