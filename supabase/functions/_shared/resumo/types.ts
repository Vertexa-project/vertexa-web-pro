// Resumo por IA (cartão #2576): tipos comuns à Edge Function vertexa-resumo-ia e aos testes. Sem Deno/DOM.
export type SummaryKind = "pre_consulta" | "retorno";
export type SourceKind = "ficha" | "pre_consulta" | "exame" | "atendimento" | "documento" | "peso";

/** De onde veio a informação (mostrado ao profissional como "Fontes usadas"). */
export interface Source { id: string; kind: SourceKind; label: string; date: string | null }
/** Um dado real, já recortado, que o resumo pode usar. O resumo NUNCA diz nada que não esteja em um Fact. */
export interface Fact { id: string; sourceId: string; topic: string; text: string; date: string | null }
export interface FactSet { kind: SummaryKind; facts: Fact[]; sources: Source[]; notes: string[] }

export interface SummaryBullet { topic: string; text: string; date: string | null; sources: string[] }
export interface SummaryContent { bullets: SummaryBullet[]; notes: string[] }

export const MAX_BULLETS = 30;
export const MAX_TEXT = 420;
