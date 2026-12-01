// Cobertura de registros no relatório (BUG-05): média sobre poucos dias não pode parecer fato do período.
/** Abaixo desta fração (dias com registro / dias do período) a média vem com aviso. */
export const LOW_COVERAGE_THRESHOLD = 0.5;

/**
 * Aviso de cobertura baixa, ou null. Só avisa quando há período conhecido (nDays > 0) e a cobertura é < 50%.
 * "Sem registro" (0 dias) não passa por aqui: a seção mostra o texto de vazio, nunca 0.
 */
export function lowCoverageNotice(daysWithRecord: number, nDays: number): string | null {
  if (nDays <= 0 || daysWithRecord <= 0) return null;
  if (daysWithRecord / nDays >= LOW_COVERAGE_THRESHOLD) return null;
  return `Poucos registros (${daysWithRecord} de ${nDays} dias): a média pode não representar o período`;
}
