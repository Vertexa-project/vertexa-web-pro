// Lê as linhas que o rascunho do relatório de retorno (domain/returnReport) gera, para o PDF desenhar painéis, tiles e tabelas do modelo do
// cliente (Quadro #3180). Texto que não casa com o formato (editado à mão) volta como linha comum: nada se perde nem se inventa.

export interface PartidaFacts {
  weightNow: string | null;
  target: string | null;
  height: string | null;
  bmi: string | null;
  /** "Peso no período": de kg (data) para kg (data), com o rótulo "perda de X kg" ou "ganho de X kg". */
  period: { from: string; fromDate: string; to: string; toDate: string; delta: string; kind: "perda" | "ganho" | "igual" } | null;
  rest: string[];
}
const kgOf = (s: string): number | null => {
  const m = /([\d.]+,?\d*)\s*kg/.exec(s);
  return m ? Number(m[1]!.replace(/\./g, "").replace(",", ".")) : null;
};
export function parsePartida(items: readonly string[]): PartidaFacts {
  const out: PartidaFacts = { weightNow: null, target: null, height: null, bmi: null, period: null, rest: [] };
  for (const it of items) {
    let m: RegExpExecArray | null;
    if ((m = /^Peso registrado:\s*(.+)$/.exec(it))) out.weightNow = m[1]!;
    else if ((m = /^Meta de peso:\s*(.+)$/.exec(it))) out.target = m[1]!;
    else if ((m = /^Altura:\s*(.+)$/.exec(it))) out.height = m[1]!;
    else if ((m = /^IMC:\s*(.+)$/.exec(it))) out.bmi = m[1]!;
    else if ((m = /^Peso no período:\s*([\d.,]+) kg em (\S+) e ([\d.,]+) kg em (\S+) \((.+)\)$/.exec(it))) {
      const d = m[5]!;
      out.period = { from: m[1]!, fromDate: m[2]!, to: m[3]!, toDate: m[4]!, delta: d.replace(/^(perda|ganho) de /, ""), kind: d.startsWith("perda") ? "perda" : d.startsWith("ganho") ? "ganho" : "igual" };
    } else out.rest.push(it);
  }
  return out;
}
/** Percentual do caminho até a meta e quantos kg faltam, a partir dos textos de kg do ponto de partida. */
export function wayToGoal(f: PartidaFacts): { pct: number; remaining: number } | null {
  if (!f.period || !f.target) return null;
  const a = kgOf(`${f.period.from} kg`);
  const b = kgOf(`${f.period.to} kg`);
  const t = kgOf(f.target);
  if (a == null || b == null || t == null || Math.abs(a - t) < 0.05) return null;
  const pct = Math.max(0, Math.min(100, Math.round(((a - b) / (a - t)) * 100)));
  return { pct, remaining: Math.round(Math.abs(b - t) * 10) / 10 };
}

export interface ExamRow { name: string; status: "recebido" | "pendente" | null; note: string }
export function parseExams(items: readonly string[]): ExamRow[] {
  return items.map((it) => {
    const m = /^(.+?) \u2014 (resultado já entregue|ainda pendente|arquivo anexado)(.*)$/.exec(it);
    if (!m) return { name: it, status: null, note: "" };
    return { name: m[1]!, status: m[2] === "ainda pendente" ? "pendente" : "recebido", note: `${m[2] === "arquivo anexado" ? "Arquivo anexado" : m[2] === "ainda pendente" ? "Ainda pendente" : "Resultado entregue"}${m[3]!.replace(/^ \((.+)\)$/, " · $1").replace(/^ em /, " em ")}`.trim() };
  });
}

export interface TrainTile { letter: string | null; name: string; exercises: string | null; line: string }
export function parseTraining(items: readonly string[]): TrainTile[] {
  return items.map((it) => {
    const m = /^Treino ([A-Z]) \u2014 (.+?)(?: · (\d+ exerc[íi]cios?))?$/.exec(it);
    return m ? { letter: m[1]!, name: m[2]!, exercises: m[3] ?? null, line: it } : { letter: null, name: it, exercises: null, line: it };
  });
}

export interface MealRow { name: string; time: string | null; body: string; kcal: string | null }
export function parseMeals(items: readonly string[]): MealRow[] {
  return items.map((it) => {
    const m = /^(.+?)(?: · (\d{1,2}:\d{2}))?(?:: (.*?))?(?: \(([\d.]+ kcal)\))?$/.exec(it);
    return m ? { name: m[1]!, time: m[2] ?? null, body: m[3] ?? "", kcal: m[4] ?? null } : { name: it, time: null, body: "", kcal: null };
  });
}

export interface SupplementRow { name: string; dose: string; when: string; note: string }
export function parseSupplements(items: readonly string[]): SupplementRow[] {
  return items.map((it) => {
    const m = /^(.+?)(?: \u2014 ([^()]*?))?(?: \((.+)\))?$/.exec(it);
    if (!m) return { name: it, dose: "", when: "", note: "" };
    const [dose = "", when = ""] = (m[2] ?? "").split(" · ");
    return { name: m[1]!, dose, when, note: m[3] ?? "" };
  });
}
