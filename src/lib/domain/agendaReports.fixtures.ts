// Partes comuns dos dados inventados usados nos testes e na amostra do relatório da agenda.
import type { ReportListRow, ReportSummary } from "./agendaReports";

export function reportExtras(values: boolean): Pick<ReportSummary, "indicators" | "messages" | "by_weekday"> {
  return {
    indicators: {
      consultas: 8, primeiras: 6, retornos: 2, sem_paciente: 0, pacientes: 5, voltaram: 2, freq_1: 3, freq_2: 1, freq_3: 1, return_rate: 40, median_days: 51,
      revenue_cents: values ? 215000 : null, revenue_no_value: values ? 1 : null, free_count: values ? 2 : null,
    },
    messages: { sent: 12, answered: 3, return_cycles: 4, recovered: 1 },
    by_weekday: [{ dow: 2, total: 5 }, { dow: 4, total: 3 }],
  };
}
export const rowExtras = { professional_name: "Profissional Fictícia", upcoming: false, is_return: false, payment_method: null, payment_status: null, origin: "painel" } satisfies Partial<ReportListRow>;
