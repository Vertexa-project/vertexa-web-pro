import { MODALITIES, MODALITY_LABEL, EQUIPMENT, EQUIPMENT_LABEL, MOBILITY_REGIONS, REGION_LABEL } from "@/lib/domain/exerciseTaxonomy";
import { MUSCLE_KEYS, MUSCLE_LABEL } from "@/lib/domain/muscles";
import type { ExerciseFilters } from "@/lib/domain/exerciseLibrary";
import { cn } from "@/lib/utils";

const SELECT = "h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
      {label}
      {children}
    </label>
  );
}

/** Filtros da Biblioteca: modalidade, músculo (primário ou secundário), equipamento e região de mobilidade + "pendentes de classificação". */
export function ExerciseFilterBar({ filters, onChange, pendingCount }: { filters: ExerciseFilters; onChange: (f: ExerciseFilters) => void; pendingCount: number }) {
  const set = (patch: Partial<ExerciseFilters>) => onChange({ ...filters, ...patch });
  return (
    <div className="space-y-3" data-testid="exercise-filters">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Field label="Modalidade">
          <select className={SELECT} value={filters.modality ?? "todas"} onChange={(e) => set({ modality: e.target.value as ExerciseFilters["modality"] })}>
            <option value="todas">Todas</option>
            {MODALITIES.map((m) => <option key={m} value={m}>{MODALITY_LABEL[m]}</option>)}
          </select>
        </Field>
        <Field label="Músculo">
          <select className={SELECT} value={filters.muscle ?? "todos"} onChange={(e) => set({ muscle: e.target.value as ExerciseFilters["muscle"] })}>
            <option value="todos">Todos</option>
            {MUSCLE_KEYS.map((m) => <option key={m} value={m}>{MUSCLE_LABEL[m]}</option>)}
          </select>
        </Field>
        <Field label="Equipamento">
          <select className={SELECT} value={filters.equipment ?? "todos"} onChange={(e) => set({ equipment: e.target.value as ExerciseFilters["equipment"] })}>
            <option value="todos">Todos</option>
            {EQUIPMENT.map((m) => <option key={m} value={m}>{EQUIPMENT_LABEL[m]}</option>)}
          </select>
        </Field>
        <Field label="Região de mobilidade">
          <select className={SELECT} value={filters.region ?? "todas"} onChange={(e) => set({ region: e.target.value as ExerciseFilters["region"] })}>
            <option value="todas">Todas</option>
            {MOBILITY_REGIONS.map((m) => <option key={m} value={m}>{REGION_LABEL[m]}</option>)}
          </select>
        </Field>
      </div>
      <button
        type="button"
        aria-pressed={Boolean(filters.pendingOnly)}
        onClick={() => set({ pendingOnly: !filters.pendingOnly })}
        className={cn(
          "rounded-full border px-3 py-1 text-sm transition-colors",
          filters.pendingOnly ? "border-warning bg-warning/15 text-foreground" : "border-border bg-card text-foreground hover:bg-accent",
        )}
      >
        Pendentes de classificação <span className="opacity-70">{pendingCount}</span>
      </button>
    </div>
  );
}
