import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { listEditorLibrary } from "@/lib/api/exerciseLibraryEditor";
import { buildEditorIndex, prepareLibrary, type EditorItem } from "@/lib/domain/workoutEditor";

/** Biblioteca do editor de treino: catálogo muda raramente (cache longo). A chave começa por "exerciseLibrary": invalidar a da Biblioteca atualiza esta também. */
const EMPTY: EditorItem[] = [];

export function useEditorLibrary(enabled = true) {
  const q = useQuery({ queryKey: ["exerciseLibrary", "editor"], queryFn: listEditorLibrary, staleTime: 60 * 60 * 1000, enabled });
  const items = q.data ?? EMPTY;
  const prepared = useMemo(() => prepareLibrary(items), [items]);
  const index = useMemo(() => buildEditorIndex(items), [items]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  return { ...q, items, prepared, index, byId };
}
