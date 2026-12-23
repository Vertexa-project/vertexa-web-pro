// Período personalizado do relatório do paciente. A RPC export_patient_report aceita janelas de até
// 366 dias, com início ≤ fim; o front valida antes para dar mensagem clara em vez de erro do banco.
export const MAX_REPORT_WINDOW_DAYS = 366;

/** Valida o período (YYYY-MM-DD). Devolve a mensagem de erro, ou null quando válido. `today` = hoje local. */
export function validateCustomPeriod(from: string, to: string, today: string): string | null {
  if (!from || !to) return "Informe a data inicial e a final.";
  if (from > to) return "A data inicial não pode ser depois da final.";
  if (to > today) return "A data final não pode estar no futuro.";
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
  if (days > MAX_REPORT_WINDOW_DAYS) return "O período máximo é de 12 meses.";
  return null;
}

// ── Presets do relatório (Quadro #2114 · Entrega 4 · BUG-05) ─────────────────────────────────────────
export const CUSTOM_PERIOD = "custom";
/** Preset "Desde a última consulta": início = dia da última consulta concluída do paciente. */
export const SINCE_LAST_CONSULT = "since-last";

export interface PeriodPreset {
  value: string;
  label: string;
  days: number;
}
/** Presets fixos, em ordem crescente: 7, 30, 60, 90, 180 e 365 dias. */
export const PERIOD_PRESETS: PeriodPreset[] = [
  { value: "7", label: "Últimos 7 dias", days: 7 },
  { value: "30", label: "Últimos 30 dias", days: 30 },
  { value: "60", label: "Últimos 60 dias", days: 60 },
  { value: "90", label: "Últimos 90 dias", days: 90 },
  { value: "180", label: "Últimos 6 meses", days: 180 },
  { value: "365", label: "Últimos 12 meses", days: 365 },
];

export const SINCE_LAST_LABEL = "Desde a última consulta";
export const SINCE_LAST_UNAVAILABLE = "Sem consulta concluída para este paciente: não há data de partida. Escolha outro período.";

/** YYYY-MM-DD no fuso local do navegador. */
export function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Primeiro instante de "últimos N dias": hoje conta, então volta N-1 dias. Conta única de telas e PDFs. */
export function windowStart(now: Date, days: number): Date {
  return new Date(now.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
}

/** Estado do preset "desde a última consulta": habilitado só com uma consulta concluída conhecida. */
export function sinceLastState(lastConsultYmd: string | null | undefined): { enabled: boolean; hint: string | null } {
  return lastConsultYmd ? { enabled: true, hint: null } : { enabled: false, hint: SINCE_LAST_UNAVAILABLE };
}

export type ResolvedPeriod = { ok: true; from: string; to: string } | { ok: false; error: string };

/**
 * Resolve a escolha do usuário em from/to (YYYY-MM-DD). `now` injetável.
 * - número (7/30/60/90/180/365): últimos N dias até hoje;
 * - since-last: do dia da última consulta concluída até hoje (sem consulta → erro);
 * - custom: datas informadas, validadas.
 */
export function resolveReportPeriod(
  value: string,
  now: Date,
  opts: { customFrom?: string; customTo?: string; lastConsultYmd?: string | null } = {},
): ResolvedPeriod {
  const today = ymd(now);
  if (value === CUSTOM_PERIOD) {
    const from = opts.customFrom ?? "";
    const to = opts.customTo ?? "";
    const invalid = validateCustomPeriod(from, to, today);
    return invalid ? { ok: false, error: invalid } : { ok: true, from, to };
  }
  if (value === SINCE_LAST_CONSULT) {
    if (!opts.lastConsultYmd) return { ok: false, error: SINCE_LAST_UNAVAILABLE };
    const invalid = validateCustomPeriod(opts.lastConsultYmd, today, today);
    return invalid
      ? { ok: false, error: invalid === "O período máximo é de 12 meses." ? "A última consulta foi há mais de 12 meses. Use “Personalizado” (máx. 12 meses)." : invalid }
      : { ok: true, from: opts.lastConsultYmd, to: today };
  }
  const preset = PERIOD_PRESETS.find((p) => p.value === value) ?? PERIOD_PRESETS.find((p) => p.value === "90")!;
  return { ok: true, from: ymd(windowStart(now, preset.days)), to: today };
}
