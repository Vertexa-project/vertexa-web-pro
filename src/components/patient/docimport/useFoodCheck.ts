// Consulta, uma vez por leitura, quais alimentos a calculadora reconhece e o parecido dos que ela não reconhece.
import { useQuery } from "@tanstack/react-query";

import { calcItemsForPlan } from "@/lib/api/foodCalc";
import { listFoods } from "@/lib/api/mealShare";
import { outsideFoods, readFoods, type FoodCheck } from "@/lib/domain/docFoodLinks";
import type { DocReadResult } from "@/lib/domain/docImport";
import { CALC_CHUNK } from "@/lib/domain/mealItems";

export function useFoodCheck(readId: string | null, result: DocReadResult | null): FoodCheck | undefined {
  const items = result?.kind === "dieta" ? readFoods(result) : [];
  const q = useQuery({
    queryKey: ["docFoodCheck", readId],
    enabled: Boolean(readId) && items.length > 0,
    staleTime: Infinity,
    gcTime: 0,
    retry: 1,
    queryFn: async () => {
      const chunks = Array.from({ length: Math.ceil(items.length / CALC_CHUNK) }, (_, i) => items.slice(i * CALC_CHUNK, (i + 1) * CALC_CHUNK));
      const found = (await Promise.all(chunks.map((c) => calcItemsForPlan(c.map((x) => ({ name: x.name, qty: null, unit: null })))))).flat();
      if (found.length !== items.length) throw new Error("food_check");
      const known = found.map((f) => f.food_id != null);
      return outsideFoods(items, known, known.every(Boolean) ? [] : await listFoods());
    },
  });
  if (!readId || items.length === 0) return undefined;
  if (q.data) return { status: "ok", outside: q.data };
  return { status: q.isError ? "error" : "loading", outside: {} };
}
