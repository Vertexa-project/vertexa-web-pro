// Guia educativo de IC (Quadro #3183, fase 2 da VertexAI): tipos compartilhados entre a Edge Function (Deno), o painel (navegador) e os testes.
// Sem I/O. A biblioteca (textos aprovados + ilustrações) vem do banco por clínica; o documento gerado é um JSON no schema guia_educativo do cliente.

export const GUIA_IC_MODELO = "ic_coracao_em_equilibrio";
export const GUIA_IC_CONDICAO = "insuficiencia_cardiaca";
/** Versão do prompt de sistema (gravada em cada geração). Mudou o texto do prompt: mude aqui. */
export const GUIA_PROMPT_VERSION = "guia-ic-prompt-v1";
export const GUIA_DOC_VERSAO = 1;

export const PLANO_CAMPOS = [
  "causa",
  "peso_referencia_kg",
  "limite_alerta_peso",
  "limite_liquidos_ml",
  "sal",
  "atividade",
  "medicamentos",
  "vacinas",
  "retorno",
  "contato_equipe",
] as const;
export type PlanoCampo = (typeof PLANO_CAMPOS)[number];

/** Os únicos campos que a IA pode preencher (a partir do texto do prontuário). O resto vem do código ou fica para o profissional. */
export const IA_CAMPOS = ["causa", "limite_liquidos_ml", "sal", "atividade", "vacinas"] as const;
export type IaCampo = (typeof IA_CAMPOS)[number];

/** Rótulo curto de cada campo (editor, pendências, relatório). */
export const CAMPO_ROTULO: Record<PlanoCampo, string> = {
  causa: "Causa da IC",
  peso_referencia_kg: "Peso de referência (kg)",
  limite_alerta_peso: "Limite de alerta para ganho de peso",
  limite_liquidos_ml: "Orientação de líquidos",
  sal: "Orientação de sal e alimentação",
  atividade: "Atividade física combinada",
  medicamentos: "Medicamentos, doses e horários",
  vacinas: "Próxima vacina",
  retorno: "Próximo retorno",
  contato_equipe: "Contato da equipe e horário",
};

export type CampoOrigem = "prontuario" | "ia" | "manual" | "vazio";

export interface CampoValor {
  valor: string;
  /** true = o profissional ainda não conferiu (ou falta dado). Campo com valor e confirmar=true bloqueia a aprovação. */
  confirmar: boolean;
  /** O que falta ou o que conferir (texto curto). */
  falta: string | null;
  origem: CampoOrigem;
}

export interface MedItem {
  nome: string;
  dose: string | null;
  via: string | null;
  frequencia: string | null;
}

export interface SecaoDoc {
  id_biblioteca: string;
  ilustracao_id: string | null;
  /** Reservado: na v1 os textos são os aprovados, sem adaptação (a IA não reescreve). */
  texto_adaptado: string | null;
  incluir: boolean;
}

export interface GuiaDoc {
  versao: number;
  modelo: string;
  condicao: string;
  secoes: SecaoDoc[];
  meu_plano_individual: Record<PlanoCampo, CampoValor>;
  /** Cópia da prescrição cadastrada no momento da geração; a aprovação compara com a prescrição atual. */
  medicamentos_lista: MedItem[];
  pendencias: string[];
  /** Nome e registro que saem no rodapé do PDF. */
  profissional_nome: string;
  profissional_registro: string;
}

// ---------------------------------------------------------------- biblioteca (por clínica)
export interface LibIlustracao {
  arquivo: string;
  descricao: string;
}
export interface LibSecao {
  id: string;
  titulo: string;
  obrigatoria: boolean;
  ilustracoes_permitidas: string[];
  ilustracao_padrao: string | null;
  // deno-lint-ignore no-explicit-any
  dados: Record<string, any>;
}
export interface Biblioteca {
  versao: string;
  modelo: { id: string; condicao: string; nome: string; titulo: string; subtitulo: string; fonte?: string };
  ilustracoes: Record<string, LibIlustracao>;
  secoes: LibSecao[];
}

// ---------------------------------------------------------------- fatos do prontuário (RPC guide_patient_facts)
export interface GuiaFacts {
  paciente: { idade: number | null; sexo: "f" | "m" | null };
  /** Identidade: NUNCA vai ao modelo. Só serve para limpar o texto clínico e conferir o que sai. */
  identidade: { nome: string | null; email: string | null; telefone: string | null; nascimento: string | null; documento: string | null; endereco: string | null };
  peso: { kg: number; data: string } | null;
  medicamentos: MedItem[];
  retorno: { data: string; titulo: string; origem: "agenda" | "cronograma" } | null;
  contato: { telefone: string | null };
  texto_clinico: Array<{ data: string; tipo: string; texto: string }>;
}

// ---------------------------------------------------------------- saída da IA (schema do cliente + campos com confirmar)
export interface IaCampoSaida {
  valor: string | null;
  confirmar: boolean;
  falta: string | null;
}
export interface IaSaida {
  condicao: string;
  secoes: Array<{ id_biblioteca: string; ilustracao_id: string | null; texto_adaptado: string | null }>;
  meu_plano_individual: Record<IaCampo, IaCampoSaida>;
  pendencias: string[];
}

export type GuiaModo = "demo" | "openai";
