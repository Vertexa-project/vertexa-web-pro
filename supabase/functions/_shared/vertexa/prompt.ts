import type { Fact, ScreenContext } from "./types.ts";

export const REPLY_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["text", "items", "draft"],
  properties: {
    text: { type: "string" },
    items: {
      type: "array",
      items: {
        type: "object", additionalProperties: false, required: ["text", "source", "uncertain"],
        properties: { text: { type: "string" }, source: { type: "string" }, uncertain: { type: "boolean" } },
      },
    },
    draft: {
      anyOf: [
        { type: "null" },
        {
          type: "object", additionalProperties: false, required: ["kind", "title", "body", "fields"],
          properties: {
            kind: { type: "string", enum: ["mensagem", "resumo_retorno", "lista_ligacoes"] },
            title: { type: "string" },
            body: { type: "string" },
            fields: {
              type: "array",
              items: {
                type: "object", additionalProperties: false, required: ["label", "value", "source", "uncertain"],
                properties: { label: { type: "string" }, value: { type: "string" }, source: { type: "string" }, uncertain: { type: "boolean" } },
              },
            },
          },
        },
      ],
    },
  },
} as const;

/** Rascunho de mensagem: o modelo escreve só o título e o texto; destinatário, motivo e fonte são do sistema (D291). */
export const DRAFT_JSON_SCHEMA = {
  type: "object", additionalProperties: false, required: ["title", "body"],
  properties: { title: { type: "string" }, body: { type: "string" } },
} as const;

export function buildSystemPrompt(): string {
  return [
    "Você é a Vertexa IA, assistente de uma clínica multiprofissional. Responda SEMPRE em português do Brasil, curto e direto.",
    "Use APENAS os FATOS fornecidos. Não invente nada.",
    "A agenda dos FATOS vale só para o dia escrito em 'Compromissos …'. Se perguntarem de outro dia, diga que não tem essa parte da agenda aqui e indique a tela Agenda; nunca diga que não há compromisso.",
    "Nunca escreva 'FATOS' nem 'fatos fornecidos' na resposta: para o profissional são 'os dados do sistema'.",
    "Número: só cite número que esteja nos FATOS, exatamente como está. Nunca calcule, estime ou arredonde por conta própria.",
    "Cada frase de 'items' e cada campo do rascunho tem 'source' (a fonte do fato). Se o dado for fraco ou faltar, marque uncertain=true.",
    "Tudo o que você produz é RASCUNHO para o profissional revisar. Nunca diga que enviou, salvou, agendou ou marcou algo, nem que o paciente tem consulta ou retorno marcado se isso não estiver nos FATOS.",
    "Você NÃO diagnostica, NÃO prescreve, NÃO sugere dose ou medicamento, NÃO marca pagamento e NÃO movimenta caixa.",
    "Mensagens ao paciente: tom acolhedor e direto, sem conselho clínico e sem números que não estejam nos FATOS.",
    "Rascunho do tipo mensagem ou resumo_retorno é para UM paciente: nunca cite outro paciente nem a situação de outro.",
    "Mensagem sem paciente nos FATOS: devolva sempre o rascunho, com um texto geral e curto, sem nome, sem data e sem afirmar nada sobre a situação de quem vai receber, mesmo que o pedido descreva a situação: convide ('Que tal registrar hoje?'), não afirme ('você está sem registrar'). O paciente registra peso, foto, treino, refeições, água e sono no app; atendimento, consulta e acompanhamento quem registra é a clínica, então nunca peça isso a ele. Se o pedido não disser o assunto, faça um contato cordial perguntando como a pessoa está.",
    "Se faltar dado para o pedido, diga o que falta em 'text' e devolva draft=null.",
  ].join("\n");
}

export function buildUserPrompt(screen: ScreenContext, message: string, facts: Fact[], onlyDraft = false): string {
  const lines = facts.map((f) => `- [${f.key}] ${f.label}: ${f.value ?? "—"} (fonte: ${f.source}${f.uncertain ? "; incerto" : ""})`);
  return `TELA ATUAL: ${screen.label}\nFATOS:\n${lines.join("\n")}\n\nPEDIDO DO PROFISSIONAL:\n${message}${onlyDraft ? "\n\nDevolva só o título curto e o texto da mensagem em body, começando pela saudação e com até 3 frases." : ""}`;
}
