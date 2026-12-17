// Modo demonstração (sem OPENAI_API_KEY) e chamada ao modelo do guia de IC (Quadro #3183).
// Demonstração: determinística, sem rede. Escolhe todas as seções na ordem do guia e copia do prontuário só a frase que fala de cada campo.
import { montarDoc, textoFonte, type Montagem } from "./plano.ts";
import { buildAiPayload, iaSchema, SYSTEM_PROMPT } from "./prompt.ts";
import { IA_CAMPOS, type Biblioteca, type GuiaFacts, type GuiaModo, type IaCampo, type IaCampoSaida, type IaSaida } from "./types.ts";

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

export type ModelCall = (system: string, user: string, schemaName: string, schema: Record<string, unknown>) => Promise<unknown>;

/** Chamada ao provedor (chave da Dra. no secret OPENAI_API_KEY). Modelo em VERTEXA_AI_MODEL (padrão gpt-4.1-mini). */
export function openaiModelCall(apiKey: string): ModelCall {
  return async (system, user, schemaName, schema) => {
    const model = Deno.env.get("VERTEXA_AI_MODEL") ?? "gpt-4.1-mini";
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        response_format: { type: "json_schema", json_schema: { name: schemaName, strict: true, schema } },
      }),
    });
    if (!res.ok) throw new Error(`guia_provider_${res.status}`);
    const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return JSON.parse(body.choices?.[0]?.message?.content ?? "null");
  };
}

export const modelName = (): string => (typeof Deno !== "undefined" ? Deno.env.get("VERTEXA_AI_MODEL") ?? "gpt-4.1-mini" : "gpt-4.1-mini");

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Aceita só o que tem a forma do schema; o resto vira null (resposta inválida). */
export function lerIaSaida(raw: unknown): IaSaida | null {
  if (!isObj(raw) || !Array.isArray(raw.secoes) || !isObj(raw.meu_plano_individual)) return null;
  const secoes: IaSaida["secoes"] = [];
  for (const s of raw.secoes) {
    if (!isObj(s) || typeof s.id_biblioteca !== "string") return null;
    secoes.push({ id_biblioteca: s.id_biblioteca, ilustracao_id: typeof s.ilustracao_id === "string" ? s.ilustracao_id : null, texto_adaptado: typeof s.texto_adaptado === "string" ? s.texto_adaptado : null });
  }
  const plano = {} as Record<IaCampo, IaCampoSaida>;
  for (const k of IA_CAMPOS) {
    const c = (raw.meu_plano_individual as Record<string, unknown>)[k];
    plano[k] = isObj(c) ? { valor: typeof c.valor === "string" ? c.valor : null, confirmar: c.confirmar !== false, falta: typeof c.falta === "string" ? c.falta : null } : { valor: null, confirmar: true, falta: "Sem resposta" };
  }
  const pend = Array.isArray(raw.pendencias) ? raw.pendencias.filter((p): p is string => typeof p === "string") : [];
  return { condicao: typeof raw.condicao === "string" ? raw.condicao : "", secoes, meu_plano_individual: plano, pendencias: pend };
}

export interface GerarResultado extends Montagem {
  modo: GuiaModo;
  /** Preenchido quando a chave existe mas a resposta não serviu e o rascunho caiu na base determinística. */
  aviso: string | null;
}

export async function gerarGuia(i: { lib: Biblioteca; facts: GuiaFacts; call: ModelCall | null; profissionalNome: string; profissionalRegistro: string }): Promise<GerarResultado> {
  const opts = { profissionalNome: i.profissionalNome, profissionalRegistro: i.profissionalRegistro };
  if (!i.call) return { ...montarDoc(i.lib, i.facts, demoIa(i.lib, i.facts), opts), modo: "demo", aviso: null };
  // confere o payload ANTES de qualquer chamada: se sobrar identificador, lança identity_leak e nada sai
  const { json } = buildAiPayload(i.lib, i.facts);
  let falha = "";
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      const raw = await i.call(SYSTEM_PROMPT, json, "guia_educativo", iaSchema(i.lib));
      const ia = lerIaSaida(raw);
      if (ia && ia.condicao === i.lib.modelo.condicao) return { ...montarDoc(i.lib, i.facts, ia, opts), modo: "openai", aviso: null };
      falha = "A resposta da VertexAI veio fora do formato do guia.";
    } catch (e) {
      falha = e instanceof Error && e.message.startsWith("guia_provider_") ? "O provedor de IA não respondeu." : "Falha ao consultar a VertexAI.";
    }
  }
  const base = montarDoc(i.lib, i.facts, { ...demoIa(i.lib, i.facts), meu_plano_individual: Object.fromEntries(IA_CAMPOS.map((k) => [k, { valor: "", confirmar: true, falta: "Preencher à mão." }])) as Record<IaCampo, IaCampoSaida>, pendencias: [`${falha} O rascunho foi montado só com o modelo e os dados do prontuário.`] }, opts);
  return { ...base, modo: "demo", aviso: falha };
}
