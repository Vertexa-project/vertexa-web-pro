// Geração do guia de IC (Quadro #3183): sem chave, modo demonstração (demo.ts); com chave, o modelo responde no schema do cliente e a resposta é
// validada e aterrada no prontuário (plano.ts). O payload é conferido ANTES de qualquer chamada (privacy.ts). Sem Deno aqui: roda no navegador e nos testes.
import { demoIa } from "./demo.ts";
import { montarDoc, type Montagem } from "./plano.ts";
import { buildAiPayload, iaSchema, SYSTEM_PROMPT } from "./prompt.ts";
import { IA_CAMPOS, type Biblioteca, type GuiaFacts, type GuiaModo, type IaCampo, type IaCampoSaida, type IaSaida } from "./types.ts";

export type ModelCall = (system: string, user: string, schemaName: string, schema: Record<string, unknown>) => Promise<unknown>;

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
