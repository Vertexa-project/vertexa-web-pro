// Modo demonstração do guia de IC (Quadro #3183): determinístico, sem rede. Escolhe todas as seções na ordem do guia e copia do prontuário só a frase
// que fala de cada campo (a IA de verdade é a conta OpenAI da Dra., via generate.ts + openai.ts).
import { textoFonte } from "./plano.ts";
import { IA_CAMPOS, type Biblioteca, type GuiaFacts, type IaCampo, type IaCampoSaida, type IaSaida } from "./types.ts";

const KEYWORDS: Record<IaCampo, RegExp> = {
  causa: /(etiologia|cardiopatia|miocardiopatia|chagas|causa da (ic|insuficiência)|origem da (ic|insuficiência))/i,
  limite_liquidos_ml: /(restri[cç][aã]o h[ií]drica|limite de l[ií]quidos|l[ií]quidos?)[^\n]*\d/i,
  sal: /\b(sal|s[oó]dio|hipossódica|hipossodica)\b/i,
  atividade: /(caminhada|exerc[ií]cio|atividade f[ií]sica|reabilita[cç][aã]o)/i,
  vacinas: /vacin/i,
};

const sentences = (text: string): string[] => text.split(/(?<=[.;])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

export function demoIa(lib: Biblioteca, facts: GuiaFacts): IaSaida {
  const fonte = textoFonte(facts);
  const frases = sentences(fonte);
  const plano = {} as Record<IaCampo, IaCampoSaida>;
  for (const k of IA_CAMPOS) {
    const hit = frases.find((f) => KEYWORDS[k].test(f));
    plano[k] = hit ? { valor: hit.slice(0, 240), confirmar: true, falta: null } : { valor: "", confirmar: true, falta: "Não está escrito no prontuário." };
  }
  return {
    condicao: lib.modelo.condicao,
    secoes: lib.secoes.map((s) => ({ id_biblioteca: s.id, ilustracao_id: s.ilustracao_padrao, texto_adaptado: null })),
    meu_plano_individual: plano,
    pendencias: ["Modo demonstração: a VertexAI não foi consultada. Os campos vêm de regras simples sobre o texto do prontuário."],
  };
}
