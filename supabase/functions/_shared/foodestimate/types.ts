// Estimativa do que o paciente comeu (Quadro #2575). Tipos e textos comuns à função vertexa-food-estimate (modo demonstração e IA).
export interface FoodItem {
  name: string;
  quantity_text: string;
  kcal: number;
  protein_g: number;
  carb_g: number;
  fat_g: number;
  /** true = o paciente deve conferir com atenção (não reconhecido, foto sem leitura ou valores que não fecham). */
  uncertain: boolean;
  /** Só no modo demonstração: gramas e valores por 100 g usados na conta (a resposta nova precisa deles). */
  grams?: number;
  per100?: [number, number, number, number];
}

export interface FoodEstimate {
  mode: "demo" | "openai";
  items: FoodItem[];
  total: { kcal: number; protein_g: number; carb_g: number; fat_g: number };
  /** Aviso que a tela mostra junto do resultado. */
  notice: string;
}

export const DAILY_LIMIT = 30;
/** Fotos por paciente por dia (Quadro #3429): a foto custa mais; o texto segue em DAILY_LIMIT. */
export const PHOTO_DAILY_LIMIT = 8;
/** Faixa mostrada na foto: o prato não é pesado, então o total é uma faixa (±12%). */
export const PHOTO_BAND = 0.12;
export const MAX_TEXT = 600;
export const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
export const MAX_ITEMS = 30;

export const NOTICE_DEMO = "Estimativa de exemplo: ainda não estamos usando a inteligência artificial, então os valores vêm de uma tabela pequena de alimentos comuns. Confira e corrija antes de salvar.";
export const NOTICE_DEMO_PHOTO = "Estimativa de exemplo: sem a inteligência artificial não consigo ler a foto. Escreva o que comeu ou preencha os valores você mesmo.";
export const NOTICE_AI = "Estimativa feita por inteligência artificial. Os valores são aproximados: confira e corrija antes de salvar.";
export const NOTICE_AI_PHOTO = "Estimativa feita por inteligência artificial a partir da foto: o total é uma faixa (± 12%), porque o prato não foi pesado. Confira os itens e as gramas antes de salvar.";
export const NOTICE_NOT_FOOD = "Não consegui reconhecer o prato. Tire outra foto ou escreva o que você comeu.";
export const NOTICE_AI_DOWN = "A inteligência artificial não respondeu agora; usei a tabela de exemplo. Confira e corrija antes de salvar.";
