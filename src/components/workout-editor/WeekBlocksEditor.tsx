// Blocos da semana toda (cardio/mobilidade sem dia), agora editáveis (Quadro #3428, C08).
import { Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { BLOCK_KIND_LABEL, kindOf, type WeekBlock } from "@/lib/domain/trainingBlocks";
import { variationsFor, type EditorItem } from "@/lib/domain/workoutEditor";
import { BlockFields } from "./BlockFields";

export function WeekBlocksEditor({ blocks, items, onChange }: { blocks: WeekBlock[]; items: EditorItem[]; onChange: (next: WeekBlock[]) => void }) {
  if (blocks.length === 0) return null;
  const patch = (i: number, p: Partial<WeekBlock>) => onChange(blocks.map((b, j) => (j === i ? { ...b, ...p } : b)));
  return (
    <section data-testid="blocos-semana-editor" aria-label="Na semana toda" className="mx-4 mb-4 space-y-2 lg:mx-5">
      <h3 className="text-sm font-semibold text-foreground">Na semana toda</h3>
      {blocks.map((b, i) => (
        <div key={i} data-testid="week-block" className="space-y-2 rounded-xl border bg-card p-3">
          <div className="flex min-w-0 items-center gap-2">
            <Badge tone="muted">{BLOCK_KIND_LABEL[kindOf(b)]}</Badge>
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{b.name}</span>
            <button type="button" aria-label={`Remover ${b.name}`} onClick={() => onChange(blocks.filter((_, j) => j !== i))} className="h-10 w-10 shrink-0 rounded-md text-muted-foreground hover:bg-accent hover:text-destructive">
              <Trash2 className="mx-auto h-4 w-4" aria-hidden />
            </button>
          </div>
          <BlockFields name={b.name} value={b} onChange={(p) => patch(i, p as Partial<WeekBlock>)} options={variationsFor(kindOf(b), null, items)} libraryId={b.library_id}
            onPick={(it) => patch(i, { name: it.name, library_id: it.id, mobility_region: kindOf(b) === "mobilidade" ? it.mobilityRegions[0] ?? null : null })} />
          <div className="grid gap-2 sm:grid-cols-[8rem_minmax(0,1fr)]">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">Vezes por semana
              <input type="number" min={1} max={7} value={b.times_per_week ?? ""} aria-label={`Vezes por semana de ${b.name}`} onChange={(e) => patch(i, { times_per_week: e.target.value ? Math.max(1, Math.min(7, Number(e.target.value))) : null })} className="h-10 rounded-md border border-input bg-background px-2 text-sm text-foreground" />
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">Observação
              <input maxLength={200} value={b.notes ?? ""} aria-label={`Observação de ${b.name}`} onChange={(e) => patch(i, { notes: e.target.value })} className="h-10 min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground" />
            </label>
          </div>
        </div>
      ))}
    </section>
  );
}
