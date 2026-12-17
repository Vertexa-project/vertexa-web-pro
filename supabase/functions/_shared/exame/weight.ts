// Pesagem validada para o pedido de exames (Quadro #3180, D228). CÓPIA da regra de src/lib/pdf/dataRules.ts (validateWeighings): o edge
// function não importa de src/. O teste weight.test.ts compara as duas implementações na mesma série; mudou uma, mude a outra.
// ============================================================================ validação de pesagem
export type WeighingStatus = "validado" | "inconsistente" | "duplicado" | "clinica";

export interface WeighingInput {
  /** Dia do registro (AAAA-MM-DD ou ISO; vale a parte da data). */
  date: string;
  weight: number;
  /** "assessment" = avaliação clínica (ponto de referência, fora da sequência validada). */
  source?: "app" | "assessment" | string | null;
}
export interface WeighingResult<T extends WeighingInput = WeighingInput> {
  input: T;
  date: string;
  weight: number;
  status: WeighingStatus;
  /** Motivo curto para tag e tabela; null quando validado. */
  reason: string | null;
}
export interface WeighingValidation<T extends WeighingInput = WeighingInput> {
  /** Todas as pesagens em ordem de data, com status e motivo. */
  items: WeighingResult<T>[];
  validated: WeighingResult<T>[];
  inconsistent: WeighingResult<T>[];
  duplicates: WeighingResult<T>[];
  clinical: WeighingResult<T>[];
  /** Peso inicial: avaliação clínica do período; senão a 1ª validada. */
  start: { weight: number; date: string; origin: "avaliacao" | "primeira_validada" } | null;
  /** Último peso validado (ou avaliação clínica mais recente, se for posterior). */
  current: { weight: number; date: string } | null;
  /** current - start, só com validados. null quando há 1 ponto ou nenhum. */
  delta: number | null;
  deltaPct: number | null;
}

const SALTO_MAX = 0.05; // 5% contra a última validada
const RITMO_MAX = 0.15; // kg por dia
const SPIKE_WINDOW_DAYS = 60; // janela da "volta à linha"

const dayKey = (s: string): string => s.slice(0, 10);
const dayNum = (s: string): number => {
  const [y, m, d] = dayKey(s).split("-").map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / 86400000;
};
const kgText = (n: number): string => Math.abs(n).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * Regra do guia, antes de qualquer variação, ritmo ou meta. Para cada pesagem em ordem de data:
 *   ult = última pesagem VALIDADA; dias = max(dif em dias, 1); salto = |peso - ult.peso| / ult.peso
 *   salto > 5% e |dif| / dias > 0,15 kg/dia  => inconsistente (fora da curva)
 *   salto > 5% e uma das próximas 2 pesagens (até 60 dias depois) volta a até 5% da `ult` => inconsistente (pico que volta à
 *     linha, mesmo devagar: 70,8 → 78,4 → 78,4 → 68,9 com 40 dias entre as duas de 78,4 passaria pelo ritmo, mas não pela volta)
 *   mesma data e mesmo peso que a validada anterior, ou pesagem do app no dia de uma avaliação coerente => duplicado (vale a avaliação)
 *   senão => validado
 * A 1ª pesagem é validada. Avaliação clínica (source "assessment") passa pelas MESMAS regras, na mesma série e na ordem da data,
 * contra a última pesagem aceita: se destoa (salto > 5% e > 0,15 kg/dia, ou pico que volta), vira inconsistente e sai da curva e da
 * variação, mesmo sendo avaliação, e não vira a referência da próxima (que então volta à tendência sem ser marcada). Se é coerente, fica
 * como ponto de referência (status "clinica") e a próxima pesagem compara com ela. A 1ª avaliação ou pesagem do período é a base da série. `period` limita as pesagens e a escolha da avaliação inicial.
 */
