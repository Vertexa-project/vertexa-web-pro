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

export function validateSummary(raw: unknown, set: FactSet): SummaryContent | null {
  if (!isObj(raw) || !Array.isArray(raw.bullets) || raw.bullets.length === 0 || raw.bullets.length > MAX_BULLETS) return null;
  const sourceIds = new Set(set.sources.map((s) => s.id));
  const dates = new Set(set.facts.map((f) => f.date).filter((d): d is string => Boolean(d)));
  const allowed = allowedNumbers(set);
  const bullets: SummaryBullet[] = [];
  for (const b of raw.bullets) {
    if (!isObj(b) || typeof b.topic !== "string" || typeof b.text !== "string" || !Array.isArray(b.sources)) return null;
    const topic = b.topic.replace(/\s+/g, " ").trim();
    const text = b.text.replace(/\s+/g, " ").trim();
    if (!topic || topic.length > 80 || !text || text.length > MAX_TEXT) return null;
    const sources = b.sources.map(String);
    if (sources.length === 0 || sources.some((s) => !sourceIds.has(s))) return null;
    const date = b.date == null || b.date === "" ? null : String(b.date);
    if (date !== null && !dates.has(date)) return null;
    if ((text.match(NUMBER_RE) ?? []).some((n) => !allowed.has(norm(n)))) return null;
    bullets.push({ topic, text, date: set.kind === "retorno" ? date : null, sources });
  }
  return { bullets, notes: [...set.notes] };
}
