// Resumo por IA (#2576) — MODO DEMONSTRAÇÃO (sem chave da OpenAI): só reaproveita, recortado, o que está nos fatos reais.
// Nada é interpretado nem inventado; a ordem e os recortes são fixos (mesma entrada → mesma saída).
import { clip } from "./facts.ts";
import type { FactSet, SummaryBullet, SummaryContent } from "./types.ts";

const BULLET_MAX = 230;
const EXAM_EXCERPT = 200;

export function buildDemoSummary(set: FactSet): SummaryContent {
  const bullets: SummaryBullet[] = set.facts.map((f) => {
    const isExam = f.id.startsWith("ex");
    return {
      topic: f.topic,
      text: isExam ? `Trecho lido do arquivo: ${clip(f.text, EXAM_EXCERPT)}` : clip(f.text, BULLET_MAX),
      date: set.kind === "retorno" ? f.date : null,
      sources: [f.sourceId],
    };
  });
  return { bullets, notes: [...set.notes] };
}
