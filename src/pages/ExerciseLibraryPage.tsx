import { useMemo, useState } from "react";
import { Search } from "lucide-react";

import { AsyncSection } from "@/components/patient/AsyncSection";
import { ExerciseMedia } from "@/components/exercise/ExerciseMedia";
import { PageHeader } from "@/components/PageHeader";
import { ExerciseClassificationForm } from "@/components/exercise/ExerciseClassificationForm";
import { ExerciseFilterBar } from "@/components/exercise/ExerciseFilterBar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useExerciseLibrary } from "@/hooks/useExerciseLibrary";
import { useCanEditExerciseLibrary } from "@/hooks/useExerciseLibraryEdit";
import { filterExercises, groupExercises, type ExerciseFilters } from "@/lib/domain/exerciseLibrary";
import { equipmentLabel, modalityLabel, patternLabel, regionLabel } from "@/lib/domain/exerciseTaxonomy";
import { muscleLabel } from "@/lib/domain/muscles";
import { cn } from "@/lib/utils";

/**
 * Biblioteca de exercícios (Oficina #581): o catálogo da Vertexa por grupo, cada exercício com a
 * sua animação. É o mesmo catálogo que o editor de treino sugere e que o app do paciente usa.
 */
export function ExerciseLibraryPage() {
  const { items, isLoading, isError, refetch } = useExerciseLibrary();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<string>("todos");
  const [openId, setOpenId] = useState<string | null>(null);
  const [filters, setFilters] = useState<ExerciseFilters>({});
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const canEdit = useCanEditExerciseLibrary();
  // o exercício aberto vem sempre da lista atual: depois de salvar, a versão nova aparece sem reabrir
  const open = openId ? items.find((i) => i.id === openId) ?? null : null;

  const allGroups = useMemo(() => groupExercises(items), [items]);
  const pendingCount = useMemo(() => items.filter((i) => i.status === "pendente").length, [items]);
  const groups = useMemo(
    () => groupExercises(filterExercises(items, { ...filters, query })).filter((g) => group === "todos" || g.key === group),
    [items, filters, query, group],
  );
  const shown = groups.reduce((n, g) => n + g.items.length, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Biblioteca de exercícios"
        description={`${items.length} exercícios, classificados por modalidade, músculo, equipamento e região. Ao montar o treino, escolha o nome da lista para o paciente ver a animação no app.`}
      />

      <div className="space-y-3">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar exercício"
            aria-label="Buscar exercício"
            className="pl-9"
          />
        </div>
        <ExerciseFilterBar filters={filters} onChange={setFilters} pendingCount={pendingCount} />
        <div className="flex flex-wrap gap-2" role="group" aria-label="Grupos">
          {[{ key: "todos", label: "Todos", count: items.length }, ...allGroups.map((g) => ({ key: g.key, label: g.label, count: g.items.length }))].map(
            (g) => (
              <button
                key={g.key}
                type="button"
                aria-pressed={group === g.key}
                onClick={() => setGroup(g.key)}
                className={cn(
                  "rounded-full border px-3 py-1 text-sm transition-colors",
                  group === g.key
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-accent",
                )}
              >
                {g.label} <span className="opacity-70">{g.count}</span>
              </button>
            ),
          )}
        </div>
      </div>

      <AsyncSection
        isLoading={isLoading}
        isError={isError}
        isEmpty={!isLoading && shown === 0}
        onRetry={() => refetch()}
        emptyIcon={Search}
        emptyTitle="Nenhum exercício encontrado"
        emptyDescription="Tente outro nome, outro filtro ou outro grupo."
      >
        <div className="space-y-8">
          {groups.map((g) => (
            <section key={g.key} aria-labelledby={`grupo-${g.key}`} className="space-y-3">
              <h2 id={`grupo-${g.key}`} className="text-base font-semibold text-foreground">
                {g.label} <span className="text-sm font-normal text-muted-foreground">· {g.items.length}</span>
              </h2>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {g.items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => { setOpenId(item.id); setEditing(false); setNotice(null); }}
                      className="group w-full overflow-hidden rounded-xl border bg-card text-left transition-shadow hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      data-testid={`exercicio-${item.id}`}
                    >
                      <ExerciseMedia item={item} className="aspect-[4/3] w-full" />
                      <span className="block px-3 pt-2 text-sm font-medium leading-snug text-foreground">{item.name}</span>
                      <span className="flex flex-wrap gap-1 px-3 pb-2 pt-1">
                        {item.status === "pendente" ? <Badge tone="warning">Pendente</Badge> : <Badge tone="muted">{modalityLabel(item.modality)}</Badge>}
                        {item.primaryMuscle ? <Badge tone="outline">{muscleLabel(item.primaryMuscle)}</Badge> : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </AsyncSection>

      <Dialog open={open !== null} onOpenChange={(v) => { if (!v) { setOpenId(null); setEditing(false); } }}>
        <DialogContent>
          {open ? (
            <>
              <DialogHeader>
                <DialogTitle>{open.name}</DialogTitle>
                <DialogDescription>{open.groupLabel} · versão {open.version}</DialogDescription>
              </DialogHeader>
              <DialogBody>
                <ExerciseMedia item={open} lazy={false} className="aspect-[4/3] w-full rounded-lg" />
                {!open.mediaUrl && !open.gifUrl ? <p className="mt-2 text-xs text-muted-foreground">Sem demonstração ainda; o app mostra um ícone no lugar.</p> : null}
                {notice ? <p role="status" className="mt-3 text-sm text-success">{notice}</p> : null}
                {editing ? (
                  <div className="mt-4">
                    <ExerciseClassificationForm item={open} onCancel={() => setEditing(false)} onDone={(m) => { setEditing(false); setNotice(m); }} />
                  </div>
                ) : (
                  <div className="mt-4 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={open.status === "pendente" ? "warning" : "success"}>{open.status === "pendente" ? "Pendente de classificação" : "Classificado"}</Badge>
                      {canEdit ? <Button type="button" size="sm" variant="outline" onClick={() => { setEditing(true); setNotice(null); }}>Editar classificação</Button> : null}
                    </div>
                    <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
                      <div><dt className="text-xs text-muted-foreground">Modalidade</dt><dd>{open.modality ? modalityLabel(open.modality) : "Pendente"}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Músculo primário</dt><dd>{open.primaryMuscle ? muscleLabel(open.primaryMuscle) : "—"}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Músculos secundários</dt><dd>{open.secondaryMuscles.length ? open.secondaryMuscles.map(muscleLabel).join(", ") : "—"}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Equipamento</dt><dd>{open.equipment ? equipmentLabel(open.equipment) : "Pendente"}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Padrão de movimento</dt><dd>{open.movementPattern ? patternLabel(open.movementPattern) : "Pendente"}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Região de mobilidade</dt><dd>{open.mobilityRegions.length ? open.mobilityRegions.map(regionLabel).join(", ") : "—"}</dd></div>
                    </dl>
                  </div>
                )}
              </DialogBody>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
