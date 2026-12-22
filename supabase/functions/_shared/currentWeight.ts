// Peso atual nas funções: a mesma regra do painel, do app e dos PDFs (public.patient_current_weights). Puro.
export interface CurrentWeightRow { patient_id: string; weight_kg: number | string | null; measured_on: string | null }

export function weightMap(rows: unknown): Map<string, { kg: number; at: string | null }> {
  const out = new Map<string, { kg: number; at: string | null }>();
  for (const r of (Array.isArray(rows) ? rows : []) as CurrentWeightRow[]) {
    const kg = Number(r.weight_kg);
    // meio-dia de Brasília: o dia não muda ao formatar no fuso
    if (r.weight_kg != null && Number.isFinite(kg)) out.set(r.patient_id, { kg, at: r.measured_on ? `${r.measured_on}T12:00:00-03:00` : null });
  }
  return out;
}
