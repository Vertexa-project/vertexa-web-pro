// Alimentos sintéticos para testes e para o PDF de exemplo (valores por 100 g inventados para o layout; não são da TACO).
import type { Food } from "./types";
import { normalizeName } from "./normalize";

function f(id: string, name: string, over: Partial<Food> = {}): Food {
  return { id, name, source: "TACO", taco_name: null, category: null, brand: null, emoji: null, household_default: null, grams_per_unit: null, base_unit: "g", kcal_100: null, protein_100: null, carb_100: null, fat_100: null, name_norm: normalizeName(name), ...over };
}

export const SAMPLE_FOODS: Food[] = [
  f("f-ovo", "Ovo cozido", { emoji: "🥚", grams_per_unit: 50, kcal_100: 146, protein_100: 13.3, carb_100: 0.6, fat_100: 9.5 }),
  f("f-pao", "Pão francês", { emoji: "🥖", grams_per_unit: 50, kcal_100: 300, protein_100: 8, carb_100: 58.6, fat_100: 3.1 }),
  f("f-pao-int", "Pão integral", { emoji: "🍞", grams_per_unit: 25, kcal_100: 253, protein_100: 9.4, carb_100: 49.9, fat_100: 3.7 }),
  f("f-leite", "Leite integral", { emoji: "🥛", base_unit: "ml", grams_per_unit: 200, kcal_100: 61, protein_100: 3.2, carb_100: 4.6, fat_100: 3.3 }),
  f("f-mamao", "Mamão", { emoji: "🍈", kcal_100: 40, protein_100: 0.5, carb_100: 10.4, fat_100: 0.1 }),
  f("f-aveia", "Aveia em flocos", { emoji: "🌾", kcal_100: 394, protein_100: 13.9, carb_100: 66.6, fat_100: 8.5 }),
  f("f-banana", "Banana", { emoji: "🍌", grams_per_unit: 80, kcal_100: 98, protein_100: 1.3, carb_100: 26, fat_100: 0.1 }),
  f("f-frango", "Frango grelhado", { emoji: "🍗", kcal_100: 159, protein_100: 32, carb_100: 0, fat_100: 2.5 }),
  f("f-arroz", "Arroz cozido", { emoji: "🍚", kcal_100: 128, protein_100: 2.5, carb_100: 28.1, fat_100: 0.2 }),
  f("f-feijao", "Feijão cozido", { emoji: "🫘", kcal_100: 76, protein_100: 4.8, carb_100: 13.6, fat_100: 0.5 }),
  f("f-whey", "Whey protein", { source: "rotulo", emoji: "💪", brand: "Marca X", kcal_100: 400, protein_100: 80, carb_100: 8, fat_100: 6 }),
  f("f-rotulo-vazio", "Barra de cereal Y", { source: "rotulo", emoji: "🍫", brand: "Marca Y" }),
  f("f-peixe", "Peixe", { source: "biblioteca", emoji: "🐟" }),
];
