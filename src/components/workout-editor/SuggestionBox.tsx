import { useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { EditorItem, MuscleGroupPt } from "@/lib/domain/workoutEditor";
import { PATTERN_LABEL, type Suggestion } from "@/lib/domain/workoutSuggest";

interface Props {
  groups: MuscleGroupPt[];
  /** Já sem o que está no treino e com as trocas aplicadas. */
  items: Suggestion[];
  /** Tudo que a regra sugeriria já está no treino. */
  allInWorkout: boolean;
  fromHistory: boolean;
  alternatives: (item: EditorItem) => EditorItem[];
  onAdd: (item: EditorItem) => void;
  onAddAll: () => void;
  onSwap: (from: EditorItem, to: EditorItem) => void;
  disabled?: boolean;
}

/** Caixa de sugestão pelo nome do treino (Quadro #2695). Nada entra no treino sem um clique. */
export function SuggestionBox({ groups, items, allInWorkout, fromHistory, alternatives, onAdd, onAddAll, onSwap, disabled }: Props) {
  const [swapFor, setSwapFor] = useState<string | null>(null);
  if (groups.length === 0) return null;
  const detected = (
    <span className="text-xs text-muted-foreground">
      Detectado no nome:{" "}
      {groups.map((g) => (
        <span key={g} className="mr-1 inline-flex h-[22px] items-center rounded-full bg-primary/10 px-2 text-xs text-primary-ink">{g}</span>
      ))}
    </span>
  );
  return (
    <section data-testid="sugestao" aria-label="Sugestão para este treino" className="rounded-xl border border-primary/30 bg-gradient-to-b from-primary/10 to-card p-3">
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <b className="text-sm text-foreground">Sugestão para este treino</b>
        {detected}
        <span className="ml-auto text-[11.5px] text-muted-foreground">{fromHistory ? "Baseado nos exercícios que você mais usa" : "Padrão Vertexa"}</span>
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">{allInWorkout ? "Tudo que sugerimos já está no treino." : "A biblioteca ainda não tem exercícios sugeridos para esses grupos."}</p>
      ) : (
        <>
          <ol className="flex flex-col gap-1.5">
            {items.map((s, i) => {
              const alts = swapFor === s.item.id ? alternatives(s.item) : [];
              return (
                <li key={s.item.id}>
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-2 py-1.5">
                    <span className="w-5 text-center text-xs text-muted-foreground">{i + 1}</span>
                    <div className="min-w-[min(100%,11rem)] flex-1">
                      <div className="break-words text-[13px] font-semibold text-foreground">{s.item.name}</div>
                      <div className="truncate text-[11.5px] text-muted-foreground">{[s.item.swapPattern ? PATTERN_LABEL[s.item.swapPattern] : s.group, s.item.equipmentPt].filter(Boolean).join(" · ")}</div>
                    </div>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10.5px] text-muted-foreground">{s.item.isCompound ? "Multiarticular" : "Isolado"}</span>
                    <div className="ml-auto flex gap-1.5">
                      <button type="button" disabled={disabled} aria-expanded={swapFor === s.item.id} aria-label={`Trocar ${s.item.name}`} onClick={() => setSwapFor(swapFor === s.item.id ? null : s.item.id)} className="h-7 rounded-md border px-2.5 text-xs text-muted-foreground hover:bg-accent disabled:opacity-60">Trocar</button>
                      <button type="button" disabled={disabled} aria-label={`Adicionar ${s.item.name}`} onClick={() => onAdd(s.item)} className="h-7 rounded-md border border-primary/40 bg-primary/10 px-2.5 text-xs font-semibold text-primary-ink hover:bg-primary/20 disabled:opacity-60">+ Adicionar</button>
                    </div>
                  </div>
                  {swapFor === s.item.id ? (
                    <div className="flex flex-wrap items-center gap-1.5 py-1.5 pl-7" data-testid="alternativas">
                      <span className="text-xs text-muted-foreground">Mesmo movimento:</span>
                      {alts.length === 0 ? <span className="text-xs text-muted-foreground">Sem outra opção deste movimento fora do treino.</span> : null}
                      {alts.map((a) => (
                        <button key={a.id} type="button" onClick={() => { onSwap(s.item, a); setSwapFor(null); }} className={cn("h-7 rounded-md border px-2.5 text-xs text-foreground hover:bg-accent")}>
                          {a.name}{a.equipmentPt ? ` · ${a.equipmentPt}` : ""}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={disabled} onClick={onAddAll}>Adicionar todos ({items.length})</Button>
            <span className="text-xs text-muted-foreground">Nada entra no treino sem o seu clique. Dá para trocar ou adicionar um por um.</span>
          </div>
        </>
      )}
    </section>
  );
}
