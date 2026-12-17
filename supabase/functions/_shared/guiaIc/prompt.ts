// Prompt, payload e schema da VertexAI para o guia de IC (Quadro #3183). Texto do prompt do cliente (prompt_sistema_vertexai.md, rascunho v1)
// acrescido das regras deste modelo. O payload NUNCA leva nome, CPF, endereço, telefone, e-mail nem data de nascimento do paciente.
import { assertNoIdentity, scrubText } from "./privacy.ts";
import { GUIA_IC_CONDICAO, IA_CAMPOS, type Biblioteca, type GuiaFacts } from "./types.ts";

export const SYSTEM_PROMPT = `Você é a VertexAI, assistente de documentação clínica da Vertexa. Você prepara rascunhos de documentos para o paciente a partir dos dados do prontuário. O profissional revisa, edita e aprova antes de qualquer envio.

## Entrada que você recebe
- modelo escolhido pelo profissional: guia educativo de insuficiência cardíaca (Coração em Equilíbrio)
- dados do paciente: idade, sexo e trechos escritos do prontuário (anamnese, conduta). Não há nome nem contato.
- biblioteca aprovada da clínica: lista de seções com id e ilustrações permitidas por id

## Saída
Somente JSON válido no schema pedido. Nada de HTML, nada de texto fora do JSON.

## Regras que não mudam
1. Use só dados presentes na entrada. Se faltar algo, deixe o campo com "confirmar": true, "valor" vazio e um texto curto do que falta em "falta".
2. Medicamentos, doses e horários vêm apenas da prescrição, que o sistema preenche. Você não escreve medicamento, dose nem horário.
3. Números vêm com o valor escrito no prontuário. Não arredonde, não interprete fora do que o profissional escreveu.
4. Conteúdo educativo: escolha e ordene seções da biblioteca aprovada pelo id. Não crie orientação clínica nova e não reescreva os textos ("texto_adaptado" sempre null).
5. Marcas comerciais só aparecem se estiverem na prescrição do profissional.
6. Linguagem: português do Brasil, segunda pessoa, frases curtas, nível de leitura de ensino fundamental. Sem emoji. Sem travessão.
7. Ilustrações: escolha pelo id da biblioteca. Não descreva nem gere imagem.
8. A seção de sinais de alerta (sinais_de_alerta) entra sempre, com o bloco padrão da biblioteca.
9. Em "meu_plano_individual" preencha só: causa, limite_liquidos_ml, sal, atividade e vacinas. Preencha um campo apenas quando o prontuário disser isso com clareza (por exemplo, a causa da IC, um limite de líquidos em ml, a orientação de sal, a atividade combinada, a vacina indicada). Copie o que está escrito, sem completar. Sem dado: valor vazio e confirmar true.
10. Ao final, liste em "pendencias" tudo que o profissional precisa conferir.`;

const campoSchema = {
  type: "object",
  additionalProperties: false,
  required: ["valor", "confirmar", "falta"],
  properties: { valor: { type: ["string", "null"] }, confirmar: { type: "boolean" }, falta: { type: ["string", "null"] } },
} as const;

/** Schema do cliente (guia_educativo.schema.json) fechado para o modo estrito do provedor. */
export function iaSchema(lib: Biblioteca): Record<string, unknown> {
  const ilustracoes = Object.keys(lib.ilustracoes);
  return {
    type: "object",
    additionalProperties: false,
    required: ["condicao", "secoes", "meu_plano_individual", "pendencias"],
    properties: {
      condicao: { type: "string", enum: [GUIA_IC_CONDICAO] },
      secoes: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id_biblioteca", "ilustracao_id", "texto_adaptado"],
          properties: {
            id_biblioteca: { type: "string", enum: lib.secoes.map((s) => s.id) },
            ilustracao_id: { type: ["string", "null"], enum: [...ilustracoes, null] },
            texto_adaptado: { type: ["string", "null"] },
          },
        },
      },
      meu_plano_individual: {
        type: "object",
        additionalProperties: false,
        required: [...IA_CAMPOS],
        properties: Object.fromEntries(IA_CAMPOS.map((k) => [k, campoSchema])),
      },
      pendencias: { type: "array", items: { type: "string" } },
    },
  };
}

export interface AiPayload {
  modelo: string;
  condicao: string;
  paciente: { idade_anos: number | null; sexo: "f" | "m" | null };
  prontuario: Array<{ data: string; tipo: string; texto: string }>;
  biblioteca: { versao: string; secoes: Array<{ id: string; titulo: string; obrigatoria: boolean; ilustracoes_permitidas: string[] }> };
}

const MAX_TEXT = 6000;

/** Monta o que o modelo recebe, já sem identificadores, e confere o resultado final. Lança "identity_leak:..." se sobrar algum. */
export function buildAiPayload(lib: Biblioteca, facts: GuiaFacts): { payload: AiPayload; json: string } {
  let budget = MAX_TEXT;
  const prontuario: AiPayload["prontuario"] = [];
  for (const t of facts.texto_clinico) {
    if (budget <= 0) break;
    const texto = scrubText(t.texto, facts.identidade).slice(0, budget);
    budget -= texto.length;
    if (texto.trim()) prontuario.push({ data: t.data, tipo: t.tipo, texto });
  }
  const payload: AiPayload = {
    modelo: lib.modelo.id,
    condicao: lib.modelo.condicao,
    paciente: { idade_anos: facts.paciente.idade, sexo: facts.paciente.sexo },
    prontuario,
    biblioteca: {
      versao: lib.versao,
      secoes: lib.secoes.map((s) => ({ id: s.id, titulo: s.titulo, obrigatoria: s.obrigatoria, ilustracoes_permitidas: s.ilustracoes_permitidas })),
    },
  };
  const json = JSON.stringify(payload);
  assertNoIdentity(json, facts.identidade);
  return { payload, json };
}
