// Calculadora "na hora" do editor (Quadro #3428, C07): só pergunta pelo que ainda não sabe, com pequena espera na digitação.
import { useCallback, useEffect, useRef, useState } from "react";
import { calcFoods } from "@/lib/api/foodCalc";
import { getStoredItems, type StoredItems } from "@/lib/api/planItems";
import { CALC_CHUNK } from "@/lib/domain/mealItems";
import { itemKey, itemsOfText } from "@/lib/domain/planNutrition";
import type { CalcItemOut } from "../../../../supabase/functions/_shared/foodcalc/calc";

const WAIT_MS = 250;

export function usePlanCalc(open: boolean, texts: string[], mealIds: string[]) {
  const cache = useRef(new Map<string, CalcItemOut>());
  const [, setTick] = useState(0);
  const [failed, setFailed] = useState(false);
  const [stored, setStored] = useState<StoredItems | null>(null);
  const storedRef = useRef<Promise<StoredItems | null>>(Promise.resolve(null));
  const idsKey = mealIds.join(",");

  useEffect(() => {
    if (!open) { cache.current.clear(); setStored(null); setFailed(false); return; }
    let live = true;
    storedRef.current = getStoredItems(idsKey ? idsKey.split(",") : []).catch(() => null);
    void storedRef.current.then((s) => { if (live) setStored(s); });
    return () => { live = false; };
  }, [open, idsKey]);

  /** Garante o cálculo de todos os itens destes textos (usado na digitação e antes de salvar). */
  const ensure = useCallback(async (list: string[]): Promise<boolean> => {
    const wanted = new Map(list.flatMap(itemsOfText).map((i) => [itemKey(i), i]));
    const todo = [...wanted].filter(([k]) => !cache.current.has(k));
    if (todo.length === 0) return true;
    try {
      const chunks = [];
      for (let i = 0; i < todo.length; i += CALC_CHUNK) chunks.push(todo.slice(i, i + CALC_CHUNK));
      await Promise.all(chunks.map(async (c) => {
        const out = await calcFoods(c.map(([, i]) => ({ name: i.name, qty: i.qty, unit: i.unit })));
        c.forEach(([k], n) => { if (out.items[n]) cache.current.set(k, out.items[n]); });
      }));
      setFailed(false);
      setTick((t) => t + 1);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  }, []);

  const all = texts.join("\n");
  useEffect(() => {
    if (!open || !all.trim()) return;
    const h = setTimeout(() => void ensure([all]), WAIT_MS);
    return () => clearTimeout(h);
  }, [open, all, ensure]);

  return { cache: cache.current, ensure, stored, loadStored: () => storedRef.current, failed };
}
export type PlanCalc = ReturnType<typeof usePlanCalc>;