export function validateWeighings<T extends WeighingInput>(raw: readonly T[], period?: { from?: string | null; to?: string | null }): WeighingValidation<T> {
  const from = period?.from ? dayKey(period.from) : null;
  const to = period?.to ? dayKey(period.to) : null;
  const inRange = raw.filter((w) => Number.isFinite(w.weight) && (!from || dayKey(w.date) >= from) && (!to || dayKey(w.date) <= to));
  // Ordem de data; no mesmo dia a avaliação clínica vem antes da pesagem do app (vale a avaliação, se for coerente); depois, a ordem recebida (sort estável).
  const sorted = inRange
    .map((w, i) => ({ w, i }))
    .sort((a, b) => dayKey(a.w.date).localeCompare(dayKey(b.w.date)) || Number(b.w.source === "assessment") - Number(a.w.source === "assessment") || a.i - b.i)
    .map((x) => x.w);

  /** A pesagem `idx` volta à faixa da última validada logo depois (2 pesagens seguintes, até 60 dias)? */
  const returnsToLine = (idx: number, ult: { weight: number }): boolean => {
    const here = dayNum(sorted[idx]!.date);
    for (let k = idx + 1; k <= idx + 2 && k < sorted.length; k++) {
      const n = sorted[k]!;
      if (dayNum(n.date) - here > SPIKE_WINDOW_DAYS) break;
      if (Math.abs(n.weight - ult.weight) / ult.weight <= SALTO_MAX) return true;
    }
    return false;
  };

  const items: WeighingResult<T>[] = [];
  let ult: WeighingResult<T> | null = null;
  for (let idx = 0; idx < sorted.length; idx++) {
    const w = sorted[idx]!;
    const base = { input: w, date: dayKey(w.date), weight: w.weight };
    const clinical = w.source === "assessment";
    if (!ult) {
      // O 1º ponto (pesagem ou avaliação) é a base da série: tudo o que vem depois é comparado com ele.
      const r: WeighingResult<T> = { ...base, status: clinical ? "clinica" : "validado", reason: null };
      items.push(r);
      ult = r;
      continue;
    }
    const diff = w.weight - ult.weight;
    const dias = Math.max(dayNum(w.date) - dayNum(ult.date), 1);
    const salto = Math.abs(diff) / ult.weight;
    const fastJump = salto > SALTO_MAX && Math.abs(diff) / dias > RITMO_MAX;
    const spike = salto > SALTO_MAX && !fastJump && returnsToLine(idx, ult);
    if (fastJump || spike) {
      const quando = dayNum(w.date) === dayNum(ult.date) ? "no mesmo dia" : `em ${dias} d`;
      const volta = spike ? ", e a pesagem seguinte volta à faixa anterior" : "";
      items.push({ ...base, status: "inconsistente", reason: `${diff > 0 ? "+" : "\u2212"}${kgText(diff)} kg ${quando} contra a última pesagem validada${volta}` });
    } else if (clinical) {
      // Avaliação coerente: entra na MESMA série (a próxima pesagem compara com ela). O status segue "clinica" (ponto de referência).
      const r: WeighingResult<T> = { ...base, status: "clinica", reason: null };
      items.push(r);
      ult = r;
    } else if (dayKey(w.date) === ult.date && (w.weight === ult.weight || ult.status === "clinica")) {
      items.push({ ...base, status: "duplicado", reason: ult.status === "clinica" ? "Já há avaliação clínica no dia" : "Mesmo peso já registrado no dia" });
    } else {
      const r: WeighingResult<T> = { ...base, status: "validado", reason: null };
      items.push(r);
      ult = r;
    }
  }

  const validated = items.filter((r) => r.status === "validado");
  const clinical = items.filter((r) => r.status === "clinica");
  const first = clinical[0] ?? null;
  const start: WeighingValidation<T>["start"] = first
    ? { weight: first.weight, date: first.date, origin: "avaliacao" }
    : validated[0]
      ? { weight: validated[0].weight, date: validated[0].date, origin: "primeira_validada" }
      : null;
  const refs = [...validated, ...clinical].sort((a, b) => a.date.localeCompare(b.date));
  const last = refs[refs.length - 1] ?? null;
  const current = last ? { weight: last.weight, date: last.date } : null;
  const comparable = start && current && refs.length >= 2;
  const delta = comparable ? Math.round((current.weight - start.weight) * 100) / 100 : null;
  const deltaPct = delta !== null && start ? Math.round((delta / start.weight) * 10000) / 100 : null;

  return {
    items,
    validated,
    inconsistent: items.filter((r) => r.status === "inconsistente"),
    duplicates: items.filter((r) => r.status === "duplicado"),
    clinical,
    start,
    current,
    delta,
    deltaPct,
  };
}


/** Última pesagem validada (peso do app que passou na regra; avaliação clínica coerente também vale). null sem pesagem utilizável. */
export function lastValidatedWeight(points: ReadonlyArray<WeighingInput>): { kg: number; date: string } | null {
  const v = validateWeighings(points);
  const refs = [...v.validated, ...v.clinical].sort((a, b) => a.date.localeCompare(b.date));
  const last = refs[refs.length - 1];
  return last ? { kg: last.weight, date: last.date } : null;
}
