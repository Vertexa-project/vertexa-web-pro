// Plano alimentar compartilhável (Quadro #3181). Estrutura da especificação: Plano / Refeição / Opção / Item / Orientação.
// O mesmo formato é gravado em meal_share_plans.data (jsonb validado no banco por private.meal_share_plan_valid).

export type ShareUnit = "g" | "ml" | "un";
export type FoodSource = "TACO" | "rotulo" | "biblioteca";

/** Alimento da base (food_catalog). Nutrientes por 100 g (ou 100 ml); nulo = sem valor cadastrado. */
export interface Food {
  id: string;
  name: string;
  source: FoodSource;
  taco_name: string | null;
  category: string | null;
  brand: string | null;
  emoji: string | null;
  household_default: string | null;
  grams_per_unit: number | null;
  base_unit: "g" | "ml";
  kcal_100: number | null;
  protein_100: number | null;
  carb_100: number | null;
  fat_100: number | null;
  name_norm: string;
}

export interface ShareItem {
  id: string;
  /** Nome mostrado no PDF (do alimento ligado ou texto livre). */
  nome: string;
  alimento_id: string | null;
  quantidade: number | null;
  unidade: ShareUnit;
  medida_caseira: string;
}

export interface ShareOption {
  letra: string;
  nome: string;
  observacao?: string;
  incluida: boolean;
  ordem: number;
  itens: ShareItem[];
  /** Posição da opção no plano de origem: acompanha a opção quando ela muda de letra. Ausente na opção criada no rascunho. */
  origem?: number;
}

export interface ShareMeal {
  id: string;
  nome: string;
  horario: string;
  emoji: string;
  ordem: number;
  /** Itens repetidos em todas as opções ("Em todas"). */
  itens_comuns: ShareItem[];
  opcoes: ShareOption[];
  aviso?: string;
  /** Refeição extra (ex.: leite livre): não tem página própria, vai em "Na sua rotina" e entra no total do dia. */
  extra?: boolean;
  /** Posição em base.refeicoes: continua certa quando o nome ou o horário mudam no rascunho. */
  origem?: number;
}

export interface ShareGuidance {
  id: string;
  emoji: string;
  titulo: string;
  texto: string;
  ordem: number;
  /** Sem refeição = página "Na sua rotina". */
  refeicao_id: string | null;
}

export interface SharePlan {
  versao: 1;
  paciente_nome: string;
  saudacao: string;
  faixa_kcal_min: number | null;
  faixa_kcal_max: number | null;
  refeicoes: ShareMeal[];
  orientacoes: ShareGuidance[];
  rodape: { profissional_nome: string; registro: string };
  /** De qual versão do plano alimentar este rascunho saiu, com as calorias que ela tinha. Ausente nos rascunhos anteriores à D304. */
  base?: { chave: string; refeicoes: ShareBaseMeal[] };
}

/** Refeição do plano alimentar no momento em que o rascunho foi montado (nomes de campo do plano). */
export interface ShareBaseMeal {
  name: string | null;
  time: string | null;
  items: string[] | null;
  calories: number | null;
  partial_calories?: number | null;
  options?: Array<{ items: string[]; calories: number | null }> | null;
  /** Soma dos alimentos de cada opção (por ordem) na montagem: o que mudar depois no rascunho soma ou desconta daqui. */
  calc: number[];
}

export interface GuidanceModel {
  id: string;
  name: string;
  orientations: Array<{ emoji: string; titulo: string; texto: string }>;
  is_seed: boolean;
}

export interface Macros {
  kcal: number;
  protein: number;
  carb: number;
  fat: number;
}

export const MAX_OPTIONS = 8;
export const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"] as const;
