// Resumo do mês por profissional (Quadro #3428, E10 C23). Puro. Os números vêm de fin_month_summary (mesmo modelo do painel financeiro).
export interface ProMonth {
  consultas?: number; revenue_cents?: number; material_cents?: number; repasse_cents?: number; repasse_source?: string | null;
  available_min?: number; booked_min?: number;
}
export interface ClinicMonth {
  received_cents: number; fees_cents: number; tax_cents: number; material_cents: number; repasse_cents: number; products_cost_cents: number; margin_cents: number; consultas: number;
}
export interface MonthSummary {
  period: string; previous_period: string; today: string; scope: "clinic" | "own"; all_units: boolean;
  clinic: { current: ClinicMonth; previous: ClinicMonth } | null;
  professionals: { id: string; name: string; current: ProMonth; previous: ProMonth }[];
}

export const NOT_PRORATED = "Custo por profissional é o material dos atendimentos e o repasse. Despesas gerais da clínica (aluguel, salários, contas) não entram nem são divididas entre os profissionais.";
export const DONE_HINT = "Realizadas: só as consultas marcadas como realizadas. Em Agenda › Relatórios, o cartão Consultas conta também as que já passaram e ficaram sem desfecho, por isso pode ser maior.";
export const OCCUPANCY_HINT = "Ocupação: horas com consulta marcada dentro dos horários de atendimento cadastrados hoje, já sem os bloqueios.";

/** Ocupação em %, ou nulo quando o profissional não tem horário de atendimento cadastrado. */
export const occupancy = (m: ProMonth): number | null => (m.available_min ? Math.round(((m.booked_min ?? 0) * 100) / m.available_min) : null);

export function clinicOccupancy(list: ProMonth[]): number | null {
  return occupancy(list.reduce<ProMonth>((s, m) => ({ available_min: (s.available_min ?? 0) + (m.available_min ?? 0), booked_min: (s.booked_min ?? 0) + (m.booked_min ?? 0) }), {}));
}

/** Resultado do profissional: receita gerada menos material e repasse. */
export const proResult = (m: ProMonth): number => (m.revenue_cents ?? 0) - (m.material_cents ?? 0) - (m.repasse_cents ?? 0);

export const clinicCosts = (m: ClinicMonth): number => m.fees_cents + m.tax_cents + m.material_cents + m.products_cost_cents;

/** Variação contra o mês anterior, em texto curto. */
export function variation(current: number, previous: number): string {
  if (current === previous) return "igual ao mês anterior";
  if (previous === 0) return "sem valor no mês anterior";
  const pct = ((current - previous) * 100) / Math.abs(previous);
  return `${pct > 0 ? "+" : "−"}${Math.abs(pct).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% que no mês anterior`;
}

/** Ocupação varia em pontos (de 40% para 50% são 10 pontos). */
export function occupancyVariation(current: number | null, previous: number | null): string {
  if (current === null || previous === null) return "";
  if (current === previous) return "igual ao mês anterior";
  const d = current - previous;
  return `${d > 0 ? "+" : "−"}${Math.abs(d)} ${Math.abs(d) === 1 ? "ponto" : "pontos"} que no mês anterior`;
}

/** Profissional sem nada nos dois meses não ocupa linha. */
export function visibleProfessionals(s: MonthSummary): MonthSummary["professionals"] {
  const has = (m: ProMonth) => Boolean(m.consultas || m.revenue_cents || m.material_cents || m.repasse_cents || m.available_min || m.booked_min);
  return s.professionals.filter((p) => has(p.current) || has(p.previous));
}
