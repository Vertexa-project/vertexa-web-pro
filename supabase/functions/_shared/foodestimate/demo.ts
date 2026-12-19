// Modo demonstração (sem OPENAI_API_KEY): tabela pequena de alimentos comuns, determinística. Valores por 100 g (ou 100 ml), aproximados da TACO.
import { capItems, sumItems } from "./totals.ts";
import { MAX_TEXT, NOTICE_DEMO, NOTICE_DEMO_PHOTO, type FoodEstimate, type FoodItem } from "./types.ts";

interface Food {
  label: string;
  keys: string[];              // palavras que reconhecem o alimento (sem acento, minúsculas); a mais longa que casar vence
  per100: [number, number, number, number]; // kcal, proteína, carboidrato, gordura por 100 g/ml
  unitG: number;               // gramas de 1 unidade ("1 fatia", "1 lata"...) quando a pessoa não diz o peso
}

export const FOODS: Food[] = [
  { label: "Pizza de calabresa", keys: ["pizza de calabresa", "calabresa"], per100: [270, 11, 28, 12], unitG: 110 },
  { label: "Pizza", keys: ["pizza"], per100: [266, 11, 33, 10], unitG: 100 },
  { label: "Refrigerante de cola", keys: ["coca", "refrigerante", "guarana", "pepsi", "fanta"], per100: [42, 0, 10.6, 0], unitG: 350 },
  { label: "Suco de laranja", keys: ["suco de laranja", "suco"], per100: [45, 0.7, 10, 0.2], unitG: 200 },
  { label: "Cerveja", keys: ["cerveja", "chopp"], per100: [43, 0.5, 3.6, 0], unitG: 350 },
  { label: "Café sem açúcar", keys: ["cafe"], per100: [2, 0.1, 0, 0], unitG: 50 },
  { label: "Leite integral", keys: ["leite"], per100: [61, 3.2, 4.8, 3.3], unitG: 200 },
  { label: "Iogurte natural", keys: ["iogurte"], per100: [61, 3.5, 4.7, 3.3], unitG: 170 },
  { label: "Arroz branco cozido", keys: ["arroz"], per100: [128, 2.5, 28, 0.2], unitG: 150 },
  { label: "Feijão cozido", keys: ["feijao"], per100: [76, 4.8, 13.6, 0.5], unitG: 100 },
  { label: "Macarrão cozido", keys: ["macarrao", "espaguete", "massa"], per100: [158, 5.8, 31, 0.9], unitG: 140 },
  { label: "Frango grelhado", keys: ["frango", "peito de frango"], per100: [159, 32, 0, 3], unitG: 100 },
  { label: "Bife grelhado", keys: ["bife", "carne"], per100: [220, 26, 0, 12], unitG: 100 },
  { label: "Ovo frito", keys: ["ovo frito"], per100: [196, 14, 0.8, 15], unitG: 50 },
  { label: "Ovo cozido", keys: ["ovo"], per100: [155, 13, 1.1, 11], unitG: 50 },
  { label: "Pão francês", keys: ["pao frances", "paozinho", "pao"], per100: [300, 8, 58, 3], unitG: 50 },
  { label: "Pão de forma", keys: ["pao de forma"], per100: [253, 9, 49, 3], unitG: 25 },
  { label: "Queijo mussarela", keys: ["queijo", "mussarela"], per100: [330, 22, 3, 25], unitG: 20 },
  { label: "Presunto", keys: ["presunto"], per100: [145, 18, 1.5, 7], unitG: 15 },
  { label: "Hambúrguer com pão", keys: ["hamburguer", "x-burger", "xburger", "lanche"], per100: [250, 13, 25, 11], unitG: 200 },
  { label: "Batata frita", keys: ["batata frita"], per100: [312, 3.4, 41, 15], unitG: 100 },
  { label: "Salada de folhas e tomate", keys: ["salada", "alface"], per100: [15, 1, 3, 0.2], unitG: 100 },
  { label: "Banana", keys: ["banana"], per100: [89, 1.1, 23, 0.3], unitG: 90 },
  { label: "Maçã", keys: ["maca"], per100: [52, 0.3, 14, 0.2], unitG: 130 },
  { label: "Aveia em flocos", keys: ["aveia"], per100: [394, 14, 67, 8], unitG: 15 },
  { label: "Whey protein", keys: ["whey"], per100: [400, 80, 8, 6], unitG: 30 },
  { label: "Pasta de amendoim", keys: ["pasta de amendoim", "amendoim"], per100: [588, 25, 20, 50], unitG: 15 },
  { label: "Chocolate", keys: ["chocolate", "bombom"], per100: [540, 7, 60, 30], unitG: 25 },
  { label: "Tapioca com recheio simples", keys: ["tapioca"], per100: [240, 2, 55, 1], unitG: 100 },
];

