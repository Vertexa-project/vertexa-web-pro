// Consulta assistida — prompt de estruturação do prontuário (VERSIONADO; mudar = nova versão).
import type { TemplateSection } from "./template.ts";
import { fieldKey } from "./template.ts";
import type { RecordFields } from "./record.ts";
import { buildTimeline, GAP_TEXT, type TimelineChunk } from "./transcript.ts";

export const STRUCTURE_PROMPT_VERSION = "v4-2026-12";

/** Campo que a IA preenchia por aproximação: a instrução vai junto do nome dele. */
const FIELD_HINT: Record<string, string> = {
  "historia.fatores_desencadeantes": "só se alguém DISSE o que causou, provocou ou disparou o problema; sintoma, duração e data de início não são fator e ficam na queixa principal",
};

export interface PromptSegment {
  ord: number;
  speaker: string | null;
  text: string;
  chunk_id?: string | null;
}

/** Quadro #3428 C10: presente só com a opção da clínica ligada. */
export interface Interpreted { vocabulary: string[]; chunks: TimelineChunk[] }

export function buildSystemPrompt(interpreted = false): string {
  const extra = interpreted
    ? [
        "13. Falante só vem escrito quando alguém da equipe confirmou. Trecho sem falante: não suponha se foi o profissional ou o paciente.",
        "14. Onde houver 'não identificado', não complete nem adivinhe. Se um campo depende desse trecho, escreva 'não identificado' no lugar do que faltou. Assunto que ninguém comentou não é 'não identificado': deixe o campo fora da resposta.",
        "15. Nunca crie diagnóstico, hipótese ou dose que não tenham sido ditos. A lista de nomes serve só para escrever certo o que foi falado, nunca para acrescentar item.",
      ]
    : [];
  return [
    "Você é um assistente que organiza a transcrição de uma consulta clínica em português do Brasil num prontuário estruturado.",
    "Regras obrigatórias:",
    "1. Use SOMENTE o que foi dito na conversa. Não invente, não deduza diagnóstico, dose, exame ou prazo que não foi falado.",
    "2. Passe por todas as seções de `filled`. Em cada uma, devolva só os campos que têm informação na conversa, cada campo uma vez; seção sem informação fica com a lista vazia ([]). Antes, liste em `said_hypotheses` toda hipótese, suspeita ou diagnóstico que alguém DISSE na consulta, com a mesma incerteza da fala (vazio se ninguém disse).",
    "3. Cada campo preenchido deve citar em `sources` o `ord` dos trechos da transcrição de onde veio a informação.",
    "4. Escreva de forma objetiva, em linguagem de prontuário, em português. Listas: uma linha por item.",
    "5. Em 'combinados', registre o que cada pessoa (profissional ou paciente) vai enviar/fazer e até quando, só se foi dito. Esse texto vai para o paciente: inclua cada orientação prática que o profissional deu a ele (o que fazer, evitar ou tomar) e os exames a fazer, uma linha por item. A data de retorno fica só no campo de retorno.",
    "6. Linguagem clínica objetiva, em terceira pessoa. Números sempre em algarismos e com unidade (50 mg, 30 dias, kg, cm, mmHg, bpm, mg/dL...).",
    "7. Não calcule o que não foi medido ou dito (ex.: IMC só se o profissional falou os valores). Guarde a queixa principal como frase do paciente entre aspas.",
    "8. Registre \"Nega\" apenas quando o paciente negou explicitamente. Em uso de medicações/suplementos separe uso atual de uso anterior.",
    "9. A seção 'profissional' é preenchida pelo sistema: nunca a preencha.",
    "10. Responda apenas com o JSON do esquema pedido.",
    "11. Não conclua um fato a partir de outro (ex.: usar creatina não informa a atividade física; tomar losartana não informa hipertensão). Nunca escreva 'implícito', 'provável' ou 'sugere' por conta própria. Já a hipótese ou suspeita que alguém DISSE na consulta (ex.: 'pode ser X') é informação: registre na avaliação/impressão clínica, com a mesma incerteza da fala.",
    "12. Hábitos, história e uso atual são o que o paciente já faz ou tem. O que o profissional orienta, pede ou recomenda na consulta vai só em conduta, orientações, exames, combinados e retorno.",
    ...extra,
    `(prompt ${STRUCTURE_PROMPT_VERSION}${interpreted ? "-c10" : ""})`,
  ].join("\n");
}

export function buildUserPrompt(
  sections: TemplateSection[],
  segments: PromptSegment[],
  current: RecordFields,
  interpreted?: Interpreted,
): string {
  const schemaLines = sections.filter((s) => !s.system).flatMap((s) =>
    s.fields.map((f) => {
      const key = fieldKey(s.id, f.id);
      return `- ${key}: ${s.title} / ${f.label}${FIELD_HINT[key] ? ` (${FIELD_HINT[key]})` : ""}`;
    }),
  );
  const line = (g: PromptSegment) => `[${g.ord}] ${g.speaker ? g.speaker + ": " : ""}${g.text}`;
  // Pedaço sem texto entra sem [ord]: não pode ser citado como origem de nada.
  const transcript = (interpreted
    ? buildTimeline(segments, interpreted.chunks).map((e) => (e.kind === "segment" ? line(e.segment) : `(${GAP_TEXT[e.reason]})`))
    : segments.map(line)
  ).join("\n");
  const locked = Object.entries(current)
    .filter(([, v]) => v.locked)
    .map(([k]) => k);
  return [
    "Campos do prontuário (chave: seção / campo):",
    ...schemaLines,
    "",
    locked.length ? `Campos já editados pelo profissional (não preencha): ${locked.join(", ")}` : "",
    "",
    interpreted?.vocabulary.length ? `Nomes de remédios e suplementos em uso (só para a grafia): ${interpreted.vocabulary.join("; ")}` : "",
    "Transcrição até agora ([ord] fala):",
    transcript || "(vazia)",
  ]
    .filter((l) => l !== "")
    .join("\n");
}
