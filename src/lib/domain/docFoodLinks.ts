// Conferência do plano alimentar × biblioteca de alimentos (Quadro #3428). Quem diz se o alimento está na biblioteca é a
// calculadora (vertexa-food-calc); para o que ela não reconhece, o parecido vem do foodMatch. Nada é trocado sozinho:
// só a escolha do profissional muda o nome. Puro, sem I/O.
import { matchFood } from "./mealShare/foodMatch";
import type { Food } from "./mealShare/types";
import type { ConferenceState, DocReadResult } from "./docImport";

export interface FoodOption { id: string; name: string }
export interface FoodCheck {
  status: "loading" | "ok" | "error";
  /** Só os alimentos FORA da biblioteca (chave do campo → parecidos; lista vazia = não há parecido). */
  outside: Record<string, FoodOption[]>;
}

const ITEM = /^m\d+(?:o\d+)?\.i\d+$/;

/** Alimentos lidos (chave e nome), na ordem do documento. */
export const readFoods = (result: DocReadResult): { key: string; name: string }[] =>
  result.fields.filter((f) => ITEM.test(f.key)).map((f) => ({ key: f.key, name: f.label }));

/** `known[i]` = a calculadora reconheceu o i-ésimo alimento. */
export function outsideFoods(items: { key: string; name: string }[], known: boolean[], catalog: Food[]): Record<string, FoodOption[]> {
  const usable = catalog.filter((f) => f.kcal_100 != null);
  const out: Record<string, FoodOption[]> = {};
  items.forEach((it, i) => {
    if (known[i]) return;
    const m = matchFood(it.name, usable);
    out[it.key] = (m.food ? [m.food] : m.suggestions).map((f) => ({ id: f.id, name: f.name }));
  });
  return out;
}

/** Tem parecido e o profissional ainda não respondeu (bloqueia o Confirmar e o "Conferir bloco"). */
export const foodPending = (st: ConferenceState, key: string): boolean => Boolean(st.foods?.outside[key]?.length) && !st.foodLinks?.[key];
export const pendingFoodLinks = (st: ConferenceState): string[] => Object.keys(st.foods?.outside ?? {}).filter((k) => foodPending(st, k));

export const chosenFood = (st: ConferenceState, key: string): FoodOption | null =>
  st.foods?.outside[key]?.find((o) => o.id === st.foodLinks?.[key]) ?? null;

export function setFoodLink(st: ConferenceState, key: string, choice: string): ConferenceState {
  const foodLinks = { ...(st.foodLinks ?? {}) };
  if (choice) foodLinks[key] = choice;
  else delete foodLinks[key];
  return { ...st, foodLinks };
}
