import { MAX_ITEMS, type FoodItem } from "./types.ts";

const r1 = (n: number): number => Math.round(n * 10) / 10;

export function sumItems(items: FoodItem[]): { kcal: number; protein_g: number; carb_g: number; fat_g: number } {
  const s = { kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0 };
  for (const i of items) { s.kcal += i.kcal; s.protein_g += i.protein_g; s.carb_g += i.carb_g; s.fat_g += i.fat_g; }
  return { kcal: r1(s.kcal), protein_g: r1(s.protein_g), carb_g: r1(s.carb_g), fat_g: r1(s.fat_g) };
}

/** Número finito dentro de [0, max], uma casa; qualquer outra coisa vira null (a tela pede para conferir). */
export function clampNum(v: unknown, max: number): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".")) : NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  return r1(Math.min(n, max));
}

/** Calorias que os macros explicam (4/4/9). Fora de ±40% (com folga de 30 kcal) = valores que não fecham. */
export function macrosDisagree(i: Pick<FoodItem, "kcal" | "protein_g" | "carb_g" | "fat_g">): boolean {
  const fromMacros = i.protein_g * 4 + i.carb_g * 4 + i.fat_g * 9;
  return Math.abs(fromMacros - i.kcal) > Math.max(30, i.kcal * 0.4);
}

export const capItems = (items: FoodItem[]): FoodItem[] => items.slice(0, MAX_ITEMS);
