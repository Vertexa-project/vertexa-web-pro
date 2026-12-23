// Dados da aba inicial da ficha, adiantados quando ela abre pelo endereço (Quadro #3428, D285). As fotos eram o último passo:
// lista e depois assinatura dos arquivos, 0,5 a 0,9 s em fila depois de a página montar. Mesmas chaves e leituras dos hooks da
// ficha. Chamar só depois de o banco devolver o paciente: quem não o acessa não dispara nenhuma destas leituras.
import { getAdherenceSnapshot } from "@/lib/api/adherence";
import { getBodyAssessments, getProgressPhotosWithUrls } from "@/lib/api/assessments";
import { fetchCareSchedule } from "@/lib/api/careSchedule";
import { getReturnReport } from "@/lib/api/returnReport";
import { getWeightSeries } from "@/lib/api/weight";
import { qk } from "@/lib/queryKeys";
import { queryClient } from "@/providers/query-client";

export async function prefetchPatientOverview(id: string): Promise<void> {
  const opts = { retry: false } as const;
  await Promise.all([
    queryClient.prefetchQuery({ queryKey: qk.progressPhotos(id), queryFn: () => getProgressPhotosWithUrls(id), ...opts }),
    queryClient.prefetchQuery({ queryKey: qk.adherenceSnapshot(id), queryFn: () => getAdherenceSnapshot(id), ...opts }),
    queryClient.prefetchQuery({ queryKey: qk.bodyAssessments(id), queryFn: () => getBodyAssessments(id), ...opts }),
    queryClient.prefetchQuery({ queryKey: qk.weightSeries(id), queryFn: () => getWeightSeries(id), ...opts }),
    queryClient.prefetchQuery({ queryKey: qk.patientCare(id), queryFn: () => fetchCareSchedule(id), ...opts }),
    queryClient.prefetchQuery({ queryKey: qk.patientReturnReport(id), queryFn: () => getReturnReport(id), ...opts }),
  ]);
}