const norm = (s: string): string => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const NUM_WORDS: Record<string, number> = { meia: 0.5, meio: 0.5, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, dez: 10 };
const GRAMS_UNITS: Record<string, number> = { g: 1, gr: 1, grama: 1, gramas: 1, kg: 1000, ml: 1, l: 1000, litro: 1000, litros: 1000 };
const UNIT_RE = "(?:g|gr|gramas?|kg|ml|l|litros?|fatias?|latas?|copos?|colher(?:es)?|conchas?|pratos?|por(?:c|ç)(?:ao|oes)|xicaras?|unidades?|potes?|files?|bifes?|pedacos?|barras?|scoops?|dose|doses)";
const QTY_RE = new RegExp(`^\\s*(\\d+(?:[.,]\\d+)?|meia|meio|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|dez)?\\s*(${UNIT_RE})?\\b`);

function match(segment: string): Food | null {
  const n = norm(segment);
  let best: { f: Food; len: number } | null = null;
  for (const f of FOODS) for (const k of f.keys) if (new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(n) && (!best || k.length > best.len)) best = { f, len: k.length };
  return best ? best.f : null;
}

function quantity(segment: string, food: Food): { grams: number; text: string } {
  const m = QTY_RE.exec(norm(segment));
  const word = m?.[1];
  const num = word == null ? null : /^\d/.test(word) ? Number(word.replace(",", ".")) : NUM_WORDS[word] ?? null;
  const unit = m?.[2] ? m[2].replace(/s$/, "") : null;
  const unitKey = m?.[2] ?? "";
  const gramsFactor = GRAMS_UNITS[unitKey] ?? GRAMS_UNITS[unitKey.replace(/s$/, "")];
  if (num != null && gramsFactor != null) return { grams: Math.min(num * gramsFactor, 3000), text: `${String(num).replace(".", ",")} ${unitKey}`.trim() };
  const count = num ?? 1;
  const g = Math.min(count * food.unitG, 3000);
  const shown = num == null ? "1 porção" : `${String(num).replace(".", ",")}${unit ? ` ${unitKey}` : " un."}`;
  return { grams: g, text: shown };
}

const r1 = (n: number): number => Math.round(n * 10) / 10;

export function estimateDemo(text: string | null, hasPhoto: boolean): FoodEstimate {
  const clean = (text ?? "").trim().slice(0, MAX_TEXT);
  if (!clean) {
    // Foto sem texto: sem IA não há como ler o prato. Um item vazio para a pessoa preencher, nunca um número inventado.
    const items: FoodItem[] = hasPhoto ? [{ name: "Prato da foto", quantity_text: "", kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0, uncertain: true }] : [];
    return { mode: "demo", items, total: sumItems(items), notice: hasPhoto ? NOTICE_DEMO_PHOTO : NOTICE_DEMO };
  }
  const segments = clean.split(/\s*(?:(?<!\d),|,(?!\d)|;|\+|\n|\se\s)\s*/).map((s) => s.trim()).filter(Boolean);
  const items: FoodItem[] = segments.map((seg) => {
    const food = match(seg);
    if (!food) return { name: seg.slice(0, 80), quantity_text: "", kcal: 0, protein_g: 0, carb_g: 0, fat_g: 0, uncertain: true };
    const q = quantity(seg, food);
    const k = q.grams / 100;
    return { name: food.label, quantity_text: q.text, kcal: r1(food.per100[0] * k), protein_g: r1(food.per100[1] * k), carb_g: r1(food.per100[2] * k), fat_g: r1(food.per100[3] * k), uncertain: false, grams: q.grams, per100: food.per100 };
  });
  const capped = capItems(items);
  const unknown = capped.some((i) => i.uncertain);
  return {
    mode: "demo", items: capped, total: sumItems(capped),
    notice: unknown ? `${NOTICE_DEMO} Alguns itens não estão na tabela de exemplo: preencha os valores deles.` : NOTICE_DEMO,
  };
}
