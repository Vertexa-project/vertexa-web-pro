// Período do relatório de análise (Quadro #3428, C13) e o período anterior do mesmo tamanho. Puro. Datas em AAAA-MM-DD.
export type PeriodChoice = "30" | "60" | "90" | "month" | "custom";
export const PERIOD_CHOICES: ReadonlyArray<{ value: PeriodChoice; label: string; short: string }> = [
  { value: "30", label: "Últimos 30 dias", short: "30 dias" },
  { value: "60", label: "Últimos 60 dias", short: "60 dias" },
  { value: "90", label: "Últimos 90 dias", short: "90 dias" },
  { value: "month", label: "Um mês", short: "mês" },
  { value: "custom", label: "Datas livres", short: "datas" },
];
export const MIN_DAYS = 7;
/** O relatório lê também o período anterior; a exportação aceita até 366 dias ao todo. */
export const MAX_DAYS = 183;

export interface AnalysisPeriod { choice: PeriodChoice; from: string; to: string; days: number; prevFrom: string; prevTo: string }
export type PeriodResult = { ok: true; period: AnalysisPeriod } | { ok: false; error: string };

const DAY = 86_400_000;
const ms = (d: string): number => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number): string => new Date(ms(d) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string): number => Math.round((ms(to) - ms(from)) / DAY) + 1;
/** Dia no fuso da clínica de uma data ou instante. */
export const clinicDay = (value: string | Date): string =>
  typeof value === "string" && value.length <= 10 ? value : new Date(value).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

function span(choice: PeriodChoice, from: string, to: string): PeriodResult {
  const days = daysBetween(from, to);
  return { ok: true, period: { choice, from, to, days, prevFrom: addDays(from, -days), prevTo: addDays(from, -1) } };
}

export function resolveAnalysisPeriod(choice: PeriodChoice, today: string, opts: { month?: string; from?: string; to?: string } = {}): PeriodResult {
  if (choice === "month") {
    if (!/^\d{4}-\d{2}$/.test(opts.month ?? "")) return { ok: false, error: "Escolha o mês." };
    const from = `${opts.month}-01`;
    if (from > today) return { ok: false, error: "O mês escolhido ainda não começou." };
    const [y, m] = opts.month!.split("-").map(Number);
    const last = new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
    return span(choice, from, last > today ? today : last);
  }
  if (choice === "custom") {
    const { from, to } = opts;
    if (!from || !to) return { ok: false, error: "Informe a data inicial e a final." };
    if (from > to) return { ok: false, error: "A data inicial não pode ser depois da final." };
    if (to > today) return { ok: false, error: "A data final não pode estar no futuro." };
    const days = daysBetween(from, to);
    if (days < MIN_DAYS) return { ok: false, error: `Escolha pelo menos ${MIN_DAYS} dias.` };
    if (days > MAX_DAYS) return { ok: false, error: "O período máximo deste relatório é de 6 meses, porque ele compara com o período anterior." };
    return span(choice, from, to);
  }
  return span(choice, addDays(today, 1 - Number(choice)), today);
}

/** Os últimos 12 meses (o atual primeiro), para o seletor "Um mês". */
export function recentMonths(today: string): Array<{ value: string; label: string }> {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(y!, m! - 1 - i, 1));
    return { value: d.toISOString().slice(0, 7), label: d.toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }) };
  });
}
