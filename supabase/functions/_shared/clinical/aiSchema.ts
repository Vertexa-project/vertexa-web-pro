// Consulta assistida — contrato da resposta da IA (JSON validado). Sem dependência externa (zod
// não existe no projeto): validação explícita, usada nas Edge Functions e nos testes.
import type { AiFields } from "./record.ts";
import type { TemplateSection } from "./template.ts";
import { fieldKey } from "./template.ts";

export const MAX_FIELD_CHARS = 4000;
export const MAX_SOURCES = 20;

export type ValidationResult = { ok: true; fields: AiFields } | { ok: false; errors: string[] };

/** Valida a saída bruta do modelo: `{ fields: { "<secao>.<campo>": { value, sources } } }`. */
export function validateAiOutput(
  raw: unknown,
  validKeys: ReadonlySet<string>,
  validOrds: ReadonlySet<number>,
): ValidationResult {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errors: ["raiz não é um objeto"] };
  const root = (raw as { fields?: unknown }).fields;
  if (!root || typeof root !== "object" || Array.isArray(root)) return { ok: false, errors: ["campo 'fields' ausente"] };

  const out: AiFields = {};
  for (const [key, entry] of Object.entries(root as Record<string, unknown>)) {
    if (!validKeys.has(key)) {
      errors.push(`campo desconhecido: ${key}`);
      continue;
    }
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      errors.push(`${key}: entrada inválida`);
      continue;
    }
    const { value, sources } = entry as { value?: unknown; sources?: unknown };
    if (typeof value !== "string") {
      errors.push(`${key}: value não é texto`);
      continue;
    }
    if (value.length > MAX_FIELD_CHARS) {
      errors.push(`${key}: texto longo demais`);
      continue;
    }
    if (!Array.isArray(sources) || sources.length > MAX_SOURCES || !sources.every((s) => Number.isInteger(s))) {
      errors.push(`${key}: sources inválido`);
      continue;
    }
    const srcs = sources as number[];
    if (srcs.some((s) => !validOrds.has(s))) {
      errors.push(`${key}: sources cita trecho que não existe`);
      continue;
    }
    const trimmed = value.trim();
    // Nada inventado: valor preenchido sem trecho de origem é recusado.
    if (trimmed !== "" && srcs.length === 0) {
      errors.push(`${key}: valor sem trecho de origem`);
      continue;
    }
    out[key] = { value: trimmed, sources: [...new Set(srcs)].sort((a, b) => a - b) };
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, fields: out };
}

/** Campo em que a IA só avisa que ninguém tocou no assunto. "Nega" fica de fora: é informação. */
export const saysNothing = (value: string) => /^((n[ãa]o|nada) (foi |foram )?(informad|relatad|mencionad|referid|abordad|discutid|declarad)[oa]s?( na (consulta|conversa|transcri[çc][ãa]o))?|sem informa[çc](ão|ao|ões|oes)|n\/a|-)\.?$/i.test(value.trim());

export const isUnidentified = (value: string) => /^n[ãa]o identificad[oa]s?\.?$/i.test(value.trim());

const IMPRESSION_KEY = "avaliacao.impressao_clinica";

const aiSections = (sections: TemplateSection[]) => sections.filter((x) => !x.system && x.fields.length > 0);

/**
 * JSON Schema (modo estrito). A IA passa por TODAS as seções, mas em cada uma devolve só os campos que têm
 * informação: repetir as dezenas de campos vazios era quase todo o tempo de espera (Quadro #3428 C10).
 * Lista única, sem as seções, fazia a IA pular a avaliação e perder a hipótese dita na consulta.
 */
export function buildJsonSchema(sections: TemplateSection[]): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const s of aiSections(sections)) {
    props[s.id] = {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "value", "sources"],
        properties: {
          key: { type: "string", enum: s.fields.map((f) => fieldKey(s.id, f.id)) },
          value: { type: "string" },
          sources: { type: "array", items: { type: "integer" } },
        },
      },
    };
  }
  return {
    type: "object",
    additionalProperties: false,
    required: ["said_hypotheses", "filled"],
    properties: {
      said_hypotheses: {
        type: "array",
        items: { type: "object", additionalProperties: false, required: ["value", "sources"], properties: { value: { type: "string" }, sources: { type: "array", items: { type: "integer" } } } },
      },
      filled: { type: "object", additionalProperties: false, required: Object.keys(props), properties: props },
    },
  };
}

/** Resposta por seção → mapa completo do contrato: campo que a IA não citou volta vazio, como antes. */
export function expandFilled(raw: unknown, sections: TemplateSection[]): unknown {
  const filled = (raw as { filled?: unknown } | null)?.filled;
  if (!filled || typeof filled !== "object" || !Object.values(filled).every(Array.isArray)) return { fields: null };
  const fields: Record<string, { value: unknown; sources: unknown }> = {};
  for (const s of aiSections(sections)) for (const f of s.fields) fields[fieldKey(s.id, f.id)] = { value: "", sources: [] };
  const seen = new Set<string>();
  for (const e of Object.values(filled).flat() as Array<{ key?: unknown; value?: unknown; sources?: unknown } | null>) {
    if (!e || typeof e.key !== "string") return { fields: null };
    // "Não informado" e "não identificado" sem citar trecho não informam nada: não podem derrubar a resposta inteira.
    if (typeof e.value === "string" && Array.isArray(e.sources) && e.sources.length === 0 && (isUnidentified(e.value) || saysNothing(e.value))) continue;
    const prev = fields[e.key];
    // O mesmo campo citado duas vezes: junta as linhas, não perde nenhuma.
    fields[e.key] = seen.has(e.key) && typeof prev.value === "string" && typeof e.value === "string" && Array.isArray(prev.sources) && Array.isArray(e.sources)
      ? { value: `${prev.value}\n${e.value}`, sources: [...new Set([...prev.sources, ...e.sources])] }
      : { value: e.value, sources: e.sources };
    seen.add(e.key);
  }
  // Hipótese dita na consulta não pode sumir: se a IA a listou e deixou a avaliação toda vazia, ela entra lá.
  const said = (raw as { said_hypotheses?: unknown }).said_hypotheses;
  if (Array.isArray(said) && said.length > 0 && IMPRESSION_KEY in fields && !Object.keys(fields).some((k) => k.startsWith("avaliacao.") && fields[k].value !== "")) {
    const list = said as Array<{ value?: unknown; sources?: unknown } | null>;
    if (!list.every((h) => typeof h?.value === "string" && Array.isArray(h.sources))) return { fields: null };
    fields[IMPRESSION_KEY] = { value: list.map((h) => h!.value).join("\n"), sources: [...new Set(list.flatMap((h) => h!.sources as unknown[]))] };
  }
  return { fields };
}
