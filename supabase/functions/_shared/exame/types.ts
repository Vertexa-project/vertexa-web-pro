// Pedido de exames (#2660 E3): tipos comuns à Edge Function vertexa-exame-justificativa e aos testes. Sem Deno/DOM.
export interface ExamTemplateInput { id: string; title: string; requests: string; baseJustification: string }
/** Um dado real do atendimento, já recortado. A justificativa NUNCA diz nada que não esteja nos fatos nem na justificativa base do modelo. */
export interface ExamFact { id: string; label: string; text: string }
export interface ExamContext { encounterDate: string | null; facts: ExamFact[]; /** dados ajustados pela médica: valem no lugar dos fatos */ custom?: string }
export interface ExamJustification { templateId: string; text: string; mode: "demo" | "openai"; notes: string[] }

export const MAX_JUSTIFICATION = 2000;
