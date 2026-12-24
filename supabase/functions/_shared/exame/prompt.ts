// Pedido de exames (#2660 E3): instruções e dados enviados à OpenAI (só quando há OPENAI_API_KEY).
import { contextSentence } from "./demo.ts";
import type { ExamContext, ExamTemplateInput } from "./types.ts";

export const JUSTIFICATION_JSON_SCHEMA = {
  type: "object", additionalProperties: false, required: ["justification"],
  properties: { justification: { type: "string", description: "Justificativa clínica do pedido, em português do Brasil, de 2 a 5 frases." } },
} as const;

export const buildSystemPrompt = (): string => [
  "Você ajuda uma médica a escrever a justificativa clínica de um pedido de exame, em português do Brasil, em tom técnico e objetivo (2 a 5 frases).",
  "Use SOMENTE os dados do atendimento e a justificativa base do modelo que vierem na mensagem.",
  "Não invente diagnóstico, sintoma, medicação, resultado, data nem número. Não repita nome nem documento do paciente.",
  "Se não houver justificativa base, NÃO diga que órgão, região, função ou doença o exame avalia, a não ser que esteja escrito no nome do exame ou nos dados: diga só que o exame foi solicitado e o que os dados registram.",
  "Se os dados do atendimento forem poucos, mantenha a justificativa base e acrescente apenas o que existir.",
  "Escreva a justificativa como a médica escreveria (ex.: \"Paciente em acompanhamento para …\"), sem saudação e sem listar as orientações.",
].join("\n");

export const buildUserPrompt = (t: ExamTemplateInput, ctx: ExamContext): string =>
  [`Exame: ${t.title}`, `O que é solicitado: ${t.requests}`, `Justificativa base do modelo: ${t.baseJustification || "(sem justificativa base)"}`,
    `Dados do atendimento: ${contextSentence(ctx) || "(nenhum registrado)"}`].join("\n");
