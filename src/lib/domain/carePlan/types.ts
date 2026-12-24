// Plano de consulta e retorno (#3428 C15): módulos e o que fica guardado. O texto de cada módulo vem da ficha;
// o que o profissional reescreve fica marcado e nunca é trocado sozinho.
import type { ReturnReportSource } from "../returnReport";

export type ModuleKey =
  | "capa" | "prioridades" | "diagnosticos" | "exames" | "composicao" | "alimentacao" | "treino" | "cardio"
  | "suplementos" | "manipulados" | "medicamentos" | "pele" | "cronograma" | "rotina";

/** core = sai sempre; whenData = ligado quando há dado; optional = o profissional liga. */
export type ModuleMode = "core" | "whenData" | "optional";

export interface ModuleDef {
  key: ModuleKey;
  title: string;
  mode: ModuleMode;
  /** De onde o texto vem, dito na tela. */
  source: string;
  /** Aba da ficha onde a fonte é editada; null = não há tela própria (texto do profissional). */
  tab: { tab: string; sub?: string } | "atendimento" | null;
}

export const MODULES: readonly ModuleDef[] = [
  { key: "capa", title: "Capa", mode: "core", source: "Cadastro e consulta", tab: { tab: "resumo" } },
  { key: "prioridades", title: "Prioridades do ciclo", mode: "core", source: "Condutas da consulta", tab: "atendimento" },
  { key: "diagnosticos", title: "Diagnósticos e hipóteses", mode: "whenData", source: "Fechamento da consulta", tab: "atendimento" },
  { key: "exames", title: "Leitura dos exames", mode: "whenData", source: "Exames anexados e pedidos", tab: { tab: "documentos" } },
  { key: "composicao", title: "Composição corporal", mode: "whenData", source: "Avaliações e pesagens", tab: { tab: "evolucao" } },
  { key: "alimentacao", title: "Alimentação", mode: "core", source: "Plano alimentar em uso", tab: { tab: "planos", sub: "alimentar" } },
  { key: "treino", title: "Musculação e mobilidade", mode: "core", source: "Plano de treino em uso", tab: { tab: "planos", sub: "treino" } },
  { key: "cardio", title: "Cardio", mode: "optional", source: "Plano de treino em uso", tab: { tab: "planos", sub: "treino" } },
  { key: "suplementos", title: "Suplementação", mode: "whenData", source: "Prescrições cadastradas", tab: { tab: "planos", sub: "suplementos" } },
  { key: "manipulados", title: "Manipulados", mode: "optional", source: "Texto do profissional", tab: null },
  { key: "medicamentos", title: "Medicamentos e injetáveis", mode: "optional", source: "Prescrições e aplicações", tab: { tab: "planos", sub: "medicamentos" } },
  { key: "pele", title: "Pele, cabelo e outros cuidados", mode: "optional", source: "Texto do profissional", tab: null },
  { key: "cronograma", title: "Cronograma e pendências", mode: "core", source: "Datas, aplicações e exames pedidos", tab: { tab: "resumo" } },
  { key: "rotina", title: "Rotina em uma página", mode: "core", source: "Montada com os módulos ligados", tab: null },
];

/** Medicamento ou suplemento prescrito e vigente. `text` é a linha do plano, com a dose como está no cadastro. */
/** `when` = horário ou frequência como no cadastro; só serve para saber o momento do dia. */
export interface Prescription { name: string; kind: "medication" | "supplement"; text: string; time: string | null; when?: string | null }
/** Colunas do plano; "outro" = o cadastro diz o momento, mas não é uma das quatro. */
export type Moment = "manha" | "pretreino" | "refeicoes" | "noite" | "outro";
export type RoutineKind = "treino" | "medicamento" | "habito";
export interface ExamReading { docId: string; lines: string[] }
export interface Diagnosis { id: string; text: string; cid: string | null }

export interface PlanSource extends ReturnReportSource {
  prescriptions: Prescription[];
  /** Próximas aplicações (só as previstas). */
  applications: Array<{ name: string; on: string; dose: string | null }>;
  diagnoses: Diagnosis[];
  /** Toda hipótese que o paciente NÃO pode ver (fechamento sem "visível ao paciente" e campos de hipótese do prontuário). */
  hidden: string[];
  /** Texto de exame lido automaticamente (IA), por arquivo. */
  readings: ExamReading[];
  /** Linhas da última avaliação corporal. */
  body: string[];
  pendingExams: string[];
  /** Treinos com registro no app desde `since` (aaaa-mm-dd). */
  logged?: { workoutIds: string[]; since: string } | null;
}

export interface ModuleState {
  /** null = segue o padrão do módulo. */
  on: boolean | null;
  /** Texto reescrito à mão (uma linha por item); null = segue a fonte. */
  text: string | null;
  /** Marca da fonte no momento da edição: se mudar, a tela avisa. */
  base: string | null;
  by?: string | null;
  at?: string | null;
}

export interface Check { mark: string; by: string | null; at: string }

export interface PrintedSection {
  key: ModuleKey;
  title: string;
  /** Todo texto do PDF sai daqui (já passou pelas travas). Vazio = módulo ligado sem dado. */
  lines: string[];
  /** Reescrito à mão: sai como está, sem rearranjo. */
  edited?: boolean;
  /** Só marcações, paralelas a `lines`. */
  focus?: number[];
  since?: string;
  moments?: Moment[][];
  kinds?: RoutineKind[];
}

export interface PlanContent {
  version: 2;
  periodFrom: string | null;
  modules: Partial<Record<ModuleKey, ModuleState>>;
  /** Diagnósticos marcados "visível ao paciente" (desligado por padrão). */
  visibleDx: string[];
  /** Exames lidos por IA já conferidos, por arquivo. */
  checks: Record<string, Check>;
  /** Exatamente o que vai no PDF; gravado na aprovação. */
  printed?: PrintedSection[];
}
