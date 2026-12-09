import { Check, Plus, Search } from "lucide-react";

import { ExerciseMedia } from "@/components/exercise/ExerciseMedia";
import { cn } from "@/lib/utils";
import { EQUIPMENT_CHIPS, MUSCLE_GROUPS, type EditorItem } from "@/lib/domain/workoutEditor";

export interface LibraryFilters { query: string; groups: ReadonlySet<string>; equipment: ReadonlySet<string> }

interface Props {
  items: EditorItem[];
  /** Resultado já filtrado (o pai calcula, para a caixa de sugestão e a lista usarem o mesmo filtro). */
  results: EditorItem[];
  filters: LibraryFilters;
  onFilters: (next: LibraryFilters) => void;
  /** Exercícios da biblioteca que já estão no treino aberto (borda laranja e ✓). */
  inWorkout: ReadonlySet<string>;
  workoutLetter: string;
  onToggle: (item: EditorItem) => void;
  onFree: () => void;
  loading?: boolean;
  failed?: boolean;
  disabled?: boolean;
}

const flip = (set: ReadonlySet<string>, v: string): Set<string> => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); return n; };

export function LibraryPanel({ items, results, filters, onFilters, inWorkout, workoutLetter, onToggle, onFree, loading, failed, disabled }: Props) {
  const title = filters.query.trim() ? "Resultado da busca" : filters.groups.size ? [...filters.groups].join(" / ") : "Todos";
  return (
    <aside aria-label="Biblioteca de exercícios" className="flex min-w-0 flex-col gap-3 border-b bg-muted/30 p-4 lg:min-h-full lg:border-b-0 lg:border-r">
      <div>
        <h3 className="text-[15px] font-semibold text-foreground">Biblioteca de exercícios</h3>
        <p className="text-xs text-muted-foreground">Clique para adicionar ao treino {workoutLetter || "aberto"}; clique de novo para tirar.</p>
      </div>
      <label className="relative block">
        <span className="sr-only">Buscar exercício</span>
        <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" aria-hidden />
        <input
          type="search"
          value={filters.query}
          onChange={(e) => onFilters({ ...filters, query: e.target.value, groups: e.target.value.trim() ? new Set() : filters.groups })}
          placeholder="Buscar por nome, grupo ou equipamento"
          aria-label="Buscar exercício"
          className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </label>
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Grupo muscular</div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Grupo muscular">
          {MUSCLE_GROUPS.map((g) => {
            const on = filters.groups.has(g);
            return (
              <button key={g} type="button" aria-pressed={on} onClick={() => onFilters({ ...filters, groups: flip(filters.groups, g) })}
                className={cn("h-7 rounded-full border px-3 text-xs transition-colors", on ? "border-foreground bg-foreground font-semibold text-background" : "border-border text-muted-foreground hover:bg-accent")}>
                {g}
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Equipamento</div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Equipamento">
          {EQUIPMENT_CHIPS.map((e) => {
            const on = filters.equipment.has(e);
            return (
              <button key={e} type="button" aria-pressed={on} onClick={() => onFilters({ ...filters, equipment: flip(filters.equipment, e) })}
                className={cn("h-7 rounded-full border px-3 text-xs transition-colors", on ? "border-primary/40 bg-primary/10 font-semibold text-primary-ink" : "border-border text-muted-foreground hover:bg-accent")}>
                {e}
              </button>
            );
          })}
        </div>
      </div>
      <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground" data-testid="library-count">{title} · {results.length} {results.length === 1 ? "exercício" : "exercícios"}</div>
      <ul className="flex max-h-80 flex-col gap-1.5 overflow-y-auto lg:max-h-none lg:overflow-visible" aria-label="Exercícios da biblioteca">
        {loading ? <li className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">Carregando a biblioteca…</li> : null}
        {failed && items.length === 0 ? <li className="rounded-lg border border-dashed p-4 text-center text-sm text-destructive">Não foi possível carregar a biblioteca. Dá para digitar o exercício livre.</li> : null}
        {!loading && !failed && results.length === 0 ? <li className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">Nada encontrado com esses filtros.</li> : null}
        {results.map((it) => {
          const on = inWorkout.has(it.id);
          return (
            <li key={it.id}>
              <button
                type="button"
                data-testid="library-item"
                aria-pressed={on}
                aria-label={`${on ? "Remover" : "Adicionar"} ${it.name}`}
                disabled={disabled}
                onClick={() => onToggle(it)}
                className={cn("flex w-full items-center gap-2.5 rounded-lg border bg-card p-2 text-left transition-colors hover:bg-accent disabled:opacity-60", on ? "border-primary" : "border-border")}
              >
                <ExerciseMedia item={it} zoom className="h-10 w-10 shrink-0 rounded-md" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-semibold text-foreground">{it.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{[it.group, it.equipmentPt].filter(Boolean).join(" · ") || it.groupLabel}</span>
                </span>
                <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-md border", on ? "border-primary bg-primary text-primary-foreground" : "border-primary/40 bg-primary/10 text-primary-ink")} aria-hidden>
                  {on ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        onClick={onFree}
        disabled={disabled}
        title="Criar o exercício na biblioteca da clínica chega na próxima fase. Por enquanto, digite o exercício livre neste treino."
        className="rounded-lg border border-dashed p-2.5 text-left text-xs text-muted-foreground transition-colors hover:bg-accent disabled:opacity-60"
      >
        + Não achou? Adicionar exercício fora da biblioteca
        <span className="block text-[11px] opacity-80">Criar na biblioteca da clínica chega em breve; por ora, digite o exercício livre neste treino.</span>
      </button>
    </aside>
  );
}
