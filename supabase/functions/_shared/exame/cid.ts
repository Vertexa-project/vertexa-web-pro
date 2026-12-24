// CID do pedido (#3428 C09): sugere SÓ a partir do diagnóstico registrado no prontuário. Todo código é conferido na tabela oficial (cid10_codes);
// o que não estiver lá é descartado e o nome vem sempre da tabela. Nada aqui é aplicado sozinho: a médica escolhe e confirma na tela.
import type { AskModel } from "./justify.ts";

export interface Diagnosis { text: string; cid?: string | null }
export interface CidSuggestion { code: string; label: string; source: string }
export interface CidResult { suggestions: CidSuggestion[]; note: string | null }
/** Devolve, dos códigos pedidos, os que existem na tabela oficial (código → nome). */
export type CidLookup = (codes: string[]) => Promise<Map<string, string>>;

export const NO_DIAGNOSIS = "Não há diagnóstico no prontuário para sugerir CID.";
export const NO_MATCH = "Há diagnóstico no prontuário, mas não achei um CID seguro para ele. Informe o código, se quiser.";
const MAX = 10;
/** Código de cadastro ou de amostra solto no texto ("C3428", "QA12345") não é diagnóstico: não vai para a IA, que o tomaria por CID. */
const LOOSE_CODE = /\b(?:[A-Z]{2,4}-?\d{3,}|[A-Z]-?\d{4,})\b/gi;
const CODE_IN_TEXT = /\b[A-TV-Z][0-9]{2}(?:\.[0-9X])?\b/g;

export function normalizeCid(raw: string): string {
  const c = raw.trim().toUpperCase();
  return /^[A-Z][0-9]{2}[0-9X]$/.test(c) ? `${c.slice(0, 3)}.${c[3]}` : c;
}

export const CID_SYSTEM_PROMPT = [
  "Você ajuda uma médica a codificar diagnósticos já registrados por ela, em CID-10 da OMS na versão brasileira (DATASUS).",
  "Para cada diagnóstico numerado, indique no máximo um código. Não acrescente diagnóstico que não esteja na lista. Se o texto não nomear uma doença, sinal ou sintoma reconhecível, ou se não tiver certeza, não indique.",
  "Responda só JSON: {\"suggestions\":[{\"index\":1,\"code\":\"E11.9\"}]}",
].join("\n");

export async function suggestCids(diagnoses: Diagnosis[], lookup: CidLookup, ask: AskModel | null): Promise<CidResult> {
  const list = diagnoses.map((d) => ({ text: d.text.replace(/\s+/g, " ").trim(), cid: normalizeCid(d.cid ?? "") })).filter((d) => d.text).slice(0, MAX);
  if (!list.length) return { suggestions: [], note: NO_DIAGNOSIS };
  const found: Array<{ code: string; source: string }> = [];
  const open: string[] = [];
  for (const d of list) {
    const written = d.cid ? [d.cid] : (d.text.toUpperCase().match(CODE_IN_TEXT) ?? []).map(normalizeCid);
    if (written.length) found.push(...written.map((code) => ({ code, source: d.text })));
    else open.push(d.text);
  }
  if (ask && open.length) {
    try {
      const r = (await ask(CID_SYSTEM_PROMPT, open.map((t, i) => `${i + 1}. ${t.replace(LOOSE_CODE, "").replace(/\s+/g, " ").trim()}`).join("\n"))) as { suggestions?: Array<{ index?: unknown; code?: unknown }> } | null;
      for (const s of r?.suggestions ?? []) {
        const source = open[Number(s.index) - 1];
        if (source && typeof s.code === "string") found.push({ code: normalizeCid(s.code), source });
      }
    } catch (_e) { /* sem IA agora: fica só o que já está escrito */ }
  }
  const catalog = found.length ? await lookup([...new Set(found.map((f) => f.code))]) : new Map<string, string>();
  const seen = new Set<string>();
  const suggestions = found.filter((f) => catalog.has(f.code) && !seen.has(f.code) && seen.add(f.code))
    .slice(0, MAX).map((f) => ({ code: f.code, label: catalog.get(f.code)!, source: f.source }));
  return { suggestions, note: suggestions.length ? null : NO_MATCH };
}
