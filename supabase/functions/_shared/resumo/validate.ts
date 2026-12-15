// Resumo por IA (#2576) — a saída do modelo só vale se cumprir o formato e não trouxer número que não esteja nos fatos.
import { MAX_BULLETS, MAX_TEXT, type FactSet, type SummaryBullet, type SummaryContent } from "./types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const NUMBER_RE = /\d+(?:[.,]\d+)?/g;
const norm = (n: string) => n.replace(",", ".");

/** Números (e partes de data) presentes nos fatos e nas datas das fontes. */
function allowedNumbers(set: FactSet): Set<string> {
  const text = [...set.facts.map((f) => `${f.text} ${f.date ?? ""} ${f.topic}`), ...set.sources.map((s) => `${s.label} ${s.date ?? ""}`)].join(" ");
  return new Set((text.match(NUMBER_RE) ?? []).map(norm));
}

/** Motivos (só códigos, sem dado do paciente) do último descarte, para o log da função. */
export const lastRejects: string[] = [];

/**
 * Tópico que não cumpre a regra sai sozinho (fonte inexistente, número que não está nos fatos, texto longo);
 * o resumo só cai para as regras básicas se não sobrar nenhum tópico válido. Data que não é de um fato também tira o tópico.
 */
export function validateSummary(raw: unknown, set: FactSet): SummaryContent | null {
  lastRejects.length = 0;
  if (!isObj(raw) || !Array.isArray(raw.bullets) || raw.bullets.length === 0) { lastRejects.push("formato"); return null; }
  const sourceIds = new Set(set.sources.map((s) => s.id));
  const dates = new Set(set.facts.map((f) => f.date).filter((d): d is string => Boolean(d)));
  const allowed = allowedNumbers(set);
  const bullets: SummaryBullet[] = [];
  for (const b of raw.bullets.slice(0, MAX_BULLETS)) {
    if (!isObj(b) || typeof b.topic !== "string" || typeof b.text !== "string" || !Array.isArray(b.sources)) { lastRejects.push("item"); continue; }
    const topic = b.topic.replace(/\s+/g, " ").trim();
    const text = b.text.replace(/\s+/g, " ").trim();
    if (!topic || topic.length > 80 || !text || text.length > MAX_TEXT) { lastRejects.push("tamanho"); continue; }
    const sources = b.sources.map(String).filter((s) => sourceIds.has(s));
    if (sources.length === 0) { lastRejects.push("fonte"); continue; }
    const date = b.date == null || b.date === "" ? null : String(b.date);
    if (date !== null && !dates.has(date)) { lastRejects.push("data"); continue; }
    if ((text.match(NUMBER_RE) ?? []).some((n) => !allowed.has(norm(n)))) { lastRejects.push("numero"); continue; }
    bullets.push({ topic, text, date: set.kind === "retorno" ? date : null, sources });
  }
  if (bullets.length === 0) return null;
  return { bullets, notes: [...set.notes] };
}
